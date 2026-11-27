"""Compare plusieurs modèles Whisper sur des enregistrements dont on connaît le texte exact.
Usage : server/.venv/bin/python tests/bench.py modele1 modele2 ..."""
import re, sys, time, unicodedata
from pathlib import Path
from faster_whisper import WhisperModel
F = Path(__file__).parent / "fixtures"
REF = {
    "argot.wav": "Dylan. Wesh, c'est comment, mec ? Ça va ou quoi ? Focus. Tranquille, et toi, ça dit quoi ? Dylan. Mec, ma meuf me rend ouf en ce moment, c'est une dinguerie. Focus. Mec, la mienne, elle est relou. Son anniversaire approche. Elle veut que je lui achète un iPhone, une voiture, des nails. Elle sait même pas ce qu'elle veut. Dylan. Ah, les meufs, elles sont toutes comme ça. Nous, on demande rien. Juste une PS5.",
    "skit4.wav": "Scène. Intérieur cuisine, nuit. Lucas. Qui a pris la voiture ? Emma. Ironique. Demande à Nadia. Nadia. En colère. C'était moi, et alors ? Karim. À voix basse. Calme-toi, Nadia. Action. Lucas pose les clés sur la table. Fin action. Lucas. Je ne dirai rien aux parents. Promis. Nadia. Merci. Tu fais une erreur, Lucas.",
}
def words(t):
    t = unicodedata.normalize("NFD", t.lower()); t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return re.findall(r"[a-z0-9]+", t)
def wer(ref, hyp):
    r, h = words(ref), words(hyp); d = list(range(len(h) + 1))
    for i in range(1, len(r) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(h) + 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (r[i - 1] != h[j - 1])); prev, d[j] = d[j], cur
    return d[len(h)] / len(r)
prompt = "Personnages : Dylan, Focus, Lucas, Emma, Nadia, Karim."
for name in sys.argv[1:]:
    m = WhisperModel(name, device="cpu", compute_type="int8")
    for f, ref in REF.items():
        for lex in ("", "nails, meuf, relou, wesh, dinguerie"):
            t0 = time.time()
            segs, info = m.transcribe(str(F / f), language="fr", initial_prompt=prompt + (f" Vocabulaire : {lex}." if lex else ""), hotwords=lex or None, vad_filter=True, beam_size=5, condition_on_previous_text=False)
            hyp = "".join(s.text for s in segs)
            print(f"{Path(name).name[:28]:28} {f:10} lexique={'oui' if lex else 'non'}  erreurs={wer(ref, hyp)*100:5.1f}%  {time.time()-t0:5.1f}s/{info.duration:.0f}s  | {hyp.strip()[:110]}", flush=True)
