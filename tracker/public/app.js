const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const FELT = ['not done', 'bad', 'so-so', 'good'];
const DAY = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const RESULTS = {passed:'Passed', 'needed hints':'Needed hints', repeat:'Do it again'};   // the words of the log in PLAN.md
const KINDS = ['Exercise', 'Small project', 'Course', 'Test'];   // suggestions; any word works

/* dates: plain local YYYY-MM-DD strings */
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dt = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const add = (s, n) => { const d = dt(s); d.setDate(d.getDate() + n); return iso(d); };
const weekOf = s => add(s, -dt(s).getDay());   // the Sunday it starts on
const today = () => iso(new Date());
const fmt = (s, o) => dt(s).toLocaleDateString('en-GB', o);
const short = s => fmt(s, {day:'numeric', month:'short'});
const long = s => fmt(s, {weekday:'long', day:'numeric', month:'long'});
const okDate = s => /^\d{4}-\d\d-\d\d$/.test(s || '');
const span = w => { const e = add(w, 6); return `${w.slice(5, 7) === e.slice(5, 7) ? dt(w).getDate() : fmt(w, {day:'numeric', month:'long'})} to ${fmt(e, {day:'numeric', month:'long', year:'numeric'})}`; };
const dur = m => m >= 60 ? `${+(m / 60).toFixed(1)} h` : `${m} min`;
const months = (m, n) => iso(new Date(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)).slice(0, 7);

/* state */
const S = {cats:new Map(), todos:new Map(), habits:new Map(), marks:new Map()};
const queue = {};
let busy = 0, writes = 0, failed = false, status = 'load', week = '', open = null, sel = '', jump = '', month = '', find = '', draft = null, held = '', toastT = 0;
/* draft: a new to-do that has no title yet, so it is not saved. */
const unfolded = new Set();   // the categories that are open on the to-do page
const all = c => [...S[c]].map(([id, v]) => ({id, ...v}));
const byTime = (a, b) => (a.date || '9').localeCompare(b.date || '9') || (a.time || '99').localeCompare(b.time || '99') || a.id.localeCompare(b.id);

/* columns and categories are both lists you can edit: a removed one that is in use is only switched off */
const live = c => all(c).filter(x => !x.off).sort((a, b) => a.pos - b.pos || a.id.localeCompare(b.id));
const habits = () => live('habits'), cats = () => live('cats');
const todos = () => all('todos').filter(s => !S.cats.get(s.cat)?.off);
const dated = () => todos().filter(s => s.date).sort(byTime);
const felt = (d, k) => +S.marks.get(`${d}_${k}`)?.v || 0;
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
function patch(c, id, v, draw = true) { S[c].set(id, {...S[c].get(id), ...v}); write('PATCH', `${c}/${id}`, v); if (draw) render(); }
function remove(c, id) { const old = S[c].get(id); S[c].delete(id); write('DELETE', `${c}/${id}`); render(); return () => create(c, id, old); }

/* while the large dialog is open nothing outside it can be clicked, so the message with its Undo has to be in it */
const settleToast = () => { const t = $('#toast'), to = $('#un').open ? $('#un') : document.body; if (t.parentElement !== to) to.append(t); };
function say(msg, label, fn) {
  const t = $('#toast'); clearTimeout(toastT); settleToast();
  t.textContent = msg; t.hidden = false;
  if (fn) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { t.hidden = true; fn(); }; t.append(b); }
  toastT = setTimeout(() => { t.hidden = true; }, fn ? 9000 : 5000);
}

/* pieces */
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const listed = a => new Intl.ListFormat('en-GB').format(a);
const opts = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('');
/* links are plain text in the details, so you can edit them */
const about = s => s.detail ? `<p>${esc(s.detail).replace(/https:\/\/[^\s]*[^\s.,;:)]/g, u => `<a href="${u}">${u.slice(8).replace(/\/$/, '')}</a>`)}</p>` : '';
const catName = s => S.cats.get(s.cat)?.name || '';
const facts = (s, ...more) => { const l = [...more, s.kind, +s.mins && dur(+s.mins)].filter(Boolean); return l.length ? `<span class="meta">${esc(l.join(', '))}</span>` : ''; };
const tick = s => `<button class="tick" data-a="tick" data-id="${esc(s.id)}" aria-pressed="${!!s.done}" aria-label="Done: ${esc(s.title)}">${s.done ? '✓' : ''}</button>`;

/* the daily columns: one block a day for how the session felt, never how long it took */
const block = (d, h) => { const v = felt(d, h.id); return `<button class="blk" aria-haspopup="dialog" data-a="ask" data-id="${d}" data-n="${esc(h.id)}" data-v="${v}" aria-label="${esc(h.name)}, ${esc(long(d))}: ${FELT[v]}" title="${esc(h.name)}: ${FELT[v]}"></button>`; };
const blocks = d => `<div class="marks">${habits().map(h => block(d, h)).join('')}</div>`;
const BIN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';
/* the names above the blocks: click one to rename or remove it, drag it to move the column (no real button, because browsers do not drag those).
   The + after the last one takes no room and only shows when you point at this line. Without a mouse the same is in the dialog of a name. */
