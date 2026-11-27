// Invite initiale de Whisper : aide l'orthographe des prénoms et la ponctuation des annonces.
// (Ce n'est pas une IA générative : Whisper l'utilise seulement comme contexte de reconnaissance.)
const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
export function whisperPrompt(p) {
  const names = p.characters.map(c => cap(c.name));
  const parts = [];
  if (names.length) parts.push(`Personnages : ${names.join(', ')}.`);
  if (names.length >= 2) parts.push(`${names[0]}. Bonjour. ${names[1]}. Salut.`);
  const lex = (p.settings?.lexicon || []).filter(Boolean);
  if (lex.length) parts.push(`Vocabulaire : ${lex.join(', ')}.`);
  parts.push('Scène. Intérieur cuisine, nuit. Action. Il entre. Fin action.');
  return parts.join(' ');
}
// Mots à favoriser (paramètre « hotwords » de faster-whisper) : prénoms + lexique du projet.
export function whisperHotwords(p) {
  return [...p.characters.map(c => cap(c.name)), ...(p.settings?.lexicon || [])].filter(Boolean).join(', ');
}
