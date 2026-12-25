import http from 'node:http';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const { DATABASE_URL, APP_PASSWORD, SESSION_SECRET, PORT = 3000 } = process.env;
for (const [k, v] of Object.entries({ DATABASE_URL, APP_PASSWORD, SESSION_SECRET })) {
  if (!v) { console.error(`Set ${k} before starting.`); process.exit(1); }
}

/* ---------- data ---------- */

pg.types.setTypeParser(1082, v => v);               // date: keep YYYY-MM-DD
pg.types.setTypeParser(1083, v => v.slice(0, 5));   // time: HH:MM
const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 5 });
pool.on('error', e => console.error('database connection lost:', e.message));

const realDate = v => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const text = max => ({ sql: `text not null default ''`, ok: v => typeof v === 'string' && v.length <= max });
const int = (min, max) => ({ sql: `integer not null default ${min}`, ok: v => Number.isInteger(v) && v >= min && v <= max });
const bool = { sql: 'boolean not null default false', ok: v => typeof v === 'boolean' };
const name = { sql: "text not null default ''", ok: v => typeof v === 'string' && v.trim() !== '' && v.length <= 30 };
const maybeDay = { sql: 'date', ok: v => v === '' || (typeof v === 'string' && realDate(v)) };
const maybeTime = { sql: 'time', ok: v => v === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(v) };

const tables = {
  // the daily columns, in the order of pos. A removed column is switched off, so its blocks can come back.
  habits: { name, pos: int(0, 9999), off: bool },
  // one block: the id is its day and column, like 2027-01-05_german. v is how the session felt: 0 not done, 1 bad, 2 so-so, 3 good
  marks: { v: int(0, 3) },
  // the categories of the to-dos, in the same way: one with to-dos is only switched off
  cats: { name, pos: int(0, 9999), off: bool },
  // date: the day it is planned for, or empty while it is unassigned
  todos: { title: text(200), detail: text(2000), mins: int(0, 600), kind: text(30), cat: text(50), date: maybeDay, time: maybeTime, done: bool, doneOn: maybeDay, result: text(20), hard: text(2000) },
};

const q = s => `"${s}"`;
const toDb = (col, v) => (v === '' && !col.sql.startsWith('text') ? null : v);

async function put(client, table, id, body) {
  const cols = Object.keys(body), vals = cols.map(c => toDb(tables[table][c], body[c]));
  await client.query(
    `insert into ${q(table)} (id${cols.map(c => ', ' + q(c)).join('')}) values ($1${cols.map((_, i) => `, $${i + 2}`).join('')})
     on conflict (id) do update set ${cols.map(c => `${q(c)} = excluded.${q(c)}`).join(', ')}`, [id, ...vals]);
}

/* The first version had a plan for January, a separate log and German in minutes. Its tables (sessions, areas, german, log) stay in the database, unused.
   What I added, planned or finished there moves over. */
const oldKind = `case kind when 'project' then 'Small project' when 'step' then '' else initcap(kind) end`;
const fromFirstVersion = [
  `insert into todos (id, title, detail, mins, kind, cat, date, time, done, "doneOn")
     select id, title, detail, mins, ${oldKind}, case when area in (select id from cats) then area else '' end, case when done then coalesce(date, "doneOn") else date end, time, done, "doneOn"
     from sessions where slot = '' on conflict (id) do nothing`,
  `update todos t set date = coalesce(s.date, t.date), time = s.time, done = s.done, "doneOn" = s."doneOn"
     from sessions s where s.id = t.id and s.slot <> '' and (s.done or s.date is not null)`,
  `update todos t set result = l.result, hard = l.hard from log l where t.done and t.title = l.what and t."doneOn" = l.date`,
];