const names = () => { const l = habits(), full = l.length >= LISTS.habits.most;
  return `<div class="marks">${l.map(h => `<div class="nm" role="button" tabindex="0" aria-haspopup="dialog" draggable="true" data-a="name" data-id="${esc(h.id)}" title="${esc(h.name)}"><span>${esc(h.name)}</span></div>`).join('')}</div><button class="nc${l.length ? '' : ' only'}" data-a="newcol" aria-haspopup="dialog" aria-label="Add column" title="${full ? LISTS.habits.full : 'Add column'}"${full ? ' disabled' : ''}>+</button>`; };
const legend = `<p class="lg">Felt ${[3, 2, 1, 0].map(v => `<span><i data-v="${v}"></i>${FELT[v]}</span>`).join('')}</p>`;
function groups() {
  const l = todos(), known = cats(), none = l.filter(s => !S.cats.has(s.cat));
  return [...known.map(c => ({...c, list:l.filter(s => s.cat === c.id)})), ...(none.length || !known.length ? [{id:'-', name:known.length ? 'No category' : 'To-dos', list:none}] : [])];
}

/* week: one to-do is a single line that opens in place. You plan it by dragging, or in the form behind the pencil. */
const PEN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19z"/><path d="M14 6.5l3.5 3.5"/></svg>';
const went = s => `<div class="row" role="group" aria-label="How it went">${Object.entries(RESULTS).map(([k, t]) => `<button data-a="result" data-id="${esc(s.id)}" data-n="${k}" aria-pressed="${s.result === k}">${t}</button>`).join('')}</div><label>What was hard<textarea id="h-${esc(s.id)}" data-hard="${esc(s.id)}" maxlength="1500">${esc(s.hard)}</textarea></label>`;
function item(s) {
  const id = esc(s.id), on = sel === s.id;
  return `<article class="it${s.done ? ' done' : ''}${on ? ' on' : ''}${held === s.id ? ' held' : ''}" id="i-${id}" draggable="${!on}" data-drag="${id}">${tick(s)}
  <div class="what"><button class="ttl" data-a="sel" data-id="${id}" aria-expanded="${on}">${s.time && s.date ? `<span class="time">${esc(s.time)}</span> ` : ''}${esc(s.title)}</button> ${facts(s, s.date && catName(s), s.done && RESULTS[s.result])}</div>
  <button class="pen" data-a="edit" data-id="${id}" aria-label="Edit ${esc(s.title)}" title="Edit">${PEN}</button>
  ${on ? `<div class="more">${about(s) || (s.done ? '' : '<p class="meta">No details.</p>')}${s.done ? went(s) : ''}</div>` : ''}</article>`;
}
function viewWeek() {
  const t = today(), list = dated(), here = list.filter(s => weekOf(s.date) === week), left = here.filter(s => !s.done), late = week === weekOf(t) ? list.filter(s => !s.done && s.date < week) : [];
  const old = late.length ? `<section class="late"><h3>Left from earlier weeks</h3><div class="scr" data-scroll="late">${late.map(s => `<div class="old"><p><b>${esc(s.title)}</b> <span class="meta">${esc([catName(s), short(s.date)].filter(Boolean).join(', '))}</span></p><button data-a="plan" data-id="${esc(s.id)}" data-d="${t}">Move to today</button><button data-a="tick" data-id="${esc(s.id)}">Done</button></div>`).join('')}</div></section>` : '';
  const day = (n, i) => { const d = add(week, i); return `<li class="day${d === t ? ' now' : d < t ? ' past' : ''}" data-drop="${d}"><h3>${n} <span>${d === t ? 'Today' : esc(short(d))}</span></h3><div class="items">${here.filter(s => s.date === d).map(item).join('')}</div>${blocks(d)}</li>`; };
  return `<div class="bar wk"><div class="step"><button id="prev" data-a="go" data-d="${add(week, -7)}" aria-label="Previous week">‹</button><button id="nxt" data-a="go" data-d="${add(week, 7)}" aria-label="Next week">›</button></div>
  <h2>${esc(span(week))}</h2>${week !== weekOf(t) ? `<button data-a="go" data-d="${weekOf(t)}">This week</button>` : ''}<button class="un-b" data-a="un" data-drop="" aria-haspopup="dialog">Unassigned <b>${todos().filter(s => !s.date).length}</b></button><button class="add" data-a="new" aria-label="Add to-do" title="Add to-do">+</button></div>
  <div class="agenda" data-scroll="${week}">${old}<div class="hd"><span>${here.length ? `${here.length - left.length} of ${here.length} done` : ''}</span>${names()}</div><ol>${DAY.map(day).join('')}</ol></div>
  <div class="foot">${left.length ? `<button data-a="skip">Move the remaining ${left.length === 1 ? 'to-do' : `${left.length} to-dos`} to next week</button>` : ''}${legend}</div>`;
}

