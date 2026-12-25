// Run it with: docker compose -f compose.dev.yml run --build --rm api-test
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import pg from 'pg';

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
  for (const [m, p] of [['GET', '/api/state'], ['PUT', '/api/marks/2027-01-04_german'], ['PATCH', '/api/habits/german'], ['DELETE', '/api/todos/a']]) assert.equal((await call(m, p, m === 'GET' || m === 'DELETE' ? undefined : { v: 3 })).status, 401);
  assert.equal((await call('POST', '/api/login', { password: 'wrong' })).status, 401);
  assert.equal((await call('GET', '/api/state', undefined, { cookie: `session=${Date.now() + 1e9}.forged` })).status, 401);
});

test('the right password signs in with a locked-down cookie', async () => {
  const r = await call('POST', '/api/login', { password: 'right password' }), c = r.headers.get('set-cookie');
  assert.equal(r.status, 200);
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(c.includes(flag));
  cookie = c.split(';')[0];
});

const names = async () => (await state()).habits.filter(h => !h.off).sort((a, b) => a.pos - b.pos).map(h => h.name);
test('starts with three columns, and the courses with a day for everything', async () => {
  const s = await state(), days = s.todos.map(x => x.date).sort();
  assert.deepEqual(await names(), ['German', 'DSA', 'Learning']);
  assert.deepEqual(s.marks, []);
  assert.deepEqual(s.cats.sort((a, b) => a.pos - b.pos).map(c => c.name), ['Web', 'DevOps', 'Go', 'AI/ML', 'Rust']);
  assert.equal(s.todos.length, 99); assert.equal(new Set(days).size, 99, 'never two on one day'); assert.deepEqual([days[0], days.at(-1)], ['2027-01-05', '2027-12-09']);
  for (const x of s.todos) {
    const day = new Date(x.date).getUTCDay(); assert.ok(s.cats.some(c => c.id === x.cat));
    assert.equal(x.mins, day === 6 ? 180 : 60, x.title); assert.ok([2, 4, 6].includes(day), x.title);
  }
});

test('to-dos: saves, changes, clears and deletes', async () => {
  const one = async () => (await state()).todos.find(x => x.id === 'a');
  assert.equal((await call('PUT', '/api/todos/a', { title: 'Read' })).status, 200);
  assert.deepEqual(await one(), { id: 'a', title: 'Read', detail: '', mins: 0, kind: '', cat: '', date: '', time: '', done: false, doneOn: '', result: '', hard: '' });
  await call('PATCH', '/api/todos/a', { date: '2027-01-06', time: '18:30' });
  assert.deepEqual([(await one()).date, (await one()).time, (await one()).title], ['2027-01-06', '18:30', 'Read']);
  await call('PATCH', '/api/todos/a', { date: '', time: '' });
  assert.deepEqual([(await one()).date, (await one()).time], ['', '']);
  await call('DELETE', '/api/todos/a');
  assert.equal(await one(), undefined);
});

test('columns and blocks: adds, renames, switches off, marks', async () => {
  await call('PUT', '/api/habits/x1', { name: 'Sport', pos: 3, off: false }); await call('PATCH', '/api/habits/dsa', { name: 'Algorithms' }); await call('PATCH', '/api/habits/german', { off: true });
  assert.deepEqual(await names(), ['Algorithms', 'Learning', 'Sport']);
  await call('PUT', '/api/marks/2027-01-05_x1', { v: 2 }); await call('PUT', '/api/marks/2027-01-05_x1', { v: 1 });
  assert.deepEqual((await state()).marks, [{ id: '2027-01-05_x1', v: 1 }]);
});

test('refuses bad input', async () => {
  for (const [p, b] of [['/api/marks/2027-01-05_dsa', { v: 4 }], ['/api/marks/2027-01-05_dsa', { v: 'x' }], ['/api/habits/a', { name: '  ' }], ['/api/habits/a', { name: 'x'.repeat(31) }], ['/api/cats/a', { name: '' }], ['/api/cats/a', { color: 'red' }], ['/api/todos/a', { nope: 1 }], ['/api/todos/a', { date: '2027-02-31' }], ['/api/todos/a', { week: '2027-01-03' }], ['/api/todos/a', { mins: -5 }], ['/api/todos/a', { constructor: 1 }], ['/api/todos/a', {}]]) assert.equal((await call('PUT', p, b)).status, 400, JSON.stringify(b));
  for (const p of ['/api/meta/a', '/api/sessions/a', '/api/marks/someday_dsa', '/api/marks/2027-02-31_dsa', '/api/marks/2027-01-05']) assert.equal((await call('PUT', p, { v: 1 })).status, 404, p);
  assert.equal((await call('PATCH', '/api/todos/missing', { title: 'x' })).status, 404);
  assert.equal((await fetch(base + '/api/marks/2027-01-05_dsa', { method: 'PUT', headers: { cookie }, body: '{"v":2}' })).status, 415);
  assert.equal((await call('GET', '/../server.js')).status, 404);
});

