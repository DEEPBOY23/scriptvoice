# SCRIPTVOICE

Écrire de vrais scénarios de skits et de courts-métrages (30 s à 10 min) **en improvisant à voix haute** : vous jouez tous les rôles, l'application en tire un scénario au format cinéma, vous corrigez les passages ambigus, puis vous envoyez un PDF professionnel à vos acteurs.

Gratuit et open source de bout en bout : pas de compte, pas d'abonnement, pas d'API payante, pas de télémétrie. Les données restent sur vos appareils.

---

## 1. Ce qui fonctionne, et où

| Fonction | Téléphone seul | PC seul | Téléphone + PC allumé |
|---|:-:|:-:|:-:|
| Écrire et éditer le scénario (éditeur pro) | ✅ | ✅ | ✅ |
| Personnages, scènes, notes de réalisation | ✅ | ✅ | ✅ |
| Enregistrer au micro, importer un fichier audio | ✅ ¹ | ✅ | ✅ |
| Sauvegarde automatique locale, annuler/rétablir | ✅ | ✅ | ✅ |
| Export PDF (A4 / US Letter), Fountain, sauvegarde `.svproj` | ✅ | ✅ | ✅ |
| **Transcription** (Whisper, haute fidélité) | ❌ ² | ✅ | ✅ (calculée sur le PC) |
| **Dictée du téléphone** (moteur Apple / Google, en direct) | ✅ ⁴ | ✅ ⁴ | ✅ |
| Détection des silences, analyse de voix | ✅ ³ | ✅ | ✅ |
| File d'attente : prises transcrites dès que le PC répond | — | — | ✅ |
| Transfert de projets téléphone ↔ PC | — | — | ✅ |

1. Le micro exige une page en HTTPS (voir §4).
2. **Pas de Whisper sur le téléphone seul** (voir la dictée du téléphone, note 4). Whisper dans un navigateur mobile est possible techniquement, mais lent et nettement moins fidèle en français : ce n'est pas proposé, pour ne rien promettre de faux. Sans PC, vous enregistrez : les prises attendent dans la file et partent dès que le PC est joignable.
3. Calculée sur l'appareil, à partir de l'audio ; utilisée une fois la transcription reçue.
4. **Mode « Dictée du téléphone »** (onglet Enregistrer) : utilise le moteur de reconnaissance vocale du navigateur — sur iPhone, celui de la dictée d'Apple. Marche en 4G **sans le Mac**, gratuit. En mode avion (aucun réseau), cela dépend de l'appareil et de Safari : non garanti, à vérifier ; sinon enregistrez en mode Whisper, la prise attendra le PC. Limites : en direct uniquement (pas d'import de fichiers), ponctuation souvent absente (l'appli retrouve les annonces de prénoms et les commandes), silences et voix estimés grossièrement, et l'audio peut être traité par Apple ou Google selon les réglages de l'appareil. Marquez une courte pause après chaque prénom. Si la dictée refuse de démarrer, décochez « Garder l'audio original ».

L'application indique toujours l'état réel du moteur (« PC connecté » / « PC hors ligne »), vérifié toutes les 20 secondes.

---

## 2. Installation sur le PC (macOS / Linux / Windows)

Prérequis : **Python 3.9 ou plus récent**. FFmpeg n'est pas nécessaire (le décodage audio est inclus).

```bash
cd scriptvoice/server
./start.sh
```

Sous Windows : `start.bat`.

Au premier lancement, le script crée un environnement Python isolé (`.venv`) et installe `faster-whisper`. **Au premier usage, le modèle Whisper est téléchargé une seule fois** depuis Hugging Face (gratuit) :

| Modèle | Taille | Usage conseillé |
|---|---|---|
| `large-v3` (par défaut) | ≈ 3 Go | La meilleure fidélité mesurée (argot compris) : ≈ 4× moins d'erreurs que turbo. Sur un Mac M3 Max : 24 s d'audio en ≈ 16 s. |
| `large-v3-turbo` | ≈ 1,6 Go | Environ 2× plus rapide, un peu moins précis. |
| `small` | ≈ 480 Mo | PC modeste ou ancien. Plus d'erreurs (« Seine » pour « Scène », « Calve-toi »…). |