/* month: a calendar with the blocks and to-dos of every day. Always six weeks, filled with the days before and after, so it never changes height */
function viewMonth() {
  const t = today(), first = month + '-01', start = weekOf(first), hs = habits(), list = dated().filter(s => s.date >= start && s.date <= add(start, 41));
  const event = s => `<a class="ev${s.done ? ' done' : ''}" href="#week" data-a="see" data-id="${esc(s.id)}" draggable="true" data-drag="${esc(s.id)}" title="${esc([s.title, catName(s)].filter(Boolean).join(', '))}"><span>${esc(s.title)}</span>${catName(s) ? `<i>${esc(catName(s))}</i>` : ''}</a>`;
  const cell = i => { const d = add(start, i), out = !d.startsWith(month), name = out && (!i || d.endsWith('-01')) ? ` <span>${fmt(d, {month:'short'})}</span>` : '';
    return `<li class="cd${out ? ' out' : ''}${d === t ? ' now' : ''}" data-drop="${d}"><button class="dn" data-a="see" data-d="${d}" aria-label="${esc(long(d))}${d === t ? ', today' : ''}. Open its week">${+d.slice(8)}${name}</button><div class="sq">${hs.map(h => block(d, h)).join('')}</div><div class="evs" data-a="see" data-d="${d}" data-scroll="m${d}">${list.filter(s => s.date === d).map(event).join('')}</div></li>`; };
  return `<div class="bar wk"><div class="step"><button id="prev" data-a="month" data-d="${months(month, -1)}" aria-label="Previous month">‹</button><button id="nxt" data-a="month" data-d="${months(month, 1)}" aria-label="Next month">›</button></div>
  <h2>${fmt(first, {month:'long', year:'numeric'})}</h2>${month !== t.slice(0, 7) ? `<button data-a="month" data-d="${t.slice(0, 7)}">This month</button>` : ''}</div>
  <div class="mh" aria-hidden="true">${DAY.map(x => `<span>${x}</span>`).join('')}</div><ol class="mo">${[...Array(42)].map((_, i) => cell(i)).join('')}</ol>
  <div class="un-r">${hs.length ? `<p class="meta">Blocks, in order: ${esc(listed(hs.map(h => h.name)))}</p>` : ''}${legend}</div>`;
}

/* todo: every category as a section you can change, with its to-dos to change in place */
function entry(s) {
  const id = esc(s.id), t = esc(s.title), fresh = s === draft, off = fresh && !s.title.trim() ? ' disabled' : '', o = Object.fromEntries([['', 'No category'], ...cats().map(c => [c.id, c.name])]);
  return `<li class="en${s.done ? ' done' : ''}${fresh ? ' new' : ''}">${tick(s).replace('>', off + '>')}<input id="m-${id}" data-title="${id}" maxlength="140" value="${t}" title="${t}" aria-label="Title"${fresh ? ' placeholder="Write a title" autocomplete="off"' : ''}>
  <select id="k-${id}" data-cat="${id}" aria-label="Category: ${t}"${off}>${opts(o, S.cats.has(s.cat) ? s.cat : '')}</select>
  <input type="date" id="y-${id}" data-date="${id}" value="${esc(s.date)}" aria-label="Day: ${t}"${off}>
  <button data-a="edit" data-id="${id}" aria-label="Edit ${t}"${off}>Edit</button><button data-a="drop" data-id="${id}" aria-label="Delete ${t}">Delete</button></li>`;
}
const tally = l => `${l.length}<s> ${l.length === 1 ? 'to-do' : 'to-dos'}${l.some(s => s.done) ? `, ${l.filter(s => s.done).length} done` : ''}</s>`;
function todoList() {
  const q = find.trim().toLowerCase(), hit = s => !q || [s.title, s.detail, s.kind].some(x => x.toLowerCase().includes(q)), L = LISTS.cats, off = all('cats').filter(c => c.off), full = cats().length >= L.most;
  const secs = groups().map((g, i) => { const list = g.list.filter(hit).sort((a, b) => a.done - b.done || byTime(a, b)), on = !!q || unfolded.has(g.id), id = esc(g.id), n = esc(g.name), mine = S.cats.has(g.id), to = mine ? g.id : '';
    if (!q && draft?.cat === to) list.push(draft);
    if (q && !list.length) return '';
    return `<section class="mc${q ? ' hit' : on ? ' open' : ''}" style="--r:${list.length}"><div class="mt"><button class="fold" data-a="fold" data-id="${id}" aria-expanded="${on}" aria-label="To-dos in ${n}"${q ? ' disabled' : ''}>›</button>
    ${mine ? `<input id="n-${id}" data-name="${id}" data-n="cats" maxlength="30" value="${n}" aria-label="Name of the category">` : `<b>${n}</b>`}<span class="meta">${q ? `${list.length} found` : tally(g.list)}</span>
    ${mine && !q ? `<button data-a="up" data-id="${id}" data-n="cats" aria-label="Move ${n} up"${i ? '' : ' disabled'}>↑</button><button data-a="off" data-id="${id}" data-n="cats" aria-label="Remove ${n}">Remove</button>` : ''}</div>
    ${on ? `<ul data-scroll="${id}">${list.map(entry).join('')}</ul>${q ? '' : `<button class="plus" data-a="add" data-id="${esc(to)}" aria-label="Add a to-do to ${n}"><i>+</i> Add</button>`}` : ''}</section>`; }).join('');
  if (q) return secs || `<p class="empty">Nothing found for “${esc(find.trim())}”.</p>`;
  const on = unfolded.has('~');
  return `${secs}${off.length ? `<section class="mc${on ? ' open' : ''}" style="--r:${off.length + 1}"><div class="mt"><button class="fold" data-a="fold" data-id="~" aria-expanded="${on}" aria-label="Removed categories">›</button><b>Removed categories</b><span class="meta">${off.length}</span></div>
  ${on ? `<ul class="rm" data-scroll="~"><li class="meta">${L.kept}</li>${off.map(c => { const id = esc(c.id), n = esc(c.name); return `<li><span>${n} <span class="meta">${many(all('todos').filter(s => s.cat === c.id).length, 'to-do')}</span></span><button data-a="on" data-id="${id}" data-n="cats" aria-label="Put ${n} back"${full ? ' disabled' : ''}>Put back</button><button data-a="erase" data-id="${id}" aria-label="Delete ${n} and its to-dos">Delete with its to-dos</button></li>`; }).join('')}</ul>` : ''}</section>` : ''}`;
}
/* a new to-do is a row without a title. It is only saved once it has one; until then the title keeps the focus,
   and the ways out are Delete, Escape or another page, which all throw it away. */
