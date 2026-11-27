#!/usr/bin/env python3
"""
SCRIPTVOICE — serveur personnel (PC).

- Sert l'application (dossier ../app) sur le réseau local.
- Transcrit l'audio en local avec faster-whisper (aucune API payante, aucun cloud).
- File d'attente de travaux : le téléphone envoie l'audio, revient chercher le résultat.
- Stocke les projets/enregistrements transférés depuis le téléphone (dossier data/).

Uniquement la bibliothèque standard Python + faster-whisper.
"""
import argparse
import json
import mimetypes
import os
import queue
import re
import secrets
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote

VERSION = "1.0.0"
HERE = Path(__file__).resolve().parent
APP_DIR = Path(os.environ.get("SV_APP_DIR") or (HERE.parent / "app"))   # SV_APP_DIR : version de test
ALLOWED_MODELS = ["tiny", "base", "small", "medium", "large-v3-turbo", "large-v3"]
MAX_UPLOAD = 300 * 1024 * 1024  # 300 Mo
SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("font/ttf", ".ttf")


# ---------------------------------------------------------------------------
# Moteur de transcription (remplaçable : une classe avec .transcribe())
# ---------------------------------------------------------------------------
class FasterWhisperEngine:
    name = "faster-whisper"

    def __init__(self, default_model, device, compute_type):
        self.default_model = default_model
        self.device = device
        self.compute_type = compute_type
        self._models = {}
        self._lock = threading.Lock()

    def available(self):
        try:
            import faster_whisper  # noqa: F401
            return True
        except Exception:
            return False

    def _model(self, name):
        from faster_whisper import WhisperModel
        with self._lock:
            if name not in self._models:
                print(f"[moteur] chargement du modèle « {name} » (premier usage : téléchargement unique)…", flush=True)
                self._models[name] = WhisperModel(name, device=self.device, compute_type=self.compute_type)
            return self._models[name]

    def transcribe(self, path, language="fr", prompt=None, model=None, progress=None, hotwords=None):
        name = model if model in ALLOWED_MODELS else self.default_model
        m = self._model(name)
        segments, info = m.transcribe(
            str(path),
            language=language or None,
            word_timestamps=True,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 700},
            initial_prompt=prompt or None,
            hotwords=hotwords or None,      # lexique du projet : mots à favoriser (ex. « nails »)
            condition_on_previous_text=False,
            beam_size=5,
        )
        words, segs = [], []
        for s in segments:
            segs.append({"s": round(s.start, 3), "e": round(s.end, 3), "text": s.text})
            for w in (s.words or []):
                words.append({"w": w.word, "s": round(w.start, 3), "e": round(w.end, 3), "p": round(w.probability, 3)})
            if progress and info.duration:
                progress(min(0.99, s.end / info.duration))
        return {"words": words, "segments": segs, "duration": info.duration, "language": info.language, "model": name}


