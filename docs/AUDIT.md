# Audit bref — briques gratuites réellement utilisables

Date : novembre 2026. Critères : licence libre, maintenance, capacités réelles, mobile, coût.

## Transcription

| Brique | Licence | Verdict |
|---|---|---|
| **faster-whisper** (CTranslate2) | MIT | **Retenu** pour le PC. Installable par `pip`, horodatage au mot (`word_timestamps`), VAD Silero intégré, `initial_prompt` pour aider l'orthographe des prénoms. Tourne sur CPU (Mac Apple Silicon inclus) et GPU NVIDIA. Modèles téléchargés une fois depuis Hugging Face (gratuit). |
| whisper.cpp | MIT | Très rapide sur Mac (Metal), mais compilation/binaire à gérer et sortie JSON au mot moins directe. Gardé comme alternative : l'API du serveur est isolée dans une classe `Engine`, un adaptateur whisper.cpp peut être ajouté sans toucher l'appli. |
| Whisper dans le navigateur (transformers.js / ONNX) | Apache-2.0 | Faisable sur ordinateur, mais sur téléphone : modèle de 80–250 Mo à télécharger, lent, qualité française nettement inférieure avec `tiny`/`base`. **Non retenu** pour la v1 : on ne promet pas une transcription mobile fiable. Le téléphone enregistre, met en file d'attente, et le PC transcrit. |
| Modèles Whisper | MIT | `small` (≈ 480 Mo, rapide) par défaut ; `large-v3-turbo` (≈ 1,6 Go) recommandé pour la meilleure fidélité en français sur un PC récent. |
| VAD Silero (dans faster-whisper) | MIT | Retenu côté serveur pour ignorer les silences pendant la transcription. |
| VAD énergétique maison (Web Audio) | — | Retenu côté appli : mesure des **silences réels** dans l'audio avec seuils réglables (dB, durée), indépendamment du moteur. |
| Diarisation (pyannote, etc.) | MIT mais modèles sous conditions HF | **Non retenu** : sépare des *locuteurs réels* ; ici une seule personne joue tous les rôles. On utilise les prénoms annoncés + la hauteur de voix (F0) comme simple indice. |

## Scénario

| Brique | Licence | Verdict |
|---|---|---|
| **Fountain** (format) | libre | **Retenu** comme format d'échange (import/export `.fountain`). |
| Parseurs Fountain JS (fountain-js…) | MIT | Peu maintenus ; le sous-ensemble utile tient en ~200 lignes → parseur maison, testé. |
| Éditeurs structurés (ProseMirror, TipTap…) | MIT | Puissants mais lourds pour 6 types de blocs. **Éditeur par blocs maison** (un champ par élément), plus robuste au clavier mobile. |
| **jsPDF** 4.2.1 | MIT | **Retenu** pour le PDF, avec une **mise en page maison** (pagination ligne par ligne, (SUITE), marges standard). Pas de conversion HTML→PDF approximative. |
| **Courier Prime** | SIL OFL 1.1 | **Retenu**, embarqué dans le PDF (12 pt). |

## Audio

| Brique | Licence | Verdict |
|---|---|---|
| MediaRecorder / Web Audio (navigateur) | natif | Retenu : enregistrement téléphone/PC, décodage, analyse silences + hauteur de voix. |
| FFmpeg | LGPL/GPL | Utilisé indirectement : faster-whisper décode via PyAV (FFmpeg embarqué). Pas besoin de l'installer à part. |

## Ce qui est volontairement exclu
Aucune API payante (OpenAI, ElevenLabs…), aucun compte, aucune télémétrie, aucune IA générative : le texte transcrit n'est **jamais** réécrit automatiquement.
