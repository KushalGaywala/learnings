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
const day = { sql: 'date not null', ok: v => typeof v === 'string' && realDate(v) };
const maybeDay = { sql: 'date', ok: v => v === '' || day.ok(v) };
const maybeTime = { sql: 'time', ok: v => v === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(v) };
const links = {
  sql: `jsonb not null default '[]'`, json: true,
  ok: v => Array.isArray(v) && v.length <= 10 && v.every(l => typeof l?.t === 'string' && /^https:\/\//.test(l?.u) && JSON.stringify(l).length < 600),
};

const tables = {
  sessions: { week: day, slot: text(10), area: text(20), title: text(200), detail: text(2000), mins: int(5, 600), kind: text(20), links, date: maybeDay, time: maybeTime, done: bool, doneOn: maybeDay },
  german: { m: int(0, 1440) },
  log: { date: day, area: text(20), what: text(300), kind: text(20), result: text(20), hard: text(2000), planned: bool },
  areas: { name: text(100), start: day, end: day, test: text(1000), links, passed: maybeDay },
};

const q = name => `"${name}"`;
const toDb = (col, v) => (col.json ? JSON.stringify(v) : v === '' && !col.sql.startsWith('text') ? null : v);

async function put(client, table, id, body) {
  const cols = Object.keys(body), vals = cols.map(c => toDb(tables[table][c], body[c]));
  await client.query(
    `insert into ${q(table)} (id${cols.map(c => ', ' + q(c)).join('')}) values ($1${cols.map((_, i) => `, $${i + 2}`).join('')})
     on conflict (id) do update set ${cols.map(c => `${q(c)} = excluded.${q(c)}`).join(', ')}`, [id, ...vals]);
}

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
    for (const [name, cols] of Object.entries(tables)) {
      await client.query(`create table if not exists ${q(name)} (id text primary key${Object.entries(cols).map(([c, t]) => `, ${q(c)} ${t.sql}`).join('')})`);
    }
    await client.query('create table if not exists meta (key text primary key, at timestamptz not null default now())');
    // The plan is loaded once. Deleting everything later does not bring it back.
    const first = await client.query(`insert into meta (key) values ('seeded') on conflict do nothing`);
    if (first.rowCount) {
      const seed = JSON.parse(readFileSync(new URL('seed.json', import.meta.url), 'utf8'));
      for (const [table, rows] of Object.entries(seed)) for (const { id, ...row } of rows) await put(client, table, id, row);
      console.log('loaded the starting plan');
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
    const names = Object.keys(tables), rows = await Promise.all(names.map(n => pool.query(`select * from ${q(n)}`)));
    return send(res, 200, Object.fromEntries(names.map((n, i) => [n, rows[i].rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ''])))])));
  }

  const [, table, id] = /^\/api\/([a-z]+)\/([\w-]{1,64})$/.exec(pathname) || [];
  if (!table || !Object.hasOwn(tables, table) || (table === 'german' && !realDate(id))) return send(res, 404, { error: 'Not found.' });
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