const untitled = () => !!draft && !draft.title.trim();
const free = x => !!x?.closest?.(`nav a:not([aria-current]), #out, .en.new [data-a=drop], .en.new [data-title]`);
function hold(why) { const x = $('.en.new [data-title]'); if (!x) return; x.focus(); if (why) say('Write a title first, or click Delete.'); }
function keepDraft() {
  const {id, ...v} = draft, x = $('.en.new'); draft = null; v.title = v.title.trim(); S.todos.set(id, v); write('PUT', `todos/${id}`, v);
  /* no redraw: a click that is on its way to another button has to arrive */
  if (x) { x.classList.remove('new'); x.closest('.mc').querySelector('.mt .meta').innerHTML = tally(todos().filter(s => (S.cats.has(s.cat) ? s.cat : '') === v.cat)); }
}
const viewTodo = () => `<div class="bar wk"><h2>To-dos</h2><input id="find" type="search" placeholder="Search to-dos" aria-label="Search to-dos" value="${esc(find)}"><button data-a="newcat"${cats().length >= LISTS.cats.most ? ` disabled title="${LISTS.cats.full}"` : ''}>Add category</button><button class="p" data-a="new">Add to-do</button></div><div id="mg" data-scroll="mg">${todoList()}</div>`;

const view = () => { const h = location.hash.slice(1); return ['month', 'todo'].includes(h) ? h : 'week'; };
function render() {
  const at = view(); document.querySelectorAll('nav a').forEach(a => a.hash === '#' + at ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('nav').hidden = $('#out').hidden = status !== 'ok';
  if (status !== 'ok') {
    delete document.body.dataset.view; document.querySelectorAll('dialog[open]').forEach(x => x.close());
    $('#view').innerHTML = {
      load:'<p class="empty">Opening your tracker</p>', slow:'<p class="empty">Your tracker did not load. Check your connection, then reload.</p>',
      login:'<form id="login"><h2>Sign in</h2><label>Password<input id="pw" type="password" autocomplete="current-password" required></label><p id="lerr" role="alert"></p><button class="p">Sign in</button></form>'}[status];
    $('#pw')?.focus(); return;
  }
  week ||= weekOf(today()); month ||= today().slice(0, 7);
  const n = habits().length, f = document.activeElement, key = f && f.closest('#view, #un') ? (f.id ? '#' + CSS.escape(f.id) : f.dataset.a ? `[data-a="${f.dataset.a}"]` + ['id', 'd', 'n'].filter(k => f.dataset[k]).map(k => `[data-${k}="${CSS.escape(f.dataset[k])}"]`).join('') : '') : '';
  document.body.style.setProperty('--n', n || 1); document.body.classList.toggle('c4', n > 3); document.body.classList.toggle('c5', n > 4);
  document.body.dataset.view = at;
  /* the lists scroll in themselves: keep their places */
  const kept = [...document.querySelectorAll('[data-scroll]')].filter(x => x.scrollTop).map(x => [x.dataset.scroll, x.scrollTop]);
  $('#view').innerHTML = {week:viewWeek, month:viewMonth, todo:viewTodo}[at]();
  if ($('#un').open) { const had = $('#un .it'); fillUn(); if (had && !$('#un .it')) $('#un').close(); }
  for (const [k, y] of kept) { const x = $(`[data-scroll="${CSS.escape(k)}"]`); if (x) x.scrollTop = y; }
  if (jump) { const x = document.getElementById('i-' + jump); jump = ''; if (x) { const r = x.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight - 80) x.scrollIntoView({block:'center'}); x.querySelector('.ttl').focus({preventScroll:true}); return; } }
  if (key) document.querySelector(key)?.focus({preventScroll:true});
}