# ---------------------------------------------------------------------------
# File de travaux (un seul travail à la fois : le CPU/GPU est partagé)
# ---------------------------------------------------------------------------
class Jobs:
    def __init__(self, engine, workdir):
        self.engine = engine
        self.workdir = workdir
        self.jobs = {}
        self.q = queue.Queue()
        threading.Thread(target=self._worker, daemon=True).start()

    def submit(self, audio_path, params):
        jid = uuid.uuid4().hex[:16]
        self.jobs[jid] = {"id": jid, "status": "queued", "progress": 0, "created": time.time(), "params": params, "path": str(audio_path)}
        self.q.put(jid)
        return self.jobs[jid]

    def position(self, jid):
        queued = [j for j in self.jobs.values() if j["status"] == "queued"]
        queued.sort(key=lambda j: j["created"])
        return next((i for i, j in enumerate(queued) if j["id"] == jid), None)

    def _worker(self):
        while True:
            jid = self.q.get()
            job = self.jobs.get(jid)
            if not job:
                continue
            job["status"] = "running"
            t0 = time.time()
            try:
                def prog(x):
                    job["progress"] = round(x, 3)
                res = self.engine.transcribe(job["path"], progress=prog, **job["params"])
                res["elapsed"] = round(time.time() - t0, 2)
                job["result"] = res
                job["status"] = "done"
                job["progress"] = 1
                print(f"[moteur] travail {jid} terminé : {res['duration']:.1f} s d'audio en {res['elapsed']} s ({res['model']})", flush=True)
            except Exception as e:  # pragma: no cover
                traceback.print_exc()
                job["status"] = "error"
                job["error"] = str(e)
                # on garde le fichier fautif pour pouvoir diagnostiquer (les 5 derniers)
                try:
                    fdir = Path(job["path"]).parent.parent / "failed"
                    fdir.mkdir(exist_ok=True)
                    os.replace(job["path"], fdir / Path(job["path"]).name)
                    for old in sorted(fdir.iterdir(), key=lambda p: p.stat().st_mtime)[:-5]:
                        old.unlink()
                except OSError:
                    pass
            finally:
                try:
                    os.unlink(job["path"])
                except OSError:
                    pass
            # nettoyage des vieux travaux (> 24 h)
            for k in [k for k, j in self.jobs.items() if time.time() - j["created"] > 86400]:
                self.jobs.pop(k, None)


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------
class Handler(SimpleHTTPRequestHandler):
    server_version = "ScriptVoice/" + VERSION

    def setup(self):
        if isinstance(self.request, ssl.SSLSocket):
            self.request.settimeout(15)
            try:
                self.request.do_handshake()
            except (ssl.SSLError, OSError) as e:
                sys.stderr.write(f"[tls {self.client_address[0]}] négociation refusée : {e}\n")
                raise
            self.request.settimeout(None)
        super().setup()

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(APP_DIR), **kw)

    def log_message(self, fmt, *args):
        ip = self.client_address[0] if self.client_address else ""
        remote = ip not in ("127.0.0.1", "::1") and not ip.startswith("::ffff:127.")
        if remote or "/api/" in (args[0] if args else ""):
            sys.stderr.write(f"[http {ip}] " + (fmt % args) + "\n")

    # --- utilitaires
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Token, X-Filename, X-Updated-At")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Max-Age", "600")

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _authed(self):
        tok = self.headers.get("X-Token", "")
        if secrets.compare_digest(tok, self.server.token):
            return True
        self._json(401, {"error": "Jeton d'appairage invalide ou absent."})
        return False

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_UPLOAD:
            raise ValueError("Fichier trop volumineux")
        return self.rfile.read(n) if n else b""

    def end_headers(self):
        if not self.path.startswith("/api/"):
            # toujours revalider : après une mise à jour, le téléphone ne doit jamais mélanger
            # d'anciens et de nouveaux fichiers (réponse 304 rapide si rien n'a changé)
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    # --- routes
    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        p = u.path
        if p == "/scriptvoice-ca.crt":
            # certificat PUBLIC de l'autorité locale, à installer sur le téléphone (aucune donnée privée)
            ca = self.server.data / "ca.pem"
            if not ca.exists():
                return self._json(404, {"error": "pas d'autorité locale (serveur lancé sans --https)"})
            body = ca.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/x-x509-ca-cert")
            self.send_header("Content-Disposition", 'attachment; filename="ScriptVoice.crt"')
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            return self.wfile.write(body)
        if not p.startswith("/api/"):
            return super().do_GET()
        if p == "/api/status":
            eng = self.server.engine
            return self._json(200, {
                "ok": True, "app": "scriptvoice", "version": VERSION, "engine": eng.name,
                "engineReady": eng.available(), "defaultModel": eng.default_model, "models": ALLOWED_MODELS,
                "loadedModels": list(eng._models.keys()),
                "queue": sum(1 for j in self.server.jobs.jobs.values() if j["status"] in ("queued", "running")),
            })
        if not self._authed():
            return
        m = re.match(r"^/api/jobs/([a-f0-9]{16})$", p)
        if m:
            job = self.server.jobs.jobs.get(m.group(1))
            if not job:
                return self._json(404, {"error": "Travail inconnu (serveur redémarré ?)"})
            out = {k: job.get(k) for k in ("id", "status", "progress", "error", "result")}
            out["position"] = self.server.jobs.position(job["id"])
            return self._json(200, out)
        if p == "/api/projects":
            items = []
            for f in sorted(self.server.data.joinpath("projects").glob("*.json")):
                try:
                    d = json.loads(f.read_text("utf-8"))
                    items.append({"id": d.get("id"), "title": d.get("title"), "updatedAt": d.get("updatedAt"), "recordings": len(d.get("recordings", []))})
                except Exception:
                    pass
            return self._json(200, {"projects": items})
        m = re.match(r"^/api/projects/([A-Za-z0-9_-]+)$", p)
        if m:
            f = self.server.data / "projects" / f"{m.group(1)}.json"
            if not f.exists():
                return self._json(404, {"error": "Projet absent du PC"})
            body = f.read_bytes()
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        m = re.match(r"^/api/audio/([A-Za-z0-9_-]+)$", p)
        if m:
            files = list((self.server.data / "audio").glob(m.group(1) + ".*"))
            if not files:
                return self._json(404, {"error": "Audio absent du PC"})
            body = files[0].read_bytes()
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", mimetypes.guess_type(files[0].name)[0] or "application/octet-stream")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self._json(404, {"error": "Route inconnue"})

    def do_POST(self):
        p = urlparse(self.path)
        if p.path == "/api/feedback":
            # « Suggérer une amélioration » : une ligne JSON par idée, lisible par l'auteur et par Claude
            if not self._authed():
                return
            try:
                d = json.loads(self._body().decode("utf-8"))
                txt = str(d.get("text", "")).strip()[:5000]
            except Exception:
                return self._json(400, {"error": "Message illisible"})
            if not txt:
                return self._json(400, {"error": "Message vide"})
            entry = {"date": time.strftime("%Y-%m-%d %H:%M"), "texte": txt,
                     "contexte": {k: str(v)[:200] for k, v in (d.get("context") or {}).items()}}
            with open(self.server.data / "ameliorations.jsonl", "a", encoding="utf-8") as fh:
                fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
            print(f"[idée] {txt[:80]}", flush=True)
            return self._json(200, {"ok": True})
        if p.path != "/api/jobs":
            return self._json(404, {"error": "Route inconnue"})
        if not self._authed():
            return
        q = parse_qs(p.query)
        try:
            data = self._body()
        except ValueError as e:
            return self._json(413, {"error": str(e)})
        if not data:
            return self._json(400, {"error": "Audio vide"})
        ext = Path(unquote(self.headers.get("X-Filename", "audio.webm"))).suffix.lower()[:6] or ".bin"
        fd, tmp = tempfile.mkstemp(suffix=ext, dir=self.server.data / "tmp")
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        params = {
            "language": (q.get("lang", ["fr"])[0] or "fr")[:5],
            "prompt": (q.get("prompt", [""])[0])[:800],
            "model": q.get("model", [None])[0],
            "hotwords": (q.get("hotwords", [""])[0])[:500],
        }
        job = self.server.jobs.submit(tmp, params)
        self._json(202, {"id": job["id"], "status": job["status"], "position": self.server.jobs.position(job["id"])})

    def do_PUT(self):
        p = urlparse(self.path).path
        if not self._authed():
            return
        m = re.match(r"^/api/projects/([A-Za-z0-9_-]+)$", p)
        if m:
            try:
                raw = self._body()
                d = json.loads(raw.decode("utf-8"))
            except Exception:
                return self._json(400, {"error": "JSON invalide"})
            f = self.server.data / "projects" / f"{m.group(1)}.json"
            if f.exists():
                old = json.loads(f.read_text("utf-8"))
                force = parse_qs(urlparse(self.path).query).get("force", ["0"])[0] == "1"
                if (old.get("updatedAt") or 0) > (d.get("updatedAt") or 0) and not force:
                    return self._json(409, {"error": "La version du PC est plus récente.", "serverUpdatedAt": old.get("updatedAt")})
                # on garde toujours la version précédente
                f.replace(f.with_suffix(f".bak-{int(time.time())}.json"))
            f.write_bytes(raw)
            return self._json(200, {"ok": True})
        m = re.match(r"^/api/audio/([A-Za-z0-9_-]+)$", p)
        if m:
            ext = Path(unquote(self.headers.get("X-Filename", "a.webm"))).suffix.lower()[:6] or ".bin"
            if not re.match(r"^\.[a-z0-9]{1,5}$", ext):
                ext = ".bin"
            for old in (self.server.data / "audio").glob(m.group(1) + ".*"):
                old.unlink()
            (self.server.data / "audio" / f"{m.group(1)}{ext}").write_bytes(self._body())
            return self._json(200, {"ok": True})
        self._json(404, {"error": "Route inconnue"})


