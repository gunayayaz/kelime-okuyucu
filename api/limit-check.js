// TEMPORARY: preview-only check of the real cache; removed before merge. Never calls Claude.
import { getCache } from '@vercel/functions';
const sleep = ms => new Promise(r => setTimeout(r, ms));
export default async function handler(req, res) {
  if (process.env.VERCEL_ENV !== 'preview') return res.status(404).end();
  const errors = [], orig = console.error;
  console.error = (...a) => { errors.push(a.map(String).join(' ').slice(0, 200)); };
  const cache = getCache(), key = 'rb-check', t0 = Date.now(), log = [];
  log.push(['persisted from last call', await cache.get(key)]);
  const base = Date.now();
  for (const wait of [0, 50, 300, 1000, 3000]) {
    await cache.set(key, base + wait, { ttl: 86400 });
    const set = Date.now(); await sleep(wait);
    log.push([`read ${wait}ms after write`, (await cache.get(key)) === base + wait, Date.now() - set]);
  }
  await cache.set('rb-check-fresh-' + base, 7, { ttl: 86400 });
  log.push(['new key read at once', await cache.get('rb-check-fresh-' + base)]);
  console.error = orig;
  const ctx = globalThis[Symbol.for('@vercel/request-context')]?.get?.() || {};
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ log, errors, ctxKeys: Object.keys(ctx), endpointSet: !!process.env.RUNTIME_CACHE_ENDPOINT, headersSet: !!process.env.RUNTIME_CACHE_HEADERS, ms: Date.now() - t0 });
}