/* the to-do form */
const val = id => $('#' + id).value.trim();
const show = () => { if (!$('#ed').open) $('#ed').showModal(); };
const shut = () => { open = null; $('#ed').close(); };
$('#ed').addEventListener('close', () => { open = null; });
const blank = {title:'', detail:'', mins:0, kind:'', cat:'', date:'', time:'', done:false, doneOn:'', result:'', hard:''};
function editor(id, v) {
  open = {id};
  $('#ed').innerHTML = `<h2 id="edh">${id ? 'Edit' : 'Add'} to-do</h2><form id="f">
    <label class="w">What<input id="e-title" maxlength="140" value="${esc(v.title)}"></label>
    <label>Category<select id="e-cat">${opts(Object.fromEntries([['', 'No category'], ...cats().map(c => [c.id, c.name])]), S.cats.has(v.cat) ? v.cat : '')}</select></label>
    <label>Kind<input id="e-kind" maxlength="30" list="kinds" autocomplete="off" value="${esc(v.kind)}"></label><datalist id="kinds">${[...new Set([...KINDS, ...all('todos').map(s => s.kind)])].filter(Boolean).map(k => `<option>${esc(k)}</option>`).join('')}</datalist>
    <label class="w">Details and links<textarea id="e-detail" maxlength="1500">${esc(v.detail)}</textarea></label>
    <label>Day<input id="e-date" type="date" value="${esc(v.date)}"></label>
    <label>Start time<input id="e-time" type="time" value="${esc(v.time)}"></label>
    <label>Length in minutes<input id="e-mins" type="number" min="0" max="600" step="5" value="${+v.mins || ''}"></label>
    <p class="w meta">Only the name is needed. Without a day it goes to Unassigned to-dos.</p>
    <p class="w" id="err" role="alert"></p><div class="w row"><button class="p" type="submit">Save</button><button type="button" data-a="close">Cancel</button>${id ? '<button type="button" data-a="del">Delete</button>' : ''}</div></form>`;
  show(); $('#e-title').focus();
}
const LISTS = {
  habits:{most:8, full:'8 columns is the most that fits.', gone:'Removed. Add a column with the same name to get it back.', used:id => [...S.marks].some(([k, m]) => k.slice(11) === id && m.v)},
  cats:{most:30, full:'30 categories is the most.', gone:'Removed. Its to-dos are hidden.', kept:'Their to-dos are hidden until you put the category back.', used:id => all('todos').some(s => s.cat === id)}};
const lastPos = c => Math.max(-1, ...all(c).map(x => x.pos));
$('#ed').addEventListener('submit', e => {
  e.preventDefault(); if (!open) return;
  const {id} = open, title = val('e-title'), date = val('e-date');
  if (!title) { $('#err').textContent = 'Say what it is first.'; $('#e-title').focus(); return; }
  const v = {title, cat:val('e-cat'), kind:val('e-kind'), detail:val('e-detail'), mins:Math.min(600, Math.max(0, Math.round(+val('e-mins')) || 0)), date, time:date ? val('e-time') : ''};
  shut(); if (date) week = weekOf(date); if (view() === 'todo') unfolded.add(S.cats.has(v.cat) ? v.cat : '-');
  if (id) patch('todos', id, v); else create('todos', uid(), {...blank, ...v}); say(date || id ? 'Saved.' : 'Saved under Unassigned to-dos.');
});

document.addEventListener('submit', async e => {
  if (e.target.id !== 'login') return;
  e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
  try { await api('POST', 'login', {password:$('#pw').value}); status = 'load'; await load(); }
  catch (x) { b.disabled = false; $('#lerr').textContent = x instanceof TypeError ? 'Check your connection.' : x.message; $('#pw').select(); }
});

/* what is left of this week goes to the next one, on the same weekday */
function skip() {
  const old = dated().filter(s => weekOf(s.date) === week && !s.done), by = n => { for (const s of old) patch('todos', s.id, {date:add(s.date, n)}, false); render(); };
  by(7); say(old.length === 1 ? 'Moved to next week.' : `Moved ${old.length} to-dos to next week.`, 'Undo', () => by(0));
}

/* the small dialogs open right at what was clicked */
function pop(box, by, html) {
  box.innerHTML = html; if (!box.open) box.showModal();
  const at = by.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, below = at.bottom + 8;
  box.style.left = Math.max(8, Math.min(innerWidth - w - 8, at.left + at.width / 2 - w / 2)) + 'px'; box.style.top = (below + h + 8 <= innerHeight ? below : Math.max(8, at.top - h - 8)) + 'px';
}

