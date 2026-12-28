// TEMPORARY: preview-only check of the real cache; removed before merge. Never calls Claude.
import { getCache } from '@vercel/functions';
import { takeWord } from './_limit.js';
const boot = Date.now();
export default async function handler(req, res) {
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end();
  const cookieId = '00000000-0000-4000-8000-000000000002';
  const fake = { headers: { cookie: 'rb-id=' + cookieId, 'x-real-ip': '192.0.2.2' } };
  const key = `rb-limit:${new Date().toISOString().slice(0, 10)}:id:${cookieId}`;
  const cache = getCache(), seen = [await cache.get(key)], results = [];
  for (let i = 0; i < 20; i++) { results.push((await takeWord(fake, res)).blocked || 'ok'); seen.push(await cache.get(key)); }
  // same writes, without takeWord
  const plain = [await cache.get('rb-plain')];
  for (let i = 0; i < 5; i++) { await cache.set('rb-plain', (Number(await cache.get('rb-plain')) || 0) + 1, { ttl: 86400 }); plain.push(await cache.get('rb-plain')); }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ boot, setCookie: res.getHeader('set-cookie') || null, results: results.join(' '), seen, plain });
}