# ---------------------------------------------------------------------------
def lan_ips():
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))  # aucune donnée envoyée
        ips.add(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except Exception:
        pass
    return sorted(ip for ip in ips if not ip.startswith("127."))


def local_hostname():
    """Nom Bonjour du Mac (ex. « Mon-Mac.local ») : ne change pas quand l'adresse IP change."""
    try:
        if sys.platform == "darwin":
            n = subprocess.run(["scutil", "--get", "LocalHostName"], capture_output=True, text=True).stdout.strip()
            return f"{n}.local" if n else None
    except Exception:
        pass
    n = socket.gethostname().split(".")[0]
    return f"{n}.local" if n else None


# Adresse de l'appli publiée (GitHub Pages) : l'appli marche partout, ce serveur ne fait que la transcription.
PUBLIC_APP_URL = "https://deepboy23.github.io/scriptvoice/"

CA_PERMITTED = [
    "permitted;DNS:local", "permitted;DNS:localhost",
    "permitted;IP:127.0.0.0/255.0.0.0", "permitted;IP:10.0.0.0/255.0.0.0",
    "permitted;IP:172.16.0.0/255.240.0.0", "permitted;IP:192.168.0.0/255.255.0.0",
    "permitted;IP:0:0:0:0:0:0:0:1/FFFF:FFFF:FFFF:FFFF:FFFF:FFFF:FFFF:FFFF",
    "permitted;IP:FE80:0:0:0:0:0:0:0/FFC0:0:0:0:0:0:0:0",
    "permitted;IP:FC00:0:0:0:0:0:0:0/FE00:0:0:0:0:0:0:0",
]


def ensure_ca(data):
    """Autorité de certification locale (10 ans), créée une fois sur ce PC.
    Installée sur le téléphone, elle rend le certificat du serveur « fiable » : sans cela,
    Safari refuse d'installer l'appli hors ligne (service worker) sur un certificat auto-signé."""
    ca, cakey = data / "ca.pem", data / "ca-key.pem"
    if ca.exists() and cakey.exists():
        txt = subprocess.run(["openssl", "x509", "-in", str(ca), "-noout", "-text"], capture_output=True, text=True).stdout
        if "Name Constraints" in txt:
            return ca, cakey
        # ancienne autorité sans limite : on la remplace par une autorité limitée au réseau local
        ca.rename(data / "ca-sans-limite.pem"); cakey.unlink()
    print("[https] création de l'autorité de certification locale ScriptVoice…", flush=True)
    subprocess.run([
        "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650",
        "-keyout", str(cakey), "-out", str(ca),
        "-subj", f"/CN=ScriptVoice CA ({local_hostname() or 'PC'})/O=ScriptVoice (local)",
        "-addext", "basicConstraints=critical,CA:TRUE",
        "-addext", "keyUsage=critical,keyCertSign,cRLSign",
        # Sécurité : même volée, cette autorité ne peut signer que pour des adresses du réseau local
        # (noms en .local, localhost, IP privées). Elle ne peut pas imiter une banque ou un site public.
        "-addext", "nameConstraints=critical," + ",".join(CA_PERMITTED),
    ], check=True, capture_output=True)
    os.chmod(cakey, 0o600)
    return ca, cakey


def ensure_cert(data, ips):
    ca, cakey = ensure_ca(data)
    cert, key, stamp = data / "cert.pem", data / "key.pem", data / "cert-names.txt"
    host = local_hostname()
    names = ["DNS:localhost", "IP:127.0.0.1"] + ([f"DNS:{host}"] if host else []) + [f"IP:{ip}" for ip in ips]
    san = ",".join(names)
    # on régénère si l'adresse du PC a changé (sinon le téléphone refuse le certificat)
    if cert.exists() and key.exists() and stamp.exists() and stamp.read_text().startswith("v4|") and set(stamp.read_text()[3:].split(",")) >= set(names):
        return cert, key
    print("[https] création du certificat du serveur (signé par l'autorité locale)…", flush=True)
    csr = data / "tmp" / "server.csr"
    ext = data / "tmp" / "server.ext"
    csr.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["openssl", "req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", str(key),
                    "-out", str(csr), "-subj", "/CN=ScriptVoice local"], check=True, capture_output=True)
    # iOS exige : durée ≤ 398 jours, usage « serveur TLS » (EKU) et SAN
    ext.write_text(f"subjectAltName={san}\nextendedKeyUsage=serverAuth\n"
                   "keyUsage=critical,digitalSignature,keyEncipherment\nbasicConstraints=critical,CA:FALSE\n")
    subprocess.run(["openssl", "x509", "-req", "-in", str(csr), "-CA", str(ca), "-CAkey", str(cakey),
                    "-CAcreateserial", "-days", "397", "-sha256", "-extfile", str(ext), "-out", str(cert)],
                   check=True, capture_output=True)
    # chaîne complète : certificat du serveur + autorité
    cert.write_text(cert.read_text() + ca.read_text())
    os.chmod(key, 0o600)
    stamp.write_text("v4|" + san)
    return cert, key