/* one column: its name, which it cannot do without. Without an id it is a new one. */
let mouse = false;
function column(id, e) {
  mouse = !!e?.detail; const more = id && habits().length < LISTS.habits.most;
  pop($('#column'), id ? $(`.nm[data-id="${CSS.escape(id)}"]`) : [$('.nc'), ...document.querySelectorAll('.nm')].filter(x => x.offsetWidth).at(matchMedia('(hover:none)').matches ? -1 : 0), `<form data-id="${esc(id)}" novalidate><h2 id="ch">${id ? 'Edit' : 'Add'} column</h2>
    <label>Name<input id="c-name" maxlength="30" autocomplete="off" required aria-describedby="cerr" value="${esc(S.habits.get(id)?.name || '')}"></label><p id="cerr" role="alert"></p>
    <div class="row"><button class="p" type="submit">${id ? 'Save' : 'Add'}</button><button type="button" data-a="uncol">Cancel</button>${id ? `<button type="button" data-a="off" data-id="${esc(id)}" data-n="habits">Remove</button>` : ''}</div>${more ? '<button type="button" class="touch" data-a="newcol">Add another column</button>' : ''}</form>`);
  $('#c-name').focus(); $('#c-name').select();
}
$('#column').addEventListener('submit', e => {
  e.preventDefault(); const {id} = e.target.dataset, name = val('c-name'), pos = lastPos('habits') + 1;
  if (!name) { $('#cerr').textContent = 'Write a name first.'; $('#c-name').focus(); return; }
  $('#column').close(); if (id) { if (S.habits.has(id) && S.habits.get(id).name !== name) patch('habits', id, {name}); return; }
  /* one that was removed before comes back, with its blocks */
  const back = all('habits').find(h => h.off && h.name.toLowerCase() === name.toLowerCase());
  if (back) { patch('habits', back.id, {off:false, pos}); say(`${back.name} is back, with its blocks.`); } else create('habits', uid(), {name, pos, off:false});
});
/* after a click nothing keeps the focus, or the + would stay in sight. With the keyboard it goes back to where you were. */
$('#column').addEventListener('close', () => { if (mouse) document.activeElement.blur(); });

/* the unassigned to-dos, by category like in To-do, in a dialog almost as large as the window */
function fillUn() {
  $('#ul').innerHTML = groups().map(g => [g.name, g.list.filter(s => !s.date).sort((a, b) => a.done - b.done || byTime(a, b))]).filter(([, l]) => l.length)
    .map(([name, l]) => `<section><h3>${esc(name)} <span class="meta">${l.length}</span></h3>${l.map(item).join('')}</section>`).join('') || '<p class="hint">Every to-do has a day. Drag one onto the Unassigned button to take it off its day.</p>';
}
function openUn() { fillUn(); if (!$('#un').open) $('#un').showModal(); settleToast(); }
/* it makes room for the days while you drag one, and comes back as long as there are more, wherever you let go */
let gone = null;
function stepAside() { gone = {y:$('#ul').scrollTop, timer:setTimeout(() => $('#un').close())}; }   // not at once: browsers stop the drag when its to-do disappears right at the start
function comeBack() {
  if (!gone) return; const {y, timer} = gone; gone = null; clearTimeout(timer);
  if (todos().some(s => !s.date && !s.done)) { openUn(); $('#ul').scrollTop = y; } else { $('#un').close(); $('#ul').innerHTML = ''; }
}
$('#un').addEventListener('close', () => { settleToast(); if (!gone && !$('#un').open) $('#ul').innerHTML = ''; });

