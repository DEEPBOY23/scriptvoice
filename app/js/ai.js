// Bouton « Demander à l'IA » (facultatif) : remet un texte mal formaté en script « NOM : réplique ».
// L'appel part directement de l'appareil vers le service choisi, avec la clé de l'utilisateur.
// Sans clé, l'appli fonctionne normalement (reconnaissance sans IA).
import { prefs } from './store.js';

export const PROVIDERS = {
  openai: { label: 'ChatGPT (OpenAI)', model: 'gpt-5-mini', keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'sk-…' },
  claude: { label: 'Claude (Anthropic)', model: 'claude-haiku-5-5', keyUrl: 'https://console.anthropic.com/settings/keys', keyHint: 'sk-ant-…' },
  gemini: { label: 'Gemini (Google)', model: 'gemini-3.5-flash-lite', keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'AIza…' },
};

const RETIRED = /^gemini-(1\.|2\.0|2\.5)/;

export function aiConf() {
  const c = prefs.get('ai', {}) || {};
  const provider = PROVIDERS[c.provider] ? c.provider : 'claude';
  const keys = c.keys || {}, models = c.models || {};
  // anciens modèles fermés par le service : on passe au modèle par défaut actuel
  for (const [k, m] of Object.entries(models)) if (RETIRED.test(m || '')) models[k] = PROVIDERS[k]?.model;
  return { provider, key: keys[provider] || '', model: models[provider] || PROVIDERS[provider].model, keys, models };
}
export function setAiConf({ provider, key, model }) {
  const c = aiConf();
  prefs.set('ai', { provider, keys: { ...c.keys, [provider]: key.trim() }, models: { ...c.models, [provider]: model.trim() || PROVIDERS[provider].model } });
}
export const aiReady = () => !!aiConf().key;

const SYSTEM = `Tu remets en forme des textes de scénario en français. Tu ne réécris rien, tu n'inventes rien, tu ne résumes rien : chaque mot du texte d'origine est conservé, dans le même ordre.
Réponds UNIQUEMENT avec le script, une ligne par élément, sans Markdown, sans commentaire :
- en-tête de scène : « INT. LIEU — MOMENT » ou « EXT. LIEU — MOMENT »
- réplique : « NOM : texte » (nom du personnage en MAJUSCULES)
- indication de jeu : « NOM (indication) : texte »
- voix off : « NOM (OFF) : texte »
- action / description : la phrase telle quelle, sur sa propre ligne
- transition : « FONDU AU NOIR. », « CUT. »…
Déduis qui parle d'après le sens (alternance, prénoms interpellés, tirets de dialogue, « dit Lucas »). Si tu ne sais vraiment pas, mets la ligne en action.`;

async function call({ provider, key, model }, system, user) {
  let r, j;
  if (provider === 'openai') {
    r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) });
    j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
    return j.choices?.[0]?.message?.content || '';
  }
  if (provider === 'claude') {
    r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model, max_tokens: 8000, system, messages: [{ role: 'user', content: user }] }) });
    j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
    return (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  }
  r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }] }) });
  j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(/no longer available|not found/i.test(j.error?.message || '') ? `Le modèle « ${model} » n'est plus proposé par Google. Mettez « ${PROVIDERS.gemini.model} » dans le champ Modèle.` : j.error?.message || 'HTTP ' + r.status);
  return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
}

// Texte brut -> texte au format « NOM : réplique », que la reconnaissance sans IA lit ensuite.
export async function aiFormat(text, names = []) {
  const conf = aiConf();
  if (!conf.key) throw new Error('Aucune clé d\'IA réglée.');
  const user = (names.length ? `Personnages déjà connus : ${names.join(', ')}.\n\n` : '') + 'Texte :\n' + text;
  const out = await call(conf, SYSTEM, user);
  return out.replace(/^```\w*\n?|```$/gm, '').trim();
}

// Petit essai pour vérifier la clé dans les réglages.
export async function aiTest(conf) {
  const out = await call(conf, 'Réponds seulement « OK ».', 'Test');
  return out.trim().slice(0, 40);
}
