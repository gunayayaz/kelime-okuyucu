// TEMPORARY: preview-only check of the real cache; removed before merge. Never calls Claude.
import { takeWord } from './_limit.js';
export default async function handler(req, res) {
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end();
  const fake = { headers: { cookie: 'rb-id=00000000-0000-4000-8000-000000000001', 'x-real-ip': '192.0.2.1' } };
  const results = [];
  for (let i = 0; i < 20; i++) results.push((await takeWord(fake, res)).blocked || 'ok');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: results.filter(r => r === 'ok').length, blocked: results.filter(r => r !== 'ok'), hasRealIp: !!req.headers['x-real-ip'], region: process.env.VERCEL_REGION });
}
