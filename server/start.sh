#!/usr/bin/env bash
# SCRIPTVOICE — démarrage du serveur personnel (macOS / Linux).
# Usage : ./start.sh            -> sur ce PC uniquement (http://localhost:8765)
#         ./start.sh --phone    -> accessible au téléphone en HTTPS sur le Wi-Fi local
#         ./start.sh --phone --model large-v3-turbo
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  echo "Première installation : création de l'environnement Python…"
  if command -v uv >/dev/null 2>&1; then
    uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements.txt
  else
    python3 -m venv .venv && .venv/bin/pip install --upgrade pip && .venv/bin/pip install -r requirements.txt
  fi
fi
ARGS=()
for a in "$@"; do
  if [ "$a" = "--phone" ]; then ARGS+=(--lan --https --preload); else ARGS+=("$a"); fi
done
exec .venv/bin/python scriptvoice_server.py ${ARGS[@]+"${ARGS[@]}"}
