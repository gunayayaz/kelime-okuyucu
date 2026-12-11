// Vercel serverless function: sayfa -> burası -> Claude API
// API anahtarı sadece sunucuda (ANTHROPIC_API_KEY) durur, sayfada görünmez.
const LANGS = ['Türkçe', 'English', 'Deutsch', 'Nederlands', 'Français', 'Español'];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const { word, context, lang } = req.body || {};
  if (typeof word !== 'string' || word.length > 40 || !LANGS.includes(lang)) {
    return res.status(400).end();
  }
  const ctx = String(context || '').slice(0, 300);

  const prompt =
    `You are a dictionary helper. Word: "${word}". It appears in this context: "${ctx}". ` +
    `Give the meaning of the word AS USED IN THIS CONTEXT, in ${lang} (base form if helpful, 1-4 words). ` +
    `Then give 2 short, natural, common example sentences using the word, written in the same language as the word, each with a translation in ${lang}. ` +
    `If the word is already in ${lang}, translate it to English instead. ` +
    `Reply with ONLY JSON: {"translation":"...","examples":[{"sentence":"...","translation":"..."},{"sentence":"...","translation":"..."}]}`;

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-haiku-5-5',
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!r.ok) return res.status(r.status === 429 ? 429 : 502).end();
    const data = await r.json();
    const text = (data.content || []).map(c => c.text || '').join('');
    const m = text.match(/\{[\s\S]*\}/);
    return res.status(200).json(JSON.parse(m[0]));
  } catch (e) {
    return res.status(502).end();
  }
}
