// Daily translation limits, counted in Vercel's Runtime Cache (free, no setup).
// Per person: a random id in a cookie. Per IP address: a backstop for people who
// clear the cookie; it is higher because everyone on the same Wi-Fi shares one IP.
// The cache can drop entries early, so the counts are close but not guaranteed exact.
import { createHash, randomUUID } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { getCache } from '@vercel/functions';

export const PERSON_LIMIT = 50;
export const IP_LIMIT = 200;

const COOKIE = 'rb-id';
const DAY = 24 * 60 * 60;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Returns the visitor's id, setting the cookie on a first visit.
function visitorId(req, res) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)rb-id=([^;]+)/);
  if (m && UUID.test(m[1])) return m[1];
  const id = randomUUID();
  res.setHeader('Set-Cookie', `${COOKIE}=${id}; Path=/; Max-Age=${365 * DAY}; HttpOnly; Secure; SameSite=Lax`);
  return id;
}

// One home connection owns a whole IPv6 /64, so count that instead of the single address.
function network(ip) {
  if (!isIPv6(ip) || ip.includes('.')) return ip;
  const [head, tail] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const full = tail === undefined ? a : [...a, ...Array(8 - a.length - b.length).fill('0'), ...b];
  return full.slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(':');
}

// The running server keeps today's counts in memory. The cache carries them over to the
// next server instance; it can briefly return an older value, so the higher count wins.
let memory = { day: '', counts: new Map() };

// Reserves one translation. Returns { blocked: 'person' | 'network' } when a limit is reached.
// Otherwise call keep() once Claude has answered, or refund() if it could not be reached.
export async function takeWord(req, res) {
  const day = new Date().toISOString().slice(0, 10);   // resets at 00:00 UTC
  if (memory.day !== day) memory = { day, counts: new Map() };
  const { counts } = memory;
  const ip = String(req.headers['x-real-ip'] || 'unknown');
  const ipHash = createHash('sha256').update(network(ip)).digest('hex').slice(0, 32);
  const personKey = `rb-limit:${day}:id:${visitorId(req, res)}`;
  const ipKey = `rb-limit:${day}:ip:${ipHash}`;
  const keys = [personKey, ipKey];

  // No awaiting between the checks and the reservation, so parallel requests cannot slip past.
  const saved = await Promise.all(keys.map(k => getCache().get(k)));
  keys.forEach((k, i) => counts.set(k, Math.max(Number(saved[i]) || 0, counts.get(k) || 0)));
  if (counts.get(personKey) >= PERSON_LIMIT) return { blocked: 'person' };
  if (counts.get(ipKey) >= IP_LIMIT) return { blocked: 'network' };
  for (const k of keys) counts.set(k, counts.get(k) + 1);

  return {
    keep: () => Promise.all(keys.map(k => getCache().set(k, counts.get(k), { ttl: DAY }))),
    refund: () => { for (const k of keys) counts.set(k, counts.get(k) - 1); },
  };
}
