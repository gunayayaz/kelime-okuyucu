import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/translate.js';
import { PERSON_LIMIT, IP_LIMIT } from '../api/_limit.js';

let calls = 0, status = 200, text = '{"translation":"ev","examples":[]}';
globalThis.fetch = async () => {
  calls++;
  return new Response(JSON.stringify({ content: [{ text }] }), { status });
};

async function ask({ ip, cookie }) {
  const out = { headers: {} };
  const res = {
    setHeader(k, v) { out.headers[k] = v; },
    status(c) { out.status = c; return this; },
    json(b) { out.body = b; return this; },
    end() { return this; },
  };
  const headers = { 'x-real-ip': ip };
  if (cookie) headers.cookie = cookie;
  await handler({ method: 'POST', headers, body: { word: 'house', context: 'a house', from: 'English', to: 'Turkish' } }, res);
  out.cookie = out.headers['Set-Cookie']?.split(';')[0];
  return out;
}

test('one browser gets 50 a day, another on the same IP still works', async () => {
  const ip = '10.0.0.1';
  const first = await ask({ ip });
  assert.match(first.headers['Set-Cookie'], /HttpOnly; Secure/);
  const { cookie } = first;
  // the rest at once: parallel requests must not slip past the count
  const rest = await Promise.all(Array.from({ length: PERSON_LIMIT + 9 }, () => ask({ ip, cookie })));
  assert.equal(rest.filter(r => r.status === 200).length, PERSON_LIMIT - 1);
  const before = calls;
  const over = await ask({ ip, cookie });
  assert.equal(over.status, 429);
  assert.deepEqual(over.body, { error: 'daily_limit', scope: 'person' });
  assert.equal(calls, before, 'a blocked request must not call Claude');
  assert.equal((await ask({ ip })).status, 200);
});

test('clearing the cookie runs into the IP limit', async () => {
  const ip = '10.0.0.2';
  for (let i = 0; i < IP_LIMIT; i++) assert.equal((await ask({ ip })).status, 200);
  assert.equal((await ask({ ip })).body.scope, 'network');
  assert.equal((await ask({ ip: '10.0.0.3' })).status, 200);
});

test('IPv6 addresses in one /64 count together', async () => {
  for (let i = 0; i < IP_LIMIT; i++) await ask({ ip: `2001:db8:0:1::${i.toString(16)}` });
  assert.equal((await ask({ ip: '2001:db8:0:1:a:b:c:d' })).status, 429);
  assert.equal((await ask({ ip: '2001:db8:0:2::1' })).status, 200);
});

test('calls Claude rejected are not counted', async () => {
  const ip = '10.0.0.4';
  const { cookie } = await ask({ ip });
  status = 500;
  for (let i = 0; i < PERSON_LIMIT; i++) assert.equal((await ask({ ip, cookie })).status, 502);
  status = 200;
  assert.equal((await ask({ ip, cookie })).status, 200);
});

test('a new day starts from zero', async t => {
  const ip = '10.0.0.5';
  const { cookie } = await ask({ ip });
  for (let i = 1; i < PERSON_LIMIT; i++) await ask({ ip, cookie });
  assert.equal((await ask({ ip, cookie })).status, 429);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 86400000 });
  assert.equal((await ask({ ip, cookie })).status, 200);
});

test('an unusable reply still counts, because it was paid for', async () => {
  const ip = '10.0.0.6';
  const { cookie } = await ask({ ip });
  const good = text;
  text = 'no json here';
  for (let i = 1; i < PERSON_LIMIT; i++) assert.equal((await ask({ ip, cookie })).status, 502);
  text = good;
  assert.equal((await ask({ ip, cookie })).status, 429);
});