test('a restart keeps changes and does not bring anything back', async () => {
  await call('DELETE', '/api/habits/learning'); await call('DELETE', '/api/cats/rust'); await call('DELETE', '/api/todos/2027-01-04-1'); await call('PATCH', '/api/cats/go', { name: 'Golang' });
  await stop(); await start();
  const s = await state();
  assert.deepEqual(await names(), ['Algorithms', 'Sport']);
  assert.deepEqual(s.cats.map(c => c.name).sort(), ['AI/ML', 'DevOps', 'Golang', 'Web']); assert.equal(s.todos.length, 98);
});

test('upgrades a database from the first version', async t => {
  await stop();
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect(); t.after(() => db.end());
  await db.query(`drop table todos, cats, habits, marks, meta;
    create table sessions (id text primary key, week date not null, slot text not null default '', area text not null default '', title text not null default '', detail text not null default '', mins integer not null default 5, kind text not null default '', links jsonb not null default '[]', date date, time time, done boolean not null default false, "doneOn" date);
    create table german (id text primary key, m integer not null default 0);
    create table log (id text primary key, date date not null, area text not null default '', what text not null default '', kind text not null default '', result text not null default '', hard text not null default '', planned boolean not null default false);
    create table areas (id text primary key, name text not null default '', start date not null, "end" date not null, test text not null default '', links jsonb not null default '[]', passed date);
    create table meta (key text primary key, at timestamptz not null default now());
    insert into meta (key) values ('seeded');
    insert into areas (id, name, start, "end") values ('fullstack', 'FastAPI + Next.js', '2027-01-04', '2027-02-28');
    insert into german values ('2026-12-22', 120), ('2026-12-24', 30), ('2026-12-25', 0);
    insert into sessions (id, week, slot, area, title, mins, kind, date, done, "doneOn") values
      ('2027-01-04-1', '2027-01-04', '1', 'fullstack', 'Set up FastAPI', 60, 'exercise', '2027-01-06', true, '2027-01-07'),
      ('2027-01-04-we', '2027-01-04', 'we', 'fullstack', 'Build a basic API', 180, 'exercise', null, false, null),
      ('web', '2027-01-04', '', 'fullstack', 'Extra', 30, 'project', null, false, null),
      ('mine', '2027-01-11', '', 'other', 'My own', 30, 'exercise', null, false, null),
      ('nodate', '2027-01-04', '', 'other', 'Finished some time', 30, 'exercise', null, true, '2027-01-10');
    insert into log (id, date, area, what, kind, result, hard) values ('l', '2027-01-07', 'fullstack', 'Set up FastAPI', 'exercise', 'needed hints', 'uv')`);
  await start();
  const s = await state();
  assert.deepEqual(await names(), ['German', 'DSA', 'Learning']);
  assert.deepEqual(s.marks, [{ id: '2026-12-22_german', v: 3 }, { id: '2026-12-24_german', v: 3 }], 'every day with German stays marked');
  const get = (id, ...k) => { const x = s.todos.find(x => x.id === id); return k.map(k => x[k]); };
  assert.equal(s.todos.length, 102, 'the plan is loaded once, plus your own three');
  assert.deepEqual(get('mine', 'date', 'done', 'cat', 'kind'), ['', false, '', 'Exercise'], 'without a day it is unassigned');
  assert.deepEqual(get('nodate', 'date', 'done'), ['2027-01-10', true], 'a finished one gets the day it was done on');
  assert.deepEqual(get('web', 'cat', 'kind'), ['fullstack', 'Small project'], 'your own to-dos keep their category');
  assert.deepEqual(get('2027-01-04-1', 'date', 'done', 'doneOn', 'result', 'hard'), ['2027-01-06', true, '2027-01-07', 'needed hints', 'uv'], 'what was finished stays finished');
  assert.deepEqual(get('2027-01-04-we', 'date', 'done'), ['2027-01-09', false], 'the rest gets its day');
  await call('PATCH', '/api/habits/dsa', { name: 'Changed' }); await stop(); await start();
  assert.deepEqual(await names(), ['German', 'Changed', 'Learning'], 'it only happens once');
  assert.deepEqual((await db.query('select (select count(*)::int from sessions) s, (select count(*)::int from areas) a, (select count(*)::int from german) g')).rows[0], { s: 5, a: 1, g: 3 }, 'the old tables are untouched');
});