async function prepare() {
  for (let i = 1; ; i++) {
    try { await pool.query('select 1'); break; } catch (e) {
      if (i === 30) throw e;
      console.log(`waiting for the database (${e.code || e.message})`);
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(4120271)');
    for (const [table, cols] of Object.entries(tables)) {
      await client.query(`create table if not exists ${q(table)} (id text primary key)`);
      for (const [c, t] of Object.entries(cols)) await client.query(`alter table ${q(table)} add column if not exists ${q(c)} ${t.sql}`);
    }
    await client.query('create table if not exists meta (key text primary key, at timestamptz not null default now())');
    // Each part is loaded once, so nothing you remove later comes back.
    const once = async key => (await client.query('insert into meta (key) values ($1) on conflict do nothing', [key])).rowCount > 0;
    const had = async table => (await client.query('select to_regclass($1) as t', [table])).rows[0].t !== null;
    if (await once('columns')) {
      for (const [pos, name] of ['German', 'DSA', 'Learning'].entries()) await put(client, 'habits', name.toLowerCase(), { name, pos });
      // Minutes say nothing about how it felt, so every day with German counts as good.
      if (await had('german')) await client.query(`insert into marks (id, v) select id || '_german', 3 from german where m > 0`);
      console.log('set up the columns');
    }
    if (await once('courses')) {
      const seed = JSON.parse(readFileSync(new URL('seed.json', import.meta.url), 'utf8'));
      for (const { id, ...cat } of seed.cats) await put(client, 'cats', id, cat);
      for (const { id, ...todo } of seed.todos) await put(client, 'todos', id, todo);
      if (await had('sessions')) for (const sql of fromFirstVersion) await client.query(sql);
      console.log('loaded the courses');
    }
    await client.query('commit');
  } catch (e) { await client.query('rollback'); throw e; } finally { client.release(); }
}

/* ---------- sign-in ---------- */

const DAYS = 90;
const hash = v => createHash('sha256').update(String(v)).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));
// The password is part of the key, so changing it signs every device out.
const sign = exp => createHmac('sha256', SESSION_SECRET + '\n' + APP_PASSWORD).update(String(exp)).digest('base64url');
const cookie = (value, age) => `session=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;

function signedIn(req) {
  const [exp, mac] = (/(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie || '')?.[1] || '').split('.');
  return !!mac && Number(exp) > Date.now() && same(mac, sign(exp));
}

let misses = [];
async function login(body, res) {
  misses = misses.filter(t => t > Date.now() - 5 * 60e3);
  if (misses.length >= 30) return send(res, 429, { error: 'Too many attempts. Wait five minutes.' });
  if (typeof body?.password !== 'string' || !same(body.password, APP_PASSWORD)) {
    misses.push(Date.now());
    await new Promise(r => setTimeout(r, 400));
    return send(res, 401, { error: 'That password is not right.' });
  }
  const exp = Date.now() + DAYS * 864e5;
  send(res, 200, { ok: true }, { 'set-cookie': cookie(`${exp}.${sign(exp)}`, DAYS * 86400) });
}

/* ---------- http ---------- */

const headers = {
  'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'strict-transport-security': 'max-age=31536000', 'x-robots-tag': 'noindex',
};

function send(res, status, body, extra = {}) {
  res.writeHead(status, { ...headers, 'content-type': 'application/json', 'cache-control': 'no-store', ...extra });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

const file = (name, type) => {
  const data = readFileSync(new URL(`public/${name}`, import.meta.url));
  return { data, head: { ...headers, 'content-type': type, 'cache-control': 'no-cache', etag: `"${createHash('sha256').update(data).digest('hex').slice(0, 16)}"` } };
};
const index = file('index.html', 'text/html; charset=utf-8');
const files = { '/': index, '/app.js': file('app.js', 'text/javascript; charset=utf-8'), '/style.css': file('style.css', 'text/css; charset=utf-8'), '/icon.svg': file('icon.svg', 'image/svg+xml') };

async function readJson(req) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw Object.assign(new Error('Send JSON.'), { status: 415 });
  let size = 0; const parts = [];
  for await (const c of req) {
    if ((size += c.length) > 32768) throw Object.assign(new Error('Too large.'), { status: 413 });
    parts.push(c);
  }
  try { return JSON.parse(Buffer.concat(parts)); } catch { throw Object.assign(new Error('Not valid JSON.'), { status: 400 }); }
}

function check(table, body) {
  const bad = m => { throw Object.assign(new Error(m), { status: 400 }); };
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) bad('Nothing to save.');
  for (const [k, v] of Object.entries(body)) if (!Object.hasOwn(tables[table], k) || !tables[table][k].ok(v)) bad(`Not a valid value for ${k.slice(0, 30)}.`);
  return body;
}

async function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://x'), { method } = req;

  if (pathname === '/healthz') { await pool.query('select 1'); return send(res, 200, { ok: true }); }
  if (files[pathname] && (method === 'GET' || method === 'HEAD')) {
    const f = files[pathname];
    if (req.headers['if-none-match'] === f.head.etag) { res.writeHead(304, f.head); return res.end(); }
    res.writeHead(200, f.head); return res.end(method === 'HEAD' ? undefined : f.data);
  }
  if (pathname === '/api/login' && method === 'POST') return login(await readJson(req), res);
  if (!pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found.' });
  if (!signedIn(req)) return send(res, 401, { error: 'Sign in first.' });

  if (pathname === '/api/logout' && method === 'POST') return send(res, 200, { ok: true }, { 'set-cookie': cookie('', 0) });
  if (pathname === '/api/state' && method === 'GET') {
    const names = Object.keys(tables), rows = await Promise.all(names.map(n => pool.query(`select ${['id', ...Object.keys(tables[n])].map(q).join(', ')} from ${q(n)}`)));
    return send(res, 200, Object.fromEntries(names.map((n, i) => [n, rows[i].rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ''])))])));
  }

  const [, table, id] = /^\/api\/([a-z]+)\/([\w-]{1,64})$/.exec(pathname) || [];
  if (!table || !Object.hasOwn(tables, table) || (table === 'marks' && !(realDate(id.slice(0, 10)) && /^_[\w-]{1,50}$/.test(id.slice(10)))) || (['habits', 'cats'].includes(table) && id.length > 50)) return send(res, 404, { error: 'Not found.' });
  if (method === 'PUT') { await put(pool, table, id, check(table, await readJson(req))); return send(res, 200, { ok: true }); }
  if (method === 'PATCH') {
    const body = check(table, await readJson(req)), cols = Object.keys(body);
    const r = await pool.query(`update ${q(table)} set ${cols.map((c, i) => `${q(c)} = $${i + 2}`).join(', ')} where id = $1`, [id, ...cols.map(c => toDb(tables[table][c], body[c]))]);
    return r.rowCount ? send(res, 200, { ok: true }) : send(res, 404, { error: 'That entry no longer exists.' });
  }
  if (method === 'DELETE') { await pool.query(`delete from ${q(table)} where id = $1`, [id]); return send(res, 200, { ok: true }); }
  send(res, 405, { error: 'Not allowed.' });
}

const server = http.createServer((req, res) => handle(req, res).catch(e => {
  const status = e.status || (/^2[23]/.test(e.code || '') ? 400 : 500);
  if (status === 500) console.error(req.method, req.url, e);
  if (res.headersSent) return res.end();
  send(res, status, { error: e.status ? e.message : status === 400 ? 'Something in that entry is missing or not valid.' : 'Something went wrong on the server.' });
}));

await prepare();
server.listen(PORT, () => console.log(`listening on ${PORT}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(() => pool.end().then(() => process.exit(0))); server.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref(); });
