const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const AREAS = {fullstack:'Web', dsa:'DSA', devops:'DevOps', go:'Go', ml:'AI/ML', rust:'Rust', german:'German', other:'Other'};
const KINDS = {exercise:'Exercise', project:'Small project', test:'Test'};
const RESULTS = ['passed', 'needed hints', 'repeat'];
const DAY = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

/* dates: plain local YYYY-MM-DD strings */
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dt = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const add = (s, n) => { const d = dt(s); d.setDate(d.getDate() + n); return iso(d); };
const gap = (a, b) => Math.round((dt(b) - dt(a)) / 864e5);
const mon = s => add(s, -((dt(s).getDay() + 6) % 7));
const today = () => iso(new Date());
const fmt = (s, o) => dt(s).toLocaleDateString('en-GB', o);
const short = s => fmt(s, {day:'numeric', month:'short'});
const long = s => fmt(s, {weekday:'long', day:'numeric', month:'long'});
const okDate = s => /^\d{4}-\d\d-\d\d$/.test(s || '');
const span = w => { const e = add(w, 6); return `${w.slice(5, 7) === e.slice(5, 7) ? dt(w).getDate() : fmt(w, {day:'numeric', month:'long'})} to ${fmt(e, {day:'numeric', month:'long', year:'numeric'})}`; };
const dur = m => m >= 60 ? `${+(m / 60).toFixed(1)} h` : `${m} min`;
const when = s => { const n = gap(today(), s); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : n === -1 ? 'yesterday' : `${-n} days ago`; };

/* state */
const S = {sessions:new Map(), german:new Map(), log:new Map(), areas:new Map()};
const queue = {}, times = {};
let busy = 0, writes = 0, failed = false, status = 'load', week = '', open = null, toastT = 0;
const all = c => [...S[c]].map(([id, v]) => ({id, ...v}));
const byTime = (a, b) => (a.date || '9').localeCompare(b.date || '9') || (a.time || '99').localeCompare(b.time || '99') || a.id.localeCompare(b.id);
const sess = () => all('sessions').filter(s => okDate(s.week)).sort(byTime);
const areas = () => all('areas').filter(a => okDate(a.start) && okDate(a.end)).sort((a, b) => a.start.localeCompare(b.start));
const logs = () => all('log').filter(l => okDate(l.date)).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* server */
async function api(method, path, body) {
  const r = await fetch('/api/' + path, {method, headers:body ? {'content-type':'application/json'} : {}, body:body && JSON.stringify(body)});
  if (r.status === 401 && path !== 'login') { status = 'login'; render(); throw Error('signed out'); }
  if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || 'The server did not answer.');
  return r.json();
}
async function load() {
  const at = writes;
  try {
    const s = await api('GET', 'state');
    if (busy || at !== writes) { if (status !== 'ok') return load(); return; }   // something was saved meanwhile
    for (const c of Object.keys(S)) S[c] = new Map(s[c].map(({id, ...v}) => [id, v]));
    status = 'ok'; render();
  } catch { if (status === 'load') { status = 'slow'; render(); } }
}
/* one write at a time per entry; if one fails, show what the server really has */
function write(method, path, body) {
  const p = (queue[path] || Promise.resolve()).catch(() => {}).then(() => api(method, path, body));
  queue[path] = p; busy++; writes++;
  p.catch(e => { failed = true; if (status === 'ok') say(`Not saved. ${e instanceof TypeError ? 'Check your connection.' : e.message}`); })
    .finally(() => { if (!--busy && failed) { failed = false; if (status === 'ok') load(); } });
}
function create(c, id, v) { S[c].set(id, v); write('PUT', `${c}/${id}`, v); render(); }
function patch(c, id, v) { S[c].set(id, {...S[c].get(id), ...v}); write('PATCH', `${c}/${id}`, v); render(); }
function remove(c, id) { const old = S[c].get(id); S[c].delete(id); write('DELETE', `${c}/${id}`); render(); return () => create(c, id, old); }

function say(msg, label, fn) {
  const t = $('#toast'); clearTimeout(toastT);
  t.textContent = msg; t.hidden = false;
  if (fn) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { t.hidden = true; fn(); }; t.append(b); }
  toastT = setTimeout(() => { t.hidden = true; }, fn ? 9000 : 5000);
}

