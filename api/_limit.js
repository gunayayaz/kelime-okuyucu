// Daily translation limits, counted in Vercel's Runtime Cache (free, no setup).
// Per person: a random id in a cookie. Per IP address: a backstop for people who
// clear the cookie; it is higher because everyone on the same Wi-Fi shares one IP.
// The cache can drop entries early, so the counts are approximate by design.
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

// Reading and writing a count are two steps, so requests take turns within an instance.
let queue = Promise.resolve();
function inTurn(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

async function read(key) {
  return Number(await getCache().get(key)) || 0;
}
async function write(key, n) {
  await getCache().set(key, n, { ttl: DAY });
}

// Counts one translation. Returns { blocked: 'person' | 'network' } when a limit is
// reached, otherwise { refund } to give the word back if the translation fails.
export async function takeWord(req, res) {
  const day = new Date().toISOString().slice(0, 10);   // resets at 00:00 UTC
  const ip = String(req.headers['x-real-ip'] || 'unknown');
  const ipHash = createHash('sha256').update(network(ip)).digest('hex').slice(0, 32);
  const personKey = `rb-limit:${day}:id:${visitorId(req, res)}`;
  const ipKey = `rb-limit:${day}:ip:${ipHash}`;

  return inTurn(async () => {
    const [person, net] = await Promise.all([read(personKey), read(ipKey)]);
    if (person >= PERSON_LIMIT) return { blocked: 'person' };
    if (net >= IP_LIMIT) return { blocked: 'network' };
    await Promise.all([write(personKey, person + 1), write(ipKey, net + 1)]);
    return {
      refund: () => inTurn(async () => {
        const [p, n] = await Promise.all([read(personKey), read(ipKey)]);
        await Promise.all([write(personKey, Math.max(0, p - 1)), write(ipKey, Math.max(0, n - 1))]);
      }),
    };
  });
}