Pour changer de modèle : `./start.sh --model small` (ou dans *Réglages* de l'application, prise par prise).

Ouvrez ensuite le lien affiché dans le terminal, par exemple `http://localhost:8765/#pair=…`. Le jeton d'appairage est enregistré automatiquement.

---

## 3. Utilisation

1. **Nouveau projet** : titre, auteur, et la question « prénoms provisoires ou définitifs ? », puis la liste des personnages.
2. **Enregistrer** : touchez le bouton rouge et jouez la scène en annonçant le prénom avant chaque réplique :

   > « Lucas. T'étais où hier soir ? Emma. Pourquoi tu me demandes ça ? Lucas. Réponds à la question. Emma. Un temps. J'étais avec ton frère. »

   Commandes vocales (modifiables dans *Réglages de détection*) :
   - `Action. … Fin action.` → description d'action
   - `Scène. Intérieur cuisine, nuit.` → `INT. CUISINE — NUIT`
   - `Jeu. En colère.`, ou `Un temps.` juste après le prénom → indication de jeu
   - `Transition. Fondu au noir.` → transition
   Pendant la prise : **chronomètre** et **forme d'onde en direct** (si elle reste plate 3 s, l'appli affiche « Aucun son capté — vérifiez le micro »).

   **Plusieurs prises à la suite** : elles s'insèrent **dans l'ordre où vous les avez enregistrées**, même si le PC finit de transcrire la 2e avant la 1re (la 2e attend). Avec « Dans une nouvelle scène… », la scène est créée au début de la 1re prise et les prises suivantes s'y ajoutent. Si une prise dicte sa propre scène (« Scène. Intérieur… »), les suivantes continuent dans cette scène. Si une prise commence par le personnage qui terminait la précédente, sa réplique continue (pas de nom répété). Une prise qui commence sans prénom est attribuée d'après l'alternance des répliques précédentes, et signalée.
3. **Relecture** : seuls les passages ambigus sont signalés. Pour chacun : réécoute de l'extrait, changement de personnage, correction du texte ou de la ponctuation, ajout ou retrait d'une indication, fusion ou division de répliques, validation.
4. **Export PDF** : scénario intégral ou une seule scène, page de titre, A4 ou US Letter, notes de réalisation en option. Bouton « Envoyer aux acteurs » sur téléphone (feuille de partage du système).

### Tout faire à la main
L'enregistrement est facultatif : l'onglet **Écrire** est un éditeur de scénario complet.
- Choisissez le type de ligne avec la barre (Scène, Action, Perso, Jeu, Dialogue, Trans.), avec **Tab** pour passer au type suivant, ou avec **⌘1 à ⌘6**.
- Tapez un nom sur une ligne « Perso » : l'autocomplétion propose vos personnages, et un nom inconnu crée un nouveau personnage.
- **Entrée** enchaîne logiquement les lignes (personnage → dialogue → personnage…). Sur une ligne vide, Entrée change de type.
- « INT. … » tapé dans une action devient automatiquement un en-tête de scène.
- Annuler / rétablir : ⌘Z / ⇧⌘Z.