/* pieces */
const tag = a => `<span class="tag">${esc(AREAS[a] || a)}</span>`;
const links = s => (Array.isArray(s.links) ? s.links : []).filter(l => /^https:\/\//.test(l.u)).map(l => ` <a href="${esc(l.u)}">${esc(l.t)}</a>`).join(',');
const opts = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('');

function item(s) {
  return `<div class="it${s.done ? ' done' : ''}"><button class="tick" data-a="tick" data-id="${esc(s.id)}" aria-pressed="${!!s.done}" aria-label="Done: ${esc(s.title)}">${s.done ? '✓' : ''}</button>
  <span class="time">${esc(s.time || '--:--')}</span><div><button class="ttl" data-a="edit" data-id="${esc(s.id)}">${esc(s.title)}</button> ${tag(s.area)} <span class="meta">${dur(+s.mins || 60)}</span>
  <p class="det">${esc(s.detail)}${links(s)}</p></div></div>`;
}
function german(d) {
  const m = +(S.german.get(d)?.m) || 0;
  return `<div class="g"><span class="blk" role="group" aria-label="German on ${esc(long(d))}">${[30, 60, 90, 120].map(n => `<button data-a="ger" data-id="${d}" data-n="${n}" aria-pressed="${m >= n}" aria-label="${dur(n)}"></button>`).join('')}</span><span class="meta">German ${m ? dur(m) : '0'} of 2 h</span></div>`;
}

function viewWeek() {
  const t = today(), list = sess(), here = list.filter(s => s.week === week), late = week >= mon(t) ? list.filter(s => !s.done && s.week < mon(t) && s.week < week) : [];
  const tray = here.filter(s => !s.date), rep = logs().filter(l => l.result === 'repeat' && !l.planned), left = here.filter(s => !s.done);
  const chips = s => `<div class="chips"><input type="time" id="t-${esc(s.id)}" data-time="${esc(s.id)}" value="${esc(times[s.id] || s.time)}" aria-label="Start time">${DAY.map((n, i) => `<button data-a="plan" data-id="${esc(s.id)}" data-d="${add(week, i)}" aria-label="Plan for ${esc(long(add(week, i)))}">${n}</button>`).join('')}</div>`;
  return `<div class="row bar"><button class="sq" data-a="go" data-d="${add(week, -7)}" aria-label="Previous week">‹</button><button class="sq" data-a="go" data-d="${add(week, 7)}" aria-label="Next week">›</button><h2>${esc(span(week))}</h2>
  ${week !== mon(t) ? `<button data-a="go" data-d="${mon(t)}">This week</button>` : ''}<button class="p" data-a="new">Add session</button></div>
  ${late.length ? `<div class="box"><h3>Left over from earlier weeks</h3>${late.map(s => `<div class="un">${tag(s.area)} <b>${esc(s.title)}</b> <span class="meta">week of ${short(s.week)}</span><div class="chips"><button data-a="pull" data-id="${esc(s.id)}">Move to this week</button><button data-a="tick" data-id="${esc(s.id)}">Mark done</button></div></div>`).join('')}</div>` : ''}
  ${rep.length ? `<div class="box"><h3>Due for a repeat</h3>${rep.map(l => `<div class="un">${tag(l.area)} <b>${esc(l.what)}</b> <span class="meta">by ${esc(long(add(l.date, 14)))}</span><div class="chips"><button data-a="again" data-id="${esc(l.id)}">Add to this week</button></div></div>`).join('')}</div>` : ''}
  ${tray.length ? `<div class="box"><h3>Still to plan</h3><p class="meta">Set a start time if you have one, then pick a day.</p>${tray.map(s => `<div class="un"><button class="ttl" data-a="edit" data-id="${esc(s.id)}">${esc(s.title)}</button> ${tag(s.area)} <span class="meta">${dur(+s.mins || 60)}${s.slot === 'we' ? ', weekend' : s.slot ? ', weekday' : ''}</span><p class="det">${esc(s.detail)}${links(s)}</p>${s.done ? '' : chips(s)}</div>`).join('')}</div>` : ''}
  <ol class="days">${DAY.map((n, i) => { const d = add(week, i), its = here.filter(s => s.date === d);
    return `<li class="day${d === t ? ' now' : ''}"><div class="d"><b>${n}</b><span>${d === t ? 'Today' : esc(short(d))}</span></div><div class="items">${its.map(item).join('') || '<p class="none">No tech session</p>'}</div>${german(d)}</li>`; }).join('')}</ol>
  ${left.length ? `<div class="row" style="margin-top:18px"><button data-a="skip">Move ${left.length === 1 ? 'the unfinished session' : `all ${left.length} unfinished sessions`} to next week</button><span class="meta">Bad week? Skip tech and keep German.</span></div>` : ''}`;
}

function viewYear() {
  const as = areas(), t = today();
  if (!as.length) return '<div class="row bar"><h2>The year</h2></div><p>No areas yet.</p>';
  const y = as[0].start.slice(0, 4), a0 = `${y}-01-01`, tot = gap(a0, `${+y + 1}-01-01`), pc = d => Math.max(0, Math.min(100, gap(a0, d) / tot * 100)), nowBar = t >= a0 && pc(t) < 100 ? `<em style="left:${pc(t)}%"></em>` : '';
  const free = Math.round(gap(as[as.length - 1].end, `${y}-12-31`) / 7), proj = logs().filter(l => l.kind === 'project').length, need = ['fullstack', 'devops', 'go'].map(k => as.find(a => a.id === k)).filter(Boolean);
  return `<div class="row bar"><h2>${y}: one area at a time</h2></div>
  <div class="axis" aria-hidden="true">${[...Array(12)].map((_, i) => { const m = new Date(+y, i, 1).toLocaleDateString('en-GB', {month:'short'}); return `<i>${m[0]}<s>${m.slice(1)}</s></i>`; }).join('')}</div>
  ${as.map(a => `<section class="ar"><div class="track"><u class="${a.passed ? 'ok' : ''}" style="left:${pc(a.start)}%;width:${Math.max(1, pc(add(a.end, 1)) - pc(a.start))}%"></u>${nowBar}</div>
    <div class="cols"><div><h3>${esc(a.name)}</h3><p>${esc(short(a.start))} to ${esc(short(a.end))}, ${Math.round((gap(a.start, a.end) + 1) / 7)} weeks</p><p class="meta">${a.passed ? `Learned ${esc(okDate(a.passed) ? short(a.passed) : '')}` : t < a.start ? `Starts ${when(a.start)}` : t > a.end ? 'Past its end date' : `In progress, ${gap(t, a.end)} days left`}</p></div>
    <div><p><b>Test:</b> ${esc(a.test)}</p><p class="det">Learn from:${links(a)}</p></div></div>
    <div class="row"><button data-a="pass" data-id="${esc(a.id)}">${a.passed ? 'Undo passed' : 'I passed the test'}</button>${a.passed ? '' : `<button data-a="shift" data-id="${esc(a.id)}">Move it a week later</button><label>Start<input type="date" id="s-${esc(a.id)}" data-area="${esc(a.id)}" data-f="start" value="${esc(a.start)}"></label><label>End<input type="date" id="n-${esc(a.id)}" data-area="${esc(a.id)}" data-f="end" value="${esc(a.end)}"></label>`}</div></section>`).join('')}
  <div class="box"><h3>${free > 0 ? `${free} free weeks left at the end of ${y}` : 'No free weeks left this year'}</h3><p>They are there for weeks that slip. Moving an area a week later moves the ones after it too.</p></div>
  <div class="box"><h3>Ready for a bigger project when</h3>${need.map(a => `<p>${a.passed ? '✓' : '○'} ${esc(a.name)} learned</p>`).join('')}<p>${proj >= 3 ? '✓' : '○'} Three small projects finished (${Math.min(proj, 3)} of 3)</p></div>`;
}

function viewLog() {
  const ls = logs(), seen = {}; ls.forEach(l => { seen[l.area] ??= l.date; });
  const active = ['dsa', ...areas().filter(a => a.passed || a.start <= today()).map(a => a.id)];
  return `<div class="row bar"><h2>Practice log</h2>${ls.length ? '<button data-a="copy">Copy for PLAN.md</button>' : ''}<button class="p" data-a="newlog">Add entry</button></div>
  <div class="since">${[...new Set(active)].map(a => `<div><b>${esc(AREAS[a] || a)}</b><span class="meta">${seen[a] ? `Last practised ${when(seen[a])}` : 'Not practised yet'}</span></div>`).join('')}</div>
  ${ls.length ? `<table class="stack"><thead><tr><th>Date</th><th>Area</th><th>What</th><th>Result</th><th>What was hard</th><th></th></tr></thead><tbody>${ls.map(l => `<tr><td class="dt" data-l="Date">${esc(short(l.date))}</td><td data-l="Area">${tag(l.area)}</td><td data-l="What">${esc(l.what)} <span class="meta">${esc(KINDS[l.kind] || '')}</span></td><td data-l="Result">${esc(l.result)}</td><td data-l="Hard part">${esc(l.hard)}</td><td data-l=""><button data-a="editlog" data-id="${esc(l.id)}">Edit</button></td></tr>`).join('')}</tbody></table>`
  : '<div class="box"><h3>Your first entry goes here</h3><p>Add one after each exercise, small project or test. When you tick off a session, you can log it in one tap.</p></div>'}`;
}

function head() {
  const t = today(), list = sess(), todo = list.filter(s => !s.done), up = todo.filter(s => s.date && s.date >= t)[0], un = todo.filter(s => !s.date && s.week >= mon(t)).sort((a, b) => a.week.localeCompare(b.week));
  let h;
  if (up) h = `<p>Next session, ${when(up.date)}</p><p class="big">${esc(up.title)}</p><p>${esc(long(up.date))}${up.time ? ', ' + esc(up.time) : ''}, ${dur(+up.mins || 60)}</p><div class="row"><button class="p" data-a="tick" data-id="${esc(up.id)}">Mark done</button><button data-a="edit" data-id="${esc(up.id)}">Change</button></div>`;
  else if (un.length) { const w = un[0].week, n = un.filter(s => s.week === w).length; h = `<p>${w > t ? `Starts ${when(w)}` : 'This week'}</p><p class="big">${n} session${n > 1 ? 's' : ''} to plan</p><p>Week of ${esc(fmt(w, {day:'numeric', month:'long'}))}. First up: ${esc(un[0].title)}.</p><div class="row"><button class="p" data-a="go" data-d="${w}">Plan that week</button></div>`; }
  else h = `<p>${esc(long(t))}</p><p class="big">Nothing planned</p><p>Add a session to see it here.</p><div class="row"><button class="p" data-a="new">Add session</button></div>`;
  $('#next').innerHTML = h;
  const g = DAY.reduce((n, _, i) => n + (+(S.german.get(add(mon(t), i))?.m) || 0), 0), as = areas();
  $('#figs').innerHTML = [[`${list.filter(s => s.done).length}/${list.length}`, 'sessions done'], [`${+(g / 60).toFixed(1)}/14 h`, 'German this week'], [`${as.filter(a => a.passed).length}/${as.length}`, 'areas learned']].map(([b, s]) => `<div class="fig"><b>${b}</b><span>${s}</span></div>`).join('');
}

const view = () => ['week', 'year', 'log'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'week';
function startWeek() {
  const m = mon(today()), l = sess(); if (l.some(s => s.week === m)) return m;
  return l.filter(s => !s.done && s.week > m).map(s => s.week).sort()[0] || m;
}
function render() {
  document.querySelectorAll('nav a').forEach(a => a.hash === '#' + view() ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (status !== 'ok') {
    const m = {load:['Opening your plan', 'One moment'], login:['This plan is private', 'Sign in'], slow:['Your plan did not load', 'Check your connection, then reload']}[status];
    $('#next').innerHTML = `<p>${m[0]}</p><p class="big">${m[1]}</p>` + (status === 'login' ? '<form id="login"><label>Password<input id="pw" type="password" autocomplete="current-password" required></label><button class="p">Sign in</button></form><p id="lerr" role="alert"></p>' : '');
    $('#figs').innerHTML = ''; $('#view').innerHTML = ''; $('nav').hidden = true; if ($('#ed').open) $('#ed').close(); $('#pw')?.focus(); return;
  }
  $('nav').hidden = false;
  week ||= startWeek();
  const f = document.activeElement, key = f && $('#view').contains(f) ? (f.id ? '#' + CSS.escape(f.id) : f.dataset.a ? `[data-a="${f.dataset.a}"]` + ['id', 'd', 'n'].filter(k => f.dataset[k]).map(k => `[data-${k}="${CSS.escape(f.dataset[k])}"]`).join('') : '') : '';
  head();
  $('#view').innerHTML = {week:viewWeek, year:viewYear, log:viewLog}[view()]();
  if (key) $('#view').querySelector(key)?.focus({preventScroll:true});
}

/* editor */
const val = id => $('#' + id).value.trim();
function editor(type, id, v) {
  open = {type, id}; const S1 = type === 'session';
  $('#ed').innerHTML = `<h2 id="edh">${id ? 'Edit' : 'Add'} ${S1 ? 'session' : 'log entry'}</h2><form id="f">` + (S1 ? `
    <label class="w">What<input id="e-title" maxlength="140" value="${esc(v.title)}"></label>
    <label class="w">Details<textarea id="e-detail" maxlength="1500">${esc(v.detail)}</textarea></label>
    <label>Area<select id="e-area">${opts(AREAS, v.area)}</select></label>
    <label>Length in minutes<input id="e-mins" type="number" min="5" max="600" step="5" value="${esc(v.mins)}"></label>
    <label>Day<input id="e-date" type="date" value="${esc(v.date)}"></label>
    <label>Start time<input id="e-time" type="time" value="${esc(v.time)}"></label>
    <p class="w meta">Leave the day empty to keep it under "Still to plan" for the week of ${esc(short(v.week))}.</p>` : `
    <label>Date<input id="e-date" type="date" value="${esc(v.date)}"></label>
    <label>Area<select id="e-area">${opts(AREAS, v.area)}</select></label>
    <label class="w">What<input id="e-title" maxlength="200" value="${esc(v.what)}"></label>
    <label>Type<select id="e-kind">${opts(KINDS, v.kind)}</select></label>
    <label>Result<select id="e-result">${opts(Object.fromEntries(RESULTS.map(r => [r, r])), v.result)}</select></label>
    <label class="w">What was hard<textarea id="e-detail" maxlength="1500">${esc(v.hard)}</textarea></label>`) + `
    <p class="w" id="err" role="alert"></p><div class="w row"><button class="p" type="submit">Save</button><button type="button" data-a="close">Cancel</button>${id ? '<button type="button" data-a="del">Delete</button>' : ''}</div></form>`;
  open.base = v; if (!$('#ed').open) $('#ed').showModal(); $('#e-title').focus();
}
const newSession = () => editor('session', '', {title:'', detail:'', area:'other', mins:60, date:'', time:'', week});
const newLog = v => editor('log', '', {date:today(), area:'dsa', what:'', kind:'exercise', result:'passed', hard:'', ...v});
const shut = () => { open = null; $('#ed').close(); };
$('#ed').addEventListener('close', () => { open = null; });

$('#ed').addEventListener('submit', e => {
  e.preventDefault(); if (!open) return;
  const {type, id, base} = open, title = val('e-title'), date = val('e-date');
  if (!title) { $('#err').textContent = 'Say what it is first.'; $('#e-title').focus(); return; }
  if (type === 'session') {
    const mins = Math.min(600, Math.max(5, +val('e-mins') || 60)), v = {title, detail:val('e-detail'), area:val('e-area'), mins, date, time:val('e-time'), week:date ? mon(date) : base.week};
    if (id) patch('sessions', id, v); else create('sessions', uid(), {...v, done:false, slot:'', kind:'exercise', links:[]});
    week = v.week;
  } else {
    if (!date) { $('#err').textContent = 'Pick a date.'; $('#e-date').focus(); return; }
    const v = {date, area:val('e-area'), what:title, kind:val('e-kind'), result:val('e-result'), hard:val('e-detail')};
    if (id) patch('log', id, v); else create('log', uid(), {...v, planned:false});
  }
  shut(); render(); say('Saved.');
});

document.addEventListener('submit', async e => {
  if (e.target.id !== 'login') return;
  e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
  try { await api('POST', 'login', {password:$('#pw').value}); status = 'load'; await load(); }
  catch (x) { b.disabled = false; $('#lerr').textContent = x instanceof TypeError ? 'Check your connection.' : x.message; $('#pw').select(); }
});

/* actions */
const act = {
  out: async () => { try { await api('POST', 'logout'); } catch { return say('Could not sign out. Check your connection.'); } for (const c of Object.keys(S)) S[c].clear(); status = 'login'; render(); },
  go: d => { week = d.d; if (view() !== 'week') location.hash = 'week'; render(); },
  new: newSession, newlog: () => newLog({}), close: shut,
  edit: d => { const s = S.sessions.get(d.id); if (s) editor('session', d.id, s); },
  editlog: d => { const l = S.log.get(d.id); if (l) editor('log', d.id, l); },
  del: () => { const {type, id} = open, undo = remove(type === 'session' ? 'sessions' : 'log', id); shut(); say('Deleted.', 'Undo', undo); },
  tick: d => { const s = S.sessions.get(d.id); if (!s) return; const done = !s.done;
    patch('sessions', d.id, {done, doneOn:done ? today() : ''});
    if (done) say('Done.', 'Add to log', () => newLog({area:s.area, what:s.title, kind:s.kind || 'exercise'})); },
  plan: d => { const time = $('#t-' + CSS.escape(d.id))?.value || ''; patch('sessions', d.id, {date:d.d, time}); say(`Planned for ${long(d.d)}${time ? ', ' + time : ''}.`, 'Undo', () => patch('sessions', d.id, {date:'', time:''})); },
  pull: d => { const o = S.sessions.get(d.id); patch('sessions', d.id, {week, date:'', time:''}); say('Moved here.', 'Undo', () => patch('sessions', d.id, {week:o.week, date:o.date, time:o.time})); },
  skip: () => { const old = sess().filter(s => s.week === week && !s.done), to = add(week, 7); old.forEach(s => patch('sessions', s.id, {week:to, date:'', time:''}));
    say(`Moved to the week of ${short(to)}.`, 'Undo', () => old.forEach(s => patch('sessions', s.id, {week:s.week, date:s.date, time:s.time}))); },
  again: d => { const l = S.log.get(d.id); create('sessions', uid(), {title:l.what, detail:'Do it again from memory.', area:l.area, mins:60, date:'', time:'', week, done:false, slot:'', kind:l.kind || 'exercise', links:[]}); patch('log', d.id, {planned:true}); say('Added under "Still to plan".'); },
  ger: d => { const n = +d.n, m = +(S.german.get(d.id)?.m) || 0, v = {m:m === n ? n - 30 : n}; S.german.has(d.id) ? patch('german', d.id, v) : create('german', d.id, v); },
  pass: d => { const a = S.areas.get(d.id); patch('areas', d.id, {passed:a.passed ? '' : today()}); if (!a.passed) say('Well done.', 'Add to log', () => newLog({area:d.id, what:`${a.name} test`, kind:'test'})); },
  shift: d => { const as = areas(), i = as.findIndex(a => a.id === d.id), mv = as.slice(i).filter(a => !a.passed), go = n => mv.forEach(a => patch('areas', a.id, {start:add(a.start, n), end:add(a.end, n)}));
    const from = as[i].start <= today(); mv.forEach(a => patch('areas', a.id, {start:from && a.id === d.id ? a.start : add(a.start, 7), end:add(a.end, 7)}));
    say(mv.length > 1 ? `Moved this and ${mv.length - 1} later area${mv.length > 2 ? 's' : ''}.` : 'Moved.', 'Undo', () => go(0)); },
  copy: async () => { const c = s => String(s || '').replace(/\|/g, '\\|').replace(/\s+/g, ' '), rows = logs().reverse().map(l => `| ${l.date} | ${AREAS[l.area] || l.area} | ${c(l.what)} | ${l.result} | ${c(l.hard)} |`).join('\n');
    try { await navigator.clipboard.writeText(rows); say('Copied as table rows.'); } catch { say('Your browser blocked copying.'); } }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && act[b.dataset.a]) act[b.dataset.a](b.dataset); });
document.addEventListener('input', e => { if (e.target.dataset.time) times[e.target.dataset.time] = e.target.value; });
document.addEventListener('change', e => { const {area, f} = e.target.dataset; if (!area) return; const a = S.areas.get(area), v = e.target.value, n = {...a, [f]:v};
  if (!okDate(v) || n.start > n.end) { e.target.value = a[f]; say('The end has to come after the start.'); return; } patch('areas', area, {[f]:v}); });
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
let shown = today(); setInterval(() => { if (today() !== shown) { shown = today(); render(); } }, 60000);

/* start, and catch up with changes made on another device */
document.addEventListener('visibilitychange', () => { if (!document.hidden && status !== 'login' && !busy && !open) load(); });
render(); load();