/* actions */
const act = {
  out: async () => { try { await api('POST', 'logout'); } catch { return say('Could not sign out. Check your connection.'); } for (const c of Object.keys(S)) S[c].clear(); draft = null; status = 'login'; render(); },
  go: d => { week = d.d; sel = ''; render(); },
  see: d => { const s = S.todos.get(d.id); week = weekOf(s?.date || d.d || week); if (s) jump = d.id; if (view() === 'week') { sel = jump; render(); } else location.hash = 'week'; },
  month: d => { month = d.d; render(); },
  new: d => editor('', {...blank, cat:d.id || ''}), close: shut,
  edit: d => { const s = S.todos.get(d.id); unhold(); if (s) editor(d.id, s); },
  del: () => { const undo = remove('todos', open.id); shut(); say('Deleted.', 'Undo', undo); },
  newcat: () => { const id = uid(); find = ''; create('cats', id, {name:'New category', pos:lastPos('cats') + 1, off:false}); const x = $('#n-' + id); x.scrollIntoView({block:'nearest'}); x.focus(); x.select(); },
  add: d => { draft = {...blank, id:uid(), cat:d.id}; render(); hold(); },
  drop: d => { if (draft?.id === d.id) { const {cat} = draft; draft = null; render(); $(`.plus[data-id="${CSS.escape(cat)}"]`)?.focus(); } else say('Deleted.', 'Undo', remove('todos', d.id)); },
  fold: d => { if (!unfolded.delete(d.id)) unfolded.add(d.id); render(); },
  /* a removed category and everything in it, for good */
  erase: d => { const undo = [...all('todos').filter(s => s.cat === d.id).map(s => remove('todos', s.id)), remove('cats', d.id)]; say(`Deleted, with ${many(undo.length - 1, 'to-do')}.`, 'Undo', () => undo.forEach(u => u())); },
  tick: d => { const s = S.todos.get(d.id), t = today(); if (!s) return;
    if (s.done || s.date) return patch('todos', d.id, {done:!s.done, doneOn:s.done ? '' : t});
    /* an unassigned one counts for the day it got done on */
    patch('todos', d.id, {done:true, doneOn:t, date:t}); say(`Done, on ${long(t)}.`, 'Undo', () => patch('todos', d.id, {done:false, doneOn:'', date:''})); },
  result: d => { const s = S.todos.get(d.id), id = d.id + '-r', again = S.todos.get(id), result = s.result === d.n ? '' : d.n; patch('todos', d.id, {result});
    if (result === 'repeat' && !again) { const date = add(weekOf(today()), 7 + dt(s.date || today()).getDay()); create('todos', id, {...blank, title:'Again: ' + s.title.replace(/^Again: /, ''), detail:`${s.detail}\n\nDo it again from memory.`.trim(), cat:s.cat, kind:s.kind, mins:s.mins, date}); say(`Added on ${long(date)}, to do again.`); }
    else if (s.result === 'repeat' && again && !again.done) remove('todos', id); },
  sel: d => { sel = sel === d.id ? '' : d.id; render(); },
  plan: d => { const {date, time} = S.todos.get(d.id); sel = '';
    patch('todos', d.id, {date:d.d}); say(`Planned for ${long(d.d)}${time ? ', ' + time : ''}.`, 'Undo', () => patch('todos', d.id, {date, time})); },
  unplan: d => { const {date, time} = S.todos.get(d.id); if (!date) return; sel = '';
    patch('todos', d.id, {date:'', time:''}); say('Moved to Unassigned to-dos.', 'Undo', () => patch('todos', d.id, {date, time})); },
  un: () => openUn(), unclose: () => $('#un').close(),
  skip,

  ask: d => { const box = $('#feel'), now = felt(d.id, d.n);
    pop(box, $(`[data-a="ask"][data-id="${d.id}"][data-n="${CSS.escape(d.n)}"]`), `<div><h2 id="fh">How did ${esc(S.habits.get(d.n).name)} feel?</h2><p class="meta">${esc(long(d.id))}</p>${[3, 2, 1, 0].map(v => `<button data-a="answer" data-id="${d.id}" data-n="${esc(d.n)}" data-to="${v}" aria-pressed="${v === now}"><i data-v="${v}"></i>${FELT[v][0].toUpperCase() + FELT[v].slice(1)}</button>`).join('')}</div>`);
    box.querySelector(now ? '[aria-pressed=true]' : 'button').focus(); },
  answer: d => { $('#feel').close(); if (felt(d.id, d.n) !== +d.to) create('marks', `${d.id}_${d.n}`, {v:+d.to}); },

  name: (d, e) => column(d.id, e), newcol: (d, e) => column('', e), uncol: () => $('#column').close(),
  up: d => { const c = d.n, l = live(c), i = l.findIndex(x => x.id === d.id); if (i < 1) return; [l[i - 1], l[i]] = [l[i], l[i - 1]];
    l.forEach((x, pos) => { if (x.pos !== pos) patch(c, x.id, {pos}); }); },
  off: d => { const c = d.n, used = LISTS[c].used(d.id); let undo = () => patch(c, d.id, {off:false}); if (c === 'habits') $('#column').close(); if (used) patch(c, d.id, {off:true}); else undo = remove(c, d.id);
    say(used ? LISTS[c].gone : 'Removed.', 'Undo', undo); },
  on: d => patch(d.n, d.id, {off:false, pos:lastPos(d.n) + 1})
};
/* while a new to-do has no title: nothing else can be clicked or reached */
for (const type of ['mousedown', 'click']) document.addEventListener(type, e => { if (!untitled() || free(e.target)) return; e.preventDefault(); e.stopPropagation(); hold(type === 'click'); }, true);
for (const type of ['focusin', 'focusout']) document.addEventListener(type, () => setTimeout(() => { if (untitled() && document.hasFocus() && !free(document.activeElement)) hold(true); }));
document.addEventListener('keydown', e => { if (!draft || !e.target.closest?.('.en.new')) return; const {id, cat} = draft;
  if (e.key === 'Escape') { e.preventDefault(); act.drop({id}); }
  if (e.key === 'Enter' && e.target.dataset.title) { e.preventDefault(); if (untitled()) return hold(true); keepDraft(); render(); $(`.plus[data-id="${CSS.escape(cat)}"]`)?.focus(); } });
/* a click beside a dialog closes it, but not when you only let go there after selecting text */
let beside = null; document.addEventListener('pointerdown', e => { beside = e.target; });
for (const x of document.querySelectorAll('.pop, #un')) x.addEventListener('click', e => { if (e.target === x && beside === x) x.close(); });
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && act[b.dataset.a]) act[b.dataset.a](b.dataset, e); });
document.addEventListener('change', e => { const id = e.target.dataset.hard; if (S.todos.has(id)) patch('todos', id, {hard:e.target.value.trim()}, false); });
document.addEventListener('change', e => { const id = e.target.dataset.name, c = e.target.dataset.n, x = c && S[c].get(id), name = e.target.value.trim(); if (!x) return; if (name) patch(c, id, {name}, false); else e.target.value = x.name; });
/* todo: these save without a redraw, so nothing moves away while you type or click on */
document.addEventListener('change', e => { const x = e.target.dataset, v = e.target.value.trim();
  if (x.title && draft?.id === x.title) { if (v) keepDraft(); }
  else if (x.title && S.todos.has(x.title)) { if (v) patch('todos', x.title, {title:v}, false); else e.target.value = S.todos.get(x.title).title; }
  if (x.date && (!v || (okDate(v) && v > '2000'))) patch('todos', x.date, v ? {date:v} : {date:'', time:''}, false);
  if (x.cat) { const old = S.todos.get(x.cat).cat; patch('todos', x.cat, {cat:v}); say(`Moved to ${v ? S.cats.get(v).name : 'no category'}.`, 'Undo', () => patch('todos', x.cat, {cat:old})); } });