### Couleurs des personnages
Dans **Personnages**, chaque personnage a sa couleur (blanc, orange, ou n'importe quelle couleur avec « + »). Le nom s'affiche dans cette couleur, en plus de la pastille. À l'écran, une couleur peu lisible sur le fond est ajustée automatiquement (un nom blanc reste blanc en thème sombre, et devient gris foncé en thème clair). Vous pouvez désactiver l'affichage en couleur.

À l'export : cochez **« Noms des personnages en couleur »** pour la version couleur (fichier `…-couleur.pdf`), ou laissez décoché pour la **version classique** en noir et blanc. La mise en page est identique dans les deux versions. Sur papier blanc, le blanc est imprimé en gris foncé.

### Ce que fait (et ne fait jamais) l'analyse
- Le texte transcrit **n'est jamais reformulé**. On retire seulement les annonces de prénom et les commandes. Le texte d'origine et les horodatages sont conservés pour chaque réplique.
- Un prénom **annoncé** (« Lucas. » ou « Lucas, » précédé d'une pause) ouvre une réplique. Un prénom **dans la phrase** (« J'étais avec Lucas », « Lucas ! », « Lucas, regarde-moi » enchaîné) reste du dialogue.
- **Prénom oublié** : une pause suivie d'un changement net de hauteur de voix propose un autre personnage, toujours **signalé**. La hauteur de voix est un indice, pas une preuve : une seule personne qui joue quatre rôles peut avoir deux voix proches.
- **Silences** : mesurés dans l'audio (seuil en dB et durées réglables). Ils sont *proposés* en pointillé — « (un temps) » dès 1,5 s, « (long silence) » dès 4 s — et ne vont dans le PDF qu'une fois acceptés.
- Aucune structure imposée (hook, appel à l'action…), aucun ton ajouté : l'histoire reste la vôtre.

---

## 4. Accès depuis le téléphone

Le téléphone et le PC doivent être sur **le même réseau Wi-Fi**.

```bash
./start.sh --phone
```

Le serveur passe en HTTPS (obligatoire pour que le navigateur autorise le micro) et affiche une adresse comme `https://192.168.1.20:8765/#pair=…`. Ouvrez-la sur le téléphone.

**Le certificat** est créé sur votre PC par une petite autorité de certification locale (`openssl`, rien ne sort du réseau). La première fois, le téléphone affiche un avertissement : iPhone « Afficher les détails » → « visiter ce site web » ; Android « Paramètres avancés » → « Continuer ».

**Pour l'appli hors ligne (à faire une seule fois)** — sans cette étape, le navigateur refuse de garder l'appli en mémoire :
1. Sur le téléphone, ouvrez `https://<nom-du-PC>.local:8765/scriptvoice-ca.crt` (adresse affichée par le serveur).
2. **iPhone** : « Autoriser » → Réglages → « Profil téléchargé » → Installer. Puis Réglages → Général → Informations → **Réglages des certificats** → activer « ScriptVoice CA ».
   **Android** : Paramètres → Sécurité → Chiffrement et identifiants → Installer un certificat → Certificat CA.
3. Rouvrez le lien de l'appli : plus d'avertissement. Puis Partager → « Sur l'écran d'accueil » (iPhone) ou « Installer l'application » (Android).

Ensuite l'appli s'ouvre depuis l'écran d'accueil **sans réseau** : écriture, personnages, enregistrement, dictée, export PDF. Les prises à transcrire par Whisper attendent dans la file et partent quand vous retrouvez le Wi-Fi du PC. Ce certificat ne vaut que pour votre PC ; supprimez `server/data/ca*.pem` pour en créer un nouveau (il faudra le réinstaller).

Vous pouvez aussi fournir votre propre certificat (ex. [mkcert](https://github.com/FiloSottile/mkcert)) : `./start.sh --phone --cert monpc.pem --key monpc-key.pem`.


**Transfert** : chaque appareil garde ses propres projets. Dans *Export PDF → Téléphone ↔ PC* : « Envoyer ce projet au PC » (mis en file d'attente si le PC est éteint) et « Projets sur le PC… » pour les récupérer de l'autre côté. Si les deux versions ont divergé, l'application le signale. Le PC garde une copie de chaque version remplacée.

**Sécurité** : le serveur n'écoute sur le réseau qu'avec `--phone`/`--lan`. Toutes les routes de données exigent le jeton d'appairage (dans `server/data/token.txt` ; supprimez ce fichier pour en générer un nouveau). Rien ne sort de votre réseau local.

---

## 5. Coûts réels (honnêtement)

- **Logiciel : 0 €.** Tout est libre : faster-whisper (MIT), modèles Whisper (MIT), jsPDF (MIT), Courier Prime (SIL OFL).
- **Matériel** : un PC capable de faire tourner Whisper. Avec ≥ 8 Go de RAM, `small` convient ; `large-v3-turbo` demande ≈ 3 Go de RAM libre et va bien plus vite sur un processeur récent (Apple Silicon, ou carte NVIDIA avec `--device cuda`).
- **Disque** : 0,5 à 1,6 Go pour le modèle. Audio des prises : ≈ 0,5 Mo par minute (téléphone).
- **Électricité / réseau** : le PC doit être allumé pour transcrire. Aucun service cloud, donc aucune facture d'hébergement. Accéder au PC depuis l'extérieur de chez vous demande un outil tiers (VPN, Tailscale…) : ce n'est pas inclus et ce n'est pas nécessaire.

---

## 6. Limites connues

- Sur le téléphone seul, seule la dictée du navigateur est disponible : plus approximative que Whisper pour les silences et l'attribution par la voix (voir §1, note 4). Elle n'a pas encore été validée sur un vrai iPhone.
- Whisper peut mal entendre un prénom rare : ajoutez des variantes dans *Personnages* (« Autres façons de l'annoncer »).
- L'attribution par la voix n'est qu'une suggestion. Elle est toujours signalée dans la relecture.
- Les sauvegardes locales vivent dans le navigateur. Effacer les données du site les supprime : exportez régulièrement en `.svproj`.
- Sur iPhone, verrouiller l'écran pendant un enregistrement peut couper le micro. L'audio déjà capté est conservé (écrit chaque seconde) et récupéré au retour : « Enregistrement interrompu récupéré ».
- Pas de suivi de révisions colorées, ni de pages A/B. La mention « (SUITE) » est gérée.

---

## 7. Développement et tests

```
app/          application (PWA statique, sans étape de build)
  js/parse.js      transcription → scénario (annonces, commandes, voix, silences)
  js/paginate.js   pagination « cinéma » (marges, SUITE, en-têtes jamais orphelins)
  js/pdf.js        rendu PDF (jsPDF + Courier Prime 12 pt)
  js/fountain.js   import / export Fountain
  js/analysis.js   silences (RMS) + hauteur de voix (YIN), indépendant du moteur
server/       serveur personnel Python (faster-whisper, file d'attente, transfert)
tests/        tests automatiques
maquettes/    captures ordinateur et téléphone, PDF d'exemple
docs/AUDIT.md audit des solutions gratuites
```

```bash
npm install && npm test                         # 17 tests (parseur, pagination, PDF, Fountain)
tests/make_fixtures.sh                          # crée des improvisations de test avec les voix de macOS
SV_SERVER=http://localhost:8765 SV_TOKEN=… node tests/e2e.mjs tests/fixtures/skit4.wav Lucas,Emma,Nadia,Karim
```

**Mise à jour de l'appli** : après une modification du code, lancez `python3 tools_bump.py <version>`. Chaque fichier JS est alors chargé avec un numéro de version, et les téléphones ne gardent jamais d'anciens fichiers en cache.

**Changer de moteur** : le serveur isole la transcription dans une classe (`FasterWhisperEngine`). L'application n'attend que `{ words: [{ w, s, e, p }], duration }`. Un adaptateur whisper.cpp ou un autre moteur se branche sans toucher à l'interface.
