// Vercel serverless function: page -> here -> Claude API
// The API key lives only on the server (ANTHROPIC_API_KEY), never in the page.
import { takeWord } from './_limit.js';

const LANGS = ['English', 'Turkish', 'German', 'Dutch', 'French', 'Spanish'];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const { word, context, from, to } = req.body || {};
  if (typeof word !== 'string' || !word || word.length > 40 || !LANGS.includes(from) || !LANGS.includes(to)) {
    return res.status(400).end();
  }
  const ctx = String(context || '').slice(0, 300);

  const prompt =
    `You are a dictionary helper for a reader. The text is written in ${from}. ` +
    `Word: "${word}". It appears in this context: "${ctx}". ` +
    `1) Give the meaning of the word AS USED IN THIS CONTEXT, in ${to} (base form if helpful, 1-4 words). ` +
    `2) Write 2 natural example sentences in ${from} that use the word, each with its translation in ${to}: ` +
    `the first a short, simple sentence (beginner level), the second an intermediate-level sentence. ` +
    `Reply with ONLY JSON: {"translation":"...","examples":[{"sentence":"...","translation":"..."},{"sentence":"...","translation":"..."}]}`;

  // If the counter itself is down, translating still works.
  const slot = await takeWord(req, res).catch(() => ({}));
  if (slot.blocked) return res.status(429).json({ error: 'daily_limit', scope: slot.blocked });
  // If Claude could not be reached, the word is given back.
  const fail = status => {
    slot.refund?.();
    return res.status(status).end();
  };

  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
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
    if (!r.ok) return fail(r.status === 429 ? 429 : 502);
  } catch (e) {
    return fail(502);
  }

  // From here on Claude has answered and been paid for, so the word counts even if the reply is unusable.
  await slot.keep?.().catch(() => {});
  try {
    const data = await r.json();
    const text = (data.content || []).map(c => c.text || '').join('');
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return res.status(502).end();
    const out = JSON.parse(m[0]);
    if (typeof out.translation !== 'string') return res.status(502).end();
    return res.status(200).json(out);
  } catch (e) {
    return res.status(502).end();
  }
}
