#!/usr/bin/env bash
# Génère des enregistrements de test avec les voix françaises de macOS (`say`).
# Une "personne" joue plusieurs rôles : on change de voix/hauteur, et on annonce les prénoms.
# Format d'une ligne :  VOIX|TEXTE|SILENCE_APRÈS(s)
set -euo pipefail
cd "$(dirname "$0")/fixtures"
build() {
  local name=$1; shift
  local list=$(mktemp); local i=0
  while IFS='|' read -r voice text pause; do
    [ -z "$voice" ] && continue
    i=$((i+1))
    say -v "$voice" -o "p$i.aiff" "$text"
    ffmpeg -loglevel error -y -i "p$i.aiff" -ar 16000 -ac 1 "part$i.wav" && rm "p$i.aiff"
    echo "file '$PWD/part$i.wav'" >> "$list"
    if [ "${pause:-0}" != "0" ]; then
      ffmpeg -loglevel error -y -f lavfi -i anullsrc=r=16000:cl=mono -t "$pause" "sil$i.wav"
      echo "file '$PWD/sil$i.wav'" >> "$list"
    fi
  done
  ffmpeg -loglevel error -y -f concat -safe 0 -i "$list" -ar 16000 -ac 1 "$name.wav"
  rm -f part*.wav sil*.wav "$list"
  echo "→ fixtures/$name.wav"
}
# 1. Exemple du cahier des charges (2 personnages)
build skit2 <<'L'
Thomas|Lucas. T'étais où hier soir ?|0.8
Amélie|Emma. Pourquoi tu me demandes ça ?|0.8
Thomas|Lucas. Réponds à la question.|0.8
Amélie|Emma. Un temps. J'étais avec ton frère.|0
L
# 2. Quatre personnages, ton, action dictée, silence long, prénom oublié, prénom dans le dialogue
build skit4 <<'L'
Thomas|Scène. Intérieur cuisine, nuit.|0.8
Thomas|Lucas. Qui a pris la voiture ?|0.8
Amélie|Emma. Ironique. Demande à Nadia.|0.8
Flo (Français (France))|Nadia. En colère. C'était moi, et alors ?|0.8
Jacques|Karim. À voix basse. Calme-toi, Nadia.|0.8
Thomas|Action. Lucas pose les clés sur la table. Fin action.|0.8
Thomas|Lucas. Je ne dirai rien aux parents.|5
Thomas|Promis.|1.5
Flo (Français (France))|Nadia. Merci.|1.2
Jacques|Tu fais une erreur, Lucas.|0
L