document.addEventListener('input', e => { if (!draft || e.target.dataset.title !== draft.id) return; draft.title = e.target.value;
  e.target.closest('.en').querySelectorAll('.tick, select, [type=date], [data-a=edit]').forEach(x => { x.disabled = untitled(); }); });
document.addEventListener('input', e => { if (e.target.id === 'find') { find = e.target.value; $('#mg').innerHTML = todoList(); } });
/* touch has no hover: holding a to-do shows its pencil, until you touch something else */
let press = 0, from = null, swallow = false;
function unhold() { held = ''; document.querySelectorAll('.it.held').forEach(x => x.classList.remove('held')); }
document.addEventListener('pointerdown', e => { clearTimeout(press); swallow = false; if (e.pointerType === 'mouse') return;
  const x = e.target.closest('.it'); if (held && !x?.matches('.held')) unhold();
  if (!x || e.target.closest('.more, .pen')) return;
  from = e; press = setTimeout(() => { unhold(); held = x.dataset.drag; x.classList.add('held'); swallow = true; }, 450); });
document.addEventListener('pointermove', e => { if (press && from && Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) > 10) clearTimeout(press); });
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => clearTimeout(press));
/* letting go is not a tap, and no menu of the phone in between */
document.addEventListener('click', e => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
document.addEventListener('contextmenu', e => { if (held && e.target.closest('.it.held') && !e.target.closest('.more')) e.preventDefault(); });
/* moving a column: with the arrow keys, or by dragging its name */
const order = ids => { ids.forEach((id, pos) => { if (S.habits.get(id).pos !== pos) patch('habits', id, {pos}, false); }); render(); };
document.addEventListener('keydown', e => {
  const by = {ArrowLeft:-1, ArrowRight:1}[e.key], ids = habits().map(h => h.id), id = e.target.closest?.('.nm')?.dataset.id, i = ids.indexOf(id); if (i < 0) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act.name({id}); }
  if (!by) return; e.preventDefault(); if (ids[i + by]) { [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; order(ids); } });
/* a dragged column goes where the line shows, at any height of the table */
let col = '';
const slot = e => col && e.target.closest?.('.agenda') ? [...document.querySelectorAll('.nm')].filter(x => { const r = x.getBoundingClientRect(); return r.left + r.width / 2 < e.clientX; }).length : -1;
const line = i => document.querySelectorAll('.nm').forEach((x, k, l) => { x.classList.toggle('before', k === i); x.classList.toggle('after', i === l.length && k === i - 1); });
document.addEventListener('dragstart', e => { col = e.target.closest?.('.nm')?.dataset.id || ''; if (col) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', S.habits.get(col).name); } });
document.addEventListener('dragover', e => { if (!col) return; const i = slot(e); line(i); if (i >= 0) e.preventDefault(); });
document.addEventListener('drop', e => { const i = slot(e), id = col; if (i < 0) return; e.preventDefault(); col = ''; const ids = habits().map(h => h.id), from = ids.indexOf(id); ids.splice(from, 1); ids.splice(i > from ? i - 1 : i, 0, id); order(ids); });
document.addEventListener('dragend', () => { col = ''; line(-1); });

/* dragging is a shortcut for the day in the form, so everything also works by keyboard and touch */
let drag = '';
const over = e => drag ? e.target.closest?.('[data-drop]') : null, clear = () => document.querySelectorAll('.over').forEach(x => x.classList.remove('over'));
const dropped = () => { drag = ''; clear(); document.body.classList.remove('dragging'); };
document.addEventListener('dragstart', e => { dropped(); const x = e.target.closest?.('[data-drag]'); if (!x) return; drag = x.dataset.drag; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag); document.body.classList.add('dragging'); if (x.closest('#un')) stepAside(); });
document.addEventListener('dragover', e => { const x = over(e); clear(); if (x) { e.preventDefault(); x.classList.add('over'); } });
/* clean up here too: after the redraw the dragged line is gone from the page, and its dragend never arrives */
document.addEventListener('drop', e => { const x = over(e), id = drag, s = S.todos.get(id); if (!x) return; e.preventDefault(); dropped(); if (!s) return; const d = x.dataset.drop; if (!d) act.unplan({id}); else if (s.date !== d) act.plan({id, d}); comeBack(); });
document.addEventListener('dragend', () => { dropped(); comeBack(); });
addEventListener('hashchange', () => { if (draft) { if (!untitled()) keepDraft(); draft = null; } document.querySelectorAll('.pop[open], #un[open]').forEach(x => x.close()); sel = jump; scrollTo(0, 0); render(); });
let shown = today(); setInterval(() => { if (today() === shown) return; if (week === weekOf(shown)) week = weekOf(today()); shown = today(); render(); }, 60000);

/* start, and catch up with changes made on another device */
document.addEventListener('visibilitychange', () => { if (!document.hidden && status !== 'login' && !busy && !$('dialog[open]:not(#un)') && !document.activeElement?.closest(':is(#view, #un) :is(input, textarea)')) load(); });
render(); load();