def main():
    ap = argparse.ArgumentParser(description="Serveur personnel SCRIPTVOICE (transcription locale)")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--lan", action="store_true", help="accessible depuis le téléphone (réseau local)")
    ap.add_argument("--https", action="store_true", help="HTTPS (obligatoire pour le micro sur téléphone)")
    ap.add_argument("--cert", help="certificat (ex. généré par mkcert)")
    ap.add_argument("--key", help="clé privée du certificat")
    ap.add_argument("--model", default=os.environ.get("SV_MODEL", "large-v3"), choices=ALLOWED_MODELS)
    ap.add_argument("--device", default="auto", help="cpu | cuda | auto")
    ap.add_argument("--compute-type", default="int8")
    ap.add_argument("--data", default=str(HERE / "data"))
    ap.add_argument("--preload", action="store_true", help="charge le modèle au démarrage")
    args = ap.parse_args()

    data = Path(args.data)
    for sub in ("projects", "audio", "tmp"):
        (data / sub).mkdir(parents=True, exist_ok=True)
    tok_file = data / "token.txt"
    if not tok_file.exists():
        tok_file.write_text(secrets.token_urlsafe(18))
        os.chmod(tok_file, 0o600)
    token = tok_file.read_text().strip()

    engine = FasterWhisperEngine(args.model, args.device, args.compute_type)
    if not engine.available():
        print("⚠️  faster-whisper n'est pas installé : l'appli fonctionne, mais pas la transcription.\n"
              "    → lancer ./start.sh (crée l'environnement et installe les dépendances).", flush=True)
    elif args.preload:
        engine._model(args.model)

    if args.lan:
        # IPv4 + IPv6 : l'iPhone résout souvent « Mon-Mac.local » en IPv6 en premier
        class DualStack(ThreadingHTTPServer):
            address_family = socket.AF_INET6
            def server_bind(self):
                try:
                    self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
                except OSError:
                    pass
                super().server_bind()
        try:
            httpd = DualStack(("::", args.port), Handler)
        except OSError:
            httpd = ThreadingHTTPServer(("0.0.0.0", args.port), Handler)
    else:
        httpd = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    httpd.engine, httpd.token, httpd.data = engine, token, data
    httpd.jobs = Jobs(engine, data / "tmp")
    ips = lan_ips() if args.lan else []
    scheme = "http"
    if args.https:
        cert, key = (Path(args.cert), Path(args.key)) if args.cert else ensure_cert(data, ips)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(cert, key)
        # Négociation TLS dans le fil de chaque connexion (et non dans la boucle d'acceptation) :
        # sinon une connexion « préparée » mais muette de Safari bloque tout le serveur.
        httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True, do_handshake_on_connect=False)
        scheme = "https"

    print(f"\n SCRIPTVOICE {VERSION} — moteur : faster-whisper ({args.model}, {args.device})")
    print(f"   Sur ce PC         : {scheme}://localhost:{args.port}/#pair={token}")
    host = local_hostname() if args.lan else None
    if host:
        print(f"   Depuis le téléphone (adresse fixe) : {scheme}://{host}:{args.port}/#pair={token}")
    for ip in ips:
        print(f"   Depuis le téléphone (adresse IP)   : {scheme}://{ip}:{args.port}/#pair={token}")
    if args.lan and not args.https:
        print("   ⚠️  Sans --https, le téléphone ne pourra pas utiliser le micro (règle des navigateurs).")
    if args.https and not args.cert and host:
        print(f"   Appli hors ligne sur iPhone : ouvrir {scheme}://{host}:{args.port}/scriptvoice-ca.crt une fois (voir README §4)")
    if args.https and host:
        print(f"   Appli en ligne (GitHub) : {PUBLIC_APP_URL}#pair={token}&pc={scheme}://{host}:{args.port}")
    print("   Jeton d'appairage : " + token + "   (Ctrl+C pour arrêter)\n", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt.")


if __name__ == "__main__":
    main()
