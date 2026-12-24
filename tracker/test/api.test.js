// Needs an empty Postgres database: DATABASE_URL=postgres://localhost/tracker_test npm test
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const PORT = 3999, base = `http://127.0.0.1:${PORT}`, env = { ...process.env, PORT, APP_PASSWORD: 'right password', SESSION_SECRET: 'test secret' };
let app, cookie = '';
const start = async () => {
  app = spawn(process.execPath, ['server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  for await (const line of app.stdout) if (String(line).includes('listening')) return;
  throw new Error('server did not start');
};
const stop = () => new Promise(r => { app.once('exit', r); app.kill(); });
const call = (method, path, body, headers = {}) => fetch(base + path, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) });
const state = async () => (await call('GET', '/api/state')).json();

before(start);
after(stop);

test('nothing is readable or writable without signing in', async () => {
  for (const [m, p] of [['GET', '/api/state'], ['PUT', '/api/german/2027-01-04'], ['PATCH', '/api/areas/go'], ['DELETE', '/api/sessions/2027-01-04-1']]) assert.equal((await call(m, p, m === 'GET' || m === 'DELETE' ? undefined : { m: 30 })).status, 401);
  assert.equal((await call('POST', '/api/login', { password: 'wrong' })).status, 401);
  assert.equal((await call('GET', '/api/state', undefined, { cookie: `session=${Date.now() + 1e9}.forged` })).status, 401);
});

test('the right password signs in with a locked-down cookie', async () => {
  const r = await call('POST', '/api/login', { password: 'right password' }), c = r.headers.get('set-cookie');
  assert.equal(r.status, 200);
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(c.includes(flag));
  cookie = c.split(';')[0];
});

test('starts with the plan', async () => {
  const s = await state();
  assert.equal(s.sessions.length, 13);
  assert.equal(s.areas.length, 5);
  assert.deepEqual([s.sessions[0].date, s.sessions[0].time, s.sessions[0].done], ['', '', false]);
});

test('saves, changes, clears and deletes', async () => {
  assert.equal((await call('PATCH', '/api/sessions/2027-01-04-1', { date: '2027-01-06', time: '18:30' })).status, 200);
  let s = (await state()).sessions.find(x => x.id === '2027-01-04-1');
  assert.deepEqual([s.date, s.time, s.title], ['2027-01-06', '18:30', 'Set up FastAPI']);
  await call('PATCH', '/api/sessions/2027-01-04-1', { date: '', time: '' });
  s = (await state()).sessions.find(x => x.id === '2027-01-04-1');
  assert.deepEqual([s.date, s.time], ['', '']);
  await call('PUT', '/api/german/2027-01-05', { m: 60 });
  await call('PUT', '/api/german/2027-01-05', { m: 90 });
  assert.deepEqual((await state()).german, [{ id: '2027-01-05', m: 90 }]);
  await call('DELETE', '/api/german/2027-01-05');
  assert.deepEqual((await state()).german, []);
});

test('refuses bad input', async () => {
  for (const [p, b] of [['/api/german/2027-01-05', { m: 'x' }], ['/api/sessions/a', { nope: 1 }], ['/api/sessions/a', { date: '2027-02-31' }], ['/api/sessions/a', { title: 'no week' }], ['/api/sessions/a', { links: [{ t: 'x', u: 'javascript:alert(1)' }] }], ['/api/sessions/a', { constructor: 1 }]]) assert.equal((await call('PUT', p, b)).status, 400, JSON.stringify(b));
  assert.equal((await call('PUT', '/api/meta/a', { key: 'x' })).status, 404);
  assert.equal((await call('PATCH', '/api/log/missing', { what: 'x' })).status, 404);
  assert.equal((await fetch(base + '/api/german/2027-01-05', { method: 'PUT', headers: { cookie }, body: '{"m":30}' })).status, 415);
  assert.equal((await call('GET', '/../server.js')).status, 404);
});

test('a restart keeps changes and does not load the plan again', async () => {
  await call('DELETE', '/api/sessions/2027-02-22-we');
  await stop(); await start();
  assert.equal((await state()).sessions.length, 12);
});
