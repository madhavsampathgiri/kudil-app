'use strict';
const $ = (s, r = document) => r.querySelector(s);
const main = $('#main');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let me = null;
let after = ''; // page to return to after logging in
let draft = { ratings: Array(15).fill(0), name: '', date: '', commitment: '' };

const today = () => new Date().toLocaleDateString('en-CA');
const fmt = (d) => d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : '';
const when = (t) => new Date(`${t.replace(' ', 'T')}Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

async function api(method, url, body) {
  const file = body instanceof Blob;
  const r = await fetch(`/api${url}`, { method, headers: body && !file ? { 'Content-Type': 'application/json' } : {}, body: file ? body : body && JSON.stringify(body) })
    .catch(() => { throw new Error('Kudil is not responding. Check that it is still running.'); });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && me) { me = null; chrome(); }
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }
  return data;
}
let timer;
function toast(m) { $('#toast').textContent = m; clearTimeout(timer); timer = setTimeout(() => { $('#toast').textContent = ''; }, 4500); }

// ---- small building blocks ----
const field = (label, name, o = {}) => `<label>${esc(label)}${o.area
  ? `<textarea name="${name}" class="${o.long ? 'long' : ''}" placeholder="${esc(o.ph)}" ${o.req ? 'required' : ''}>${esc(o.value)}</textarea>`
  : o.options ? `<select name="${name}">${o.options.map((x) => { const [v, t] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${v === o.value ? 'selected' : ''}>${esc(t)}</option>`; }).join('')}</select>`
  : `<input name="${name}" type="${o.type || 'text'}" value="${esc(o.value)}" placeholder="${esc(o.ph)}" ${o.req ? 'required' : ''} ${o.min ? `min="${o.min}"` : ''} ${o.auto ? `autocomplete="${o.auto}"` : ''}>`}</label>`;
const err = '<p class="err" role="alert"></p>';
function onSubmit(sel, fn) {
  const f = $(sel);
  f?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('button:not([type=button])', f), out = $('.err', f);
    out.textContent = ''; b.disabled = true;
    try { await fn(Object.fromEntries(new FormData(f)), f); } catch (x) { out.textContent = x.message; } finally { b.disabled = false; }
  });
}
function onClick(sel, fn) {
  main.querySelectorAll(sel).forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await fn(b.dataset.id, b); } catch (x) { toast(x.message); } finally { b.disabled = false; }
  }));
}
const del = (sel, question, url, done) => onClick(sel, async (id) => { if (confirm(question)) { await api('DELETE', `${url}/${id}`); toast(done); await render(); } });
function needLogin(title, why) {
  after = location.hash;
  main.innerHTML = `<h1>${title}</h1><div class="card gold"><h2>Please log in</h2><p>${why}</p><div class="row"><a class="btn" href="#/login">Log in</a><a class="btn alt" href="#/signup">Create an account</a></div></div>`;
}

// ---- header ----
const TABS = [['home', 'Home'], ['sessions', 'Sessions'], ['teachings', 'Teachings'], ['community', 'Community'], ['guidance', 'Guidance'], ['checkin', 'Check-in']];
function chrome() {
  const page = location.hash.split('/')[1] || 'home';
  const tabs = me?.role === 'ayya' ? [...TABS, ['admin', 'Ayya’s admin']] : TABS;
  $('#nav').innerHTML = tabs.map(([k, t]) => `<a href="#/${k}" ${k === page ? 'aria-current="page"' : ''}>${t}</a>`).join('');
  $('#who').innerHTML = me ? `<a class="btn alt sm" href="#/account">${esc(me.name)}</a><button class="btn alt sm" id="out">Log out</button>` : '<a class="btn sm" href="#/login">Log in</a><a class="btn alt sm" href="#/signup">Sign up</a>';
  $('#out')?.addEventListener('click', async () => {
    try { await api('POST', '/logout', {}); } catch (x) { return toast(x.message); }
    me = null; draft = { ratings: Array(15).fill(0), name: '', date: '', commitment: '' };
    if (location.hash === '#/home') render(); else location.hash = '#/home';
  });
}

// ---- Home and self-assessment ----
const QA = ['How aware are you of your thoughts, emotions and automatic reactions in everyday situations?', 'How disciplined and consistent are you in practising teachings, even when uncomfortable or lacking motivation?', "How effectively do you exercise patience when things don't happen according to your expectations?", 'How willing are you to accept criticism and correction without becoming defensive or justifying yourself?', 'How consistently do you practise gratitude and contentment instead of complaining or comparing?', 'How truthful are you in your thoughts, words and actions, even when inconvenient?', 'How much compassion and consideration do you demonstrate towards people, especially those who disagree with you?', 'How effectively can you identify your psychological patterns, ego-driven responses and recurring mistakes?', 'How willing are you to surrender your ego, expectations and need to control situations?', 'How responsibly do you fulfil your personal, family, professional and spiritual commitments?'];
const QB = ['How consistently do you translate spiritual teachings into actual behavioural changes?', 'Are you willing to practise teachings that challenge your beliefs, habits, comfort zones and personal preferences?', 'How much genuine time and priority do you allocate to spiritual growth compared with material pursuits and entertainment?', 'How regularly do you observe yourself and catch your mind before habitual patterns control your responses?', 'How sincerely are you reducing ego, selfishness, attachments and identification with your personality, rather than merely seeking spiritual experiences or recognition?'];
const QS = [...QA, ...QB];
const lowest = (r) => r.map((n, i) => [n, i]).filter(([n]) => n).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 3);
const lowList = (r) => `<ol>${lowest(r).map(([n, i]) => `<li><b>Question ${i + 1} — ${n} / 10:</b> ${esc(QS[i])}</li>`).join('')}</ol>`;
const question = (q, i) => `<fieldset class="q"><legend><b>${i + 1}.</b> ${esc(q)} <b class="print-only" id="p${i}"></b></legend><div class="nums">${Array.from({ length: 10 }, (_, n) => `<label class="num"><input type="radio" name="q${i}" value="${n + 1}" ${draft.ratings[i] === n + 1 ? 'checked' : ''}><span>${n + 1}</span></label>`).join('')}</div></fieldset>`;

async function home() {
  const [teachings, past] = await Promise.all([api('GET', '/teachings'), me ? api('GET', '/assessments') : []]);
  if (me && !draft.name) draft.name = me.name;
  if (!draft.date) draft.date = today();
  const t = teachings[0];
  return [`<section class="hero"><img src="/images/logo-full.png" alt="Kudil: a thatched hut among trees and mountains" width="284" height="356"><p class="soft">${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p><h1>A home for a fearless, peaceful life</h1><p class="lead">Daily teachings, live sessions, honest community, and one-to-one guidance — one small step at a time.</p></section>
  <form class="card gold assess" id="assess"><span class="pill no-print">For followers &amp; prospective followers</span><h2>Spiritual Journey – Self-Assessment</h2><p class="soft">Personal &amp; Psychological Development | Commitment to the Spiritual Path</p>
  <div class="grid">${field('Name', 'name', { value: draft.name, ph: 'Your name' })}${field('Date', 'date', { type: 'date', value: draft.date })}</div>
  <p><b>Instructions:</b> Rate yourself honestly from 1 to 10 based on your actual daily behaviour and practice, not your knowledge or intentions.</p>
  <p>${['1–2 = Very poor', '3–4 = Needs improvement', '5–6 = Inconsistent', '7–8 = Good', '9–10 = Consistent'].map((x) => `<span class="pill">${x}</span>`).join('')}</p>
  <h3>Section A – Personal &amp; Psychological Development</h3>${QA.map(question).join('')}
  <h3>Section B – Commitment to the Spiritual Journey</h3>${QB.map((q, i) => question(q, i + 10)).join('')}
  <div class="score" aria-live="polite"><b>My total score</b><br><strong id="total"></strong> / 150<div class="small soft" id="count"></div></div>
  <h3>My three lowest-scoring areas that need immediate attention:</h3><div id="low"></div>
  ${field('My commitment for the next 30 days:', 'commitment', { area: 1, value: draft.commitment, ph: 'Write your commitment for the next 30 days…' })}
  ${err}<div class="row no-print"><button class="btn">${me ? 'Save privately' : 'Log in to save'}</button><button type="button" class="btn alt" id="pdf">Print or save as PDF</button></div>
  <p class="small soft no-print">Nothing is saved until you press Save. Saved assessments show only in your own account; Ayya’s admin does not show them. To share one with Ayya, save the PDF and send it yourself.</p>
  <div class="quote"><p>Your highest score reveals where you are comfortable. Your lowest score reveals where you need to work.</p><p>Spiritual growth is not about collecting teachings. It is about transforming the person who receives them.</p></div></form>
  ${me ? `<section class="card" id="past"><h2>My saved assessments</h2>${past.length ? past.map((a) => `<details class="q"><summary><b>${a.total} / 150</b> · ${fmt(a.date)}</summary>${lowList(a.ratings)}<p class="small">All ratings: ${a.ratings.map((n, i) => `Q${i + 1}: ${n}`).join(' · ')}</p>${a.commitment ? `<p class="pre"><b>Commitment:</b> ${esc(a.commitment)}</p>` : ''}<button class="btn alt sm danger" data-id="${a.id}">Delete</button></details>`).join('') : '<p class="soft">None yet. Your saved results will appear here so you can see how you change over time.</p>'}</section>` : ''}
  ${t ? teachingCard(t) : ''}`, () => {
    const f = $('#assess');
    const update = () => {
      const d = new FormData(f);
      draft = { ratings: QS.map((_, i) => Number(d.get(`q${i}`)) || 0), name: d.get('name'), date: d.get('date'), commitment: d.get('commitment') };
      const n = draft.ratings.filter(Boolean).length;
      $('#total').textContent = draft.ratings.reduce((a, b) => a + b, 0);
      $('#count').textContent = `${n} of 15 questions answered${n < 15 ? ' — tap a number for each question and your total updates automatically.' : '.'}`;
      $('#low').innerHTML = n >= 3 ? lowList(draft.ratings) : '<p class="small soft">Rate at least three questions and your three lowest-scoring areas will appear here automatically.</p>';
      draft.ratings.forEach((r, i) => { $(`#p${i}`).textContent = `— Rating: ${r || '–'} / 10`; });
    };
    f.addEventListener('input', update); update();
    $('#pdf').addEventListener('click', () => print());
    onSubmit('#assess', async () => {
      if (!me) { after = '#/home'; location.hash = '#/login'; return; }
      const r = await api('POST', '/assessments', draft);
      draft = { ratings: Array(15).fill(0), name: '', date: '', commitment: '' };
      toast(`Saved privately. Your total is ${r.total} / 150.`);
      await render(); $('#past').scrollIntoView();
    });
    del('#past button', 'Delete this saved assessment? This cannot be undone.', '/assessments', 'Assessment deleted.');
  }];
}

// ---- Teachings ----
const pic = (t) => t.image ? `<img class="tpic" src="/uploads/${esc(t.image)}" alt="">` : '';
const teachingCard = (t) => `<article class="card gold">${pic(t)}${t.date ? `<span class="pill">Teaching for ${fmt(t.date)}</span>` : ''}<h2>${esc(t.title)}</h2>${t.subtitle ? `<p class="sub">${esc(t.subtitle)}</p>` : ''}<p class="soft pre">${esc(t.summary)}</p><a class="btn" href="#/teachings/${t.id}">${t.has_body ? 'Read the full teaching' : 'Open teaching'} →</a></article>`;
// Plain text with three simple marks: "## heading", "> quote", blank line = new paragraph.
// Teaching text: everything is escaped first, then a few simple marks are turned into formatting.
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\((#\/[\w/-]*|https:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${u}"${u[0] === '#' ? '' : ' target="_blank" rel="noopener noreferrer"'}>${t}</a>`);
const items = (b, mark, tag) => `<${tag}>${b.split('\n').map((l) => `<li>${inline(l.replace(mark, ''))}</li>`).join('')}</${tag}>`;
function block(b) {
  const lines = b.split('\n'), every = (re) => lines.every((l) => re.test(l));
  const picture = /^!\[([^\]]*)\]\((\/(?:images|uploads)\/[\w./-]+)\)$/.exec(b);
  if (b === '---') return '<hr>';
  if (b === '{{barrel}}') return '<div class="barrel"></div>';
  if (picture) return `<img class="tpic" src="${picture[2]}" alt="${esc(picture[1])}">`;
  if (b.startsWith('# ')) return `<h2>${inline(b.slice(2))}</h2>`;
  if (b.startsWith('## ')) return `<h3>${inline(b.slice(3))}</h3>`;
  if (b.startsWith('> ')) return `<blockquote>${lines.map((l) => `<p>${inline(l.replace(/^> ?/, ''))}</p>`).join('')}</blockquote>`;
  if (every(/^- /)) return items(b, /^- /, 'ul');
  if (every(/^\d+\. /) && b.startsWith('1. ')) return items(b, /^\d+\. /, 'ol');
  if (every(/^\|.*\|$/)) return `<table>${lines.map((l, i) => `<tr>${l.slice(1, -1).split('|').map((c) => i ? `<td>${inline(c.trim())}</td>` : `<th scope="col">${inline(c.trim())}</th>`).join('')}</tr>`).join('')}</table>`;
  if (/^\*[^*\s][^*]*\*$/.test(b)) return `<p class="soft small">${inline(b.slice(1, -1))}</p>`;
  return `<p>${inline(b)}</p>`;
}
const prose = (s) => s.replace(/\r/g, '').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean).map(block).join('');

// The animated barrel: plank heights and water level for each of its six stages.
const PLANKS = ['Devotion', 'Wisdom', 'Faith', 'Sincerity', 'Patience', 'Surrender', 'Consistency', 'Awareness'];
const STAGES = [
  ['Spiritual growth begins.', [202, 194, 198, 190, 156, 112, 135, 147], 50],
  ['The weakest trait becomes the limiting factor.', [202, 194, 198, 190, 156, 112, 135, 147], 109, 5],
  ['Traits fluctuate through different phases of life.', [186, 201, 173, 197, 124, 139, 112, 178], 100, 6],
  ['Growth slows because water escapes through weaker traits.', [186, 201, 173, 197, 124, 139, 112, 178], 88, 6],
  ['The Guru replenishes through satsang, guidance, practice and reminders.', [186, 201, 173, 197, 124, 139, 112, 178], 130, 6],
  ['With continued replenishment, spiritual growth progresses.', [198, 203, 194, 200, 160, 174, 155, 185], 172],
];
function barrel(box) {
  box.innerHTML = `<svg viewBox="0 0 400 300" role="img" aria-label="A barrel of eight planks holding water. Water is spiritual growth, each stave is a quality, and the shortest stave sets the level.">
    <g class="guru"><rect x="25" y="8" width="350" height="24" rx="12"/><text x="200" y="24">THE GURU REPLENISHES — SATSANG · GUIDANCE · PRACTICE · REMINDERS</text><path class="pour" d="M194 38h12v14a6 6 0 0 1-12 0z"/></g>
    ${PLANKS.map((_, i) => `<rect class="plank" x="${39 + i * 40.6}" y="270" width="38" rx="5"/>`).join('')}
    <rect class="water" x="41" y="264" width="318"/>
    <rect class="hoop" x="33" y="212" width="334" height="8" rx="3"/><rect class="hoop" x="33" y="260" width="334" height="8" rx="3"/>
    ${PLANKS.map((p, i) => `<text class="name" transform="translate(${62 + i * 40.6} 258) rotate(-90)">${p}</text>`).join('')}
    <g class="leak"><rect x="366" y="180" width="5" height="13" rx="2"/><rect x="372" y="205" width="5" height="13" rx="2"/></g>
    <text class="key" x="200" y="291">Water = spiritual growth · Each stave = a quality · The shortest stave sets the level</text></svg>
    <p class="stage"></p><p class="says"></p>
    <div class="row dots">${STAGES.map((_, i) => `<button type="button" aria-label="Stage ${i + 1}"></button>`).join('')}</div>
    <div class="row"><button type="button" class="btn play"></button><button type="button" class="btn alt again">↻ Replay from start</button></div>`;
  const set = (el, height) => { el.style.height = `${height}px`; el.style.transform = `translateY(${-height}px)`; };
  let n = 0, playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const show = (i) => {
    n = i;
    const [says, heights, water, weak] = STAGES[i];
    box.querySelectorAll('.plank').forEach((el, k) => { set(el, heights[k]); el.classList.toggle('weak', k === weak); });
    set($('.water', box), water);
    box.dataset.stage = i + 1;
    $('.stage', box).textContent = `STAGE ${i + 1} OF 6`;
    $('.says', box).textContent = says;
    box.querySelectorAll('.dots button').forEach((b, k) => b.setAttribute('aria-pressed', k === i));
  };
  const play = (on) => { playing = on; $('.play', box).textContent = on ? 'Pause animation' : 'Play animation'; };
  box.querySelectorAll('.dots button').forEach((b, i) => b.addEventListener('click', () => { play(false); show(i); }));
  $('.play', box).addEventListener('click', () => play(!playing));
  $('.again', box).addEventListener('click', () => { play(true); show(0); });
  show(0); play(playing);
  const tick = setInterval(() => { if (!box.isConnected) clearInterval(tick); else if (playing) show((n + 1) % 6); }, 4000);
}
async function teachings(id) {
  if (id) {
    const t = await api('GET', `/teachings/${encodeURIComponent(id)}`);
    return [`<p><a href="#/teachings">← All teachings</a></p><article class="card gold">${pic(t)}${t.date ? `<span class="pill">${fmt(t.date)} · with Ayya</span>` : ''}<h1>${esc(t.title)}</h1>${t.subtitle ? `<p class="sub">${esc(t.subtitle)}</p>` : ''}<div class="prose">${t.body ? prose(t.body) : `${t.summary ? `<p>${esc(t.summary)}</p>` : ''}<p class="soft">The full teaching has not been added yet.</p>`}</div></article>${me?.role === 'ayya' ? `<a class="btn alt" href="#/admin/teaching/${t.id}">Edit this teaching</a>` : ''}`, () => main.querySelectorAll('.barrel').forEach(barrel)];
  }
  const list = await api('GET', '/teachings');
  return [`<h1>Teachings</h1><p class="soft">Ayya’s teachings, newest first. Read at your own pace.</p>${list.map((t) => `<a class="card teach" href="#/teachings/${t.id}"><h3>${esc(t.title)} →</h3>${t.date ? `<p class="small soft">${fmt(t.date)}</p>` : ''}</a>`).join('') || '<p class="empty">No teachings yet.</p>'}`];
}

// ---- Sessions ----
let filter = 'all';
async function sessions() {
  const [list, reg] = await Promise.all([api('GET', '/sessions'), me ? api('GET', '/registration').then((r) => r.registration) : null]);
  const ayya = me?.role === 'ayya';
  const upcoming = list.filter((s) => s.kind === 'announced' && s.date >= today());
  const shown = list.filter((s) => (s.kind === 'recorded' || s.date >= today() || ayya) && (filter === 'all' || s.kind === filter));
  const card = (s) => `<article class="card"><span class="pill ${s.kind === 'announced' ? 'live">Announced session' : 'rec">Recorded'}</span><span class="pill">${esc(s.category)}${s.minutes ? ` · ${s.minutes} min` : ''}</span><h3>${esc(s.title)}</h3><p>${s.subject ? `<b>Subject:</b> ${esc(s.subject)}` : '<i class="soft">Subject to be announced — Ayya will share it closer to the day.</i>'}</p><p class="soft pre">${esc(s.description)}</p>${s.date ? `<p><b>${fmt(s.date)}</b><br><span class="soft">${esc(s.time)} · with Ayya, resource person</span></p>` : ''}${s.kind === 'recorded' ? s.url ? `<a class="btn alt" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">Listen / watch</a>` : `<details><summary>About this guided session</summary><p class="soft">Settle somewhere comfortable. Let Ayya’s voice lead: breathe in for four counts, hold for two, and release for six. If your mind wanders, that is not failure — noticing and returning is the practice itself. Stay for the full ${s.minutes} minutes if you can, and end by naming one thing you feel grateful for right now.</p></details><p class="small soft">The recording has not been added yet.</p>` : ''}${ayya ? `<p><a href="#/admin/session/${s.id}">Edit this session</a></p>` : ''}</article>`;
  return [`<h1>Sessions with Ayya</h1><p class="soft">Sessions run in batches and are announced to waitlisted registrants — there is no registration for a single session. Recorded teachings are open anytime.</p>
  ${upcoming.length ? `<p><b>Coming up:</b> ${upcoming.map((s) => `${fmt(s.date)}, ${esc(s.time)}`).join('; ')}</p>` : ''}
  ${ayya ? '' : `<section class="card gold"><h2>Register for the journey</h2>${me ? `${reg ? '<p><b>You are on the waitlist.</b> You can update your details below.</p>' : '<p>Registration is general, for the journey — not for a single Thursday session. When you register, you are <b>confirmed straight away onto the waitlist</b>.</p>'}
  <form id="reg"><div class="grid">${field('Full name', 'full_name', { req: 1, value: reg?.full_name ?? me.name, auto: 'name' })}${field('Phone / WhatsApp', 'phone', { req: 1, value: reg?.phone, type: 'tel', auto: 'tel', ph: 'So sessions can be announced to you' })}</div>${field('Email (optional)', 'email', { type: 'email', value: reg?.email })}${field('Anything Ayya should know? (optional)', 'note', { area: 1, value: reg?.note })}${err}<div class="row"><button class="btn">${reg ? 'Update my details' : 'Register for the journey'}</button>${reg ? '<button type="button" class="btn alt danger" id="leave">Leave the waitlist</button>' : ''}</div><p class="small soft">Only Ayya can see these details.</p></form>` : '<p>Log in to join the waitlist. Your contact details are seen only by Ayya.</p><div class="row"><a class="btn" href="#/login">Log in</a><a class="btn alt" href="#/signup">Create an account</a></div>'}</section>`}
  <div class="chips">${[['all', 'All'], ['announced', 'Announced'], ['recorded', 'Recorded']].map(([k, t]) => `<button class="btn alt sm" data-id="${k}" aria-pressed="${filter === k}">${t}</button>`).join('')}</div>${shown.map(card).join('') || '<p class="empty">Nothing here yet.</p>'}`, () => {
    if (!me) after = '#/sessions';
    onClick('.chips button', async (k) => { filter = k; await render(); });
    onSubmit('#reg', async (d) => { await api('POST', '/registration', d); toast(reg ? 'Your details are updated.' : 'You are on the waitlist.'); await render(); });
    onClick('#leave', async () => { if (confirm('Leave the waitlist? Your contact details will be deleted.')) { await api('DELETE', '/registration'); toast('You have left the waitlist.'); await render(); } });
  }];
}

// ---- Community ----
async function community() {
  if (!me) return needLogin('Community', 'What people share here is personal, so only members can read and post.');
  const posts = await api('GET', '/posts');
  return [`<h1>Community</h1><p class="soft">A gentle space to share the walk — a hard day, a small win, a question. Kindness first; advice only when asked.</p>
  <form class="card" id="post"><h3>Share with the community</h3>${field('Topic', 'topic', { options: ['Sharing', 'Question', 'Small win', 'Hard day', ...(me.role === 'ayya' ? ['Guidance', 'Sessions', 'Welcome'] : [])] })}${field('What would you like to share?', 'body', { area: 1, req: 1, ph: 'Write honestly — this community holds it gently…' })}${err}<button class="btn">Share post</button><p class="small soft">Posted as ${esc(me.name)}. Every member can read it.</p></form>
  ${posts.map((p) => `<article class="card"><div class="head"><span class="av ${p.by_ayya ? 'a' : ''}" aria-hidden="true">${esc([...p.author][0].toUpperCase())}</span><div><b>${esc(p.author)}</b>${p.by_ayya ? ' <span class="soft">· Resource Person</span>' : ''}<div class="small soft">${esc(p.topic)} · ${when(p.created_at)}</div></div></div><p class="pre">${esc(p.body)}</p><div class="row"><button class="btn alt sm with" data-id="${p.id}" aria-pressed="${!!p.with_me}">🤲 ${p.with_count} with you${p.with_me ? ' ✓' : ''}</button>${p.can_delete ? `<button class="btn alt sm danger delp" data-id="${p.id}">Delete</button>` : ''}</div></article>`).join('') || '<p class="empty">No posts yet. Be the first to share.</p>'}`, () => {
    onSubmit('#post', async (d) => { await api('POST', '/posts', d); toast('Shared with the community.'); await render(); });
    onClick('.with', async (id) => { await api('POST', `/posts/${id}/with`, {}); await render(); });
    del('.delp', 'Delete this post? This cannot be undone.', '/posts', 'Post deleted.');
  }];
}

// ---- Guidance ----
const STATUS = { requested: 'Waiting for Ayya', confirmed: 'Confirmed', declined: 'Not available', cancelled: 'Cancelled' };
async function guidance() {
  const list = me ? await api('GET', '/bookings') : [];
  if (!me) after = '#/guidance';
  const days = Array.from({ length: 21 }, (_, i) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + i + 1); const v = d.toLocaleDateString('en-CA'); return [v, fmt(v)]; });
  return [`<h1>Counselling &amp; guidance</h1><p class="soft">Private, one-to-one, at your pace.</p>
  <section class="card gold"><div class="head"><span class="av a" aria-hidden="true">A</span><div><b>Ayya</b><div class="small">Resource Person, Guide &amp; Counsellor</div></div></div><p>Ayya is the resource person for every Kudil session and also offers one-to-one counselling and guidance.</p><p class="small"><b>Focus:</b> Sessions with Ayya, Fearless &amp; peaceful living, Counselling &amp; guidance</p></section>
  ${me?.role === 'ayya' ? '<div class="card"><p>Requests from followers are in your admin.</p><a class="btn" href="#/admin">See booking requests</a></div>' : me ? `<form class="card" id="book"><h2>Request a session with Ayya</h2><p class="small soft">This is a request. Ayya’s answer will appear on this page.</p><div class="grid">${field('What is this about?', 'topic', { options: ['Anxiety & fear', 'Relationships & family', 'Grief & loss', 'Life direction', 'Spiritual practice', 'Something else'] })}${field('Your name', 'name', { req: 1, value: me.name })}${field('Preferred day', 'date', { options: days })}${field('Preferred time', 'time', { options: ['10:00 AM', '11:00 AM', '2:00 PM', '4:00 PM', '6:00 PM', '7:00 PM'] })}</div>${field('Phone or email for confirmation', 'contact', { req: 1, value: me.email })}${field('Anything your guide should know? (optional)', 'note', { area: 1 })}${err}<button class="btn">Request this session</button><p class="small soft">Only Ayya can see your request.</p></form>
  <h2>My requests</h2>${list.map((b) => `<article class="card"><span class="pill ${b.status === 'confirmed' ? 'rec' : ''}">${STATUS[b.status]}</span><p><b>${fmt(b.date)}, ${esc(b.time)}</b><br>${esc(b.topic)}</p>${b.reply ? `<p class="pre"><b>Message from Ayya:</b> ${esc(b.reply)}</p>` : ''}${['requested', 'confirmed'].includes(b.status) ? `<button class="btn alt sm danger cancel" data-id="${b.id}">Cancel this request</button>` : ''}</article>`).join('') || '<p class="soft">No requests yet.</p>'}` : '<div class="card"><h2>Request a session with Ayya</h2><p>Log in to send a private request.</p><div class="row"><a class="btn" href="#/login">Log in</a><a class="btn alt" href="#/signup">Create an account</a></div></div>'}
  <p class="small soft">Kudil is not an emergency service. If you or someone else is in danger, contact your local emergency number now.</p>`, () => {
    onSubmit('#book', async (d) => { await api('POST', '/bookings', d); toast('Your request has been sent to Ayya.'); await render(); });
    onClick('.cancel', async (id) => { if (confirm('Cancel this request?')) { await api('POST', `/bookings/${id}/cancel`, {}); toast('Request cancelled.'); await render(); } });
  }];
}

// ---- Check-in ----
async function checkin() {
  if (!me) return needLogin('Daily check-in', 'Your journal is private, so it needs your own account.');
  const list = await api('GET', '/checkins');
  return [`<h1>Daily check-in</h1><p class="soft">A minute of honesty with yourself. No streaks, no scores — just noticing.</p>
  <form class="card" id="check"><fieldset class="q"><legend><b>How are you arriving today?</b></legend><div class="nums">${['Anxious', 'Restless', 'Okay', 'Calm', 'Peaceful', 'Grateful'].map((m) => `<label class="num mood"><input type="radio" name="mood" value="${m}" required><span>${m}</span></label>`).join('')}</div></fieldset>${field("Today's intention", 'intention', { ph: 'I can stay with what I feel, one breath at a time.' })}${field('A few honest words (optional)', 'words', { area: 1, ph: "What's on your heart today?" })}${err}<button class="btn">Save check-in</button><p class="small soft">Shown only in your own account. Ayya’s admin does not show journals.</p></form>
  <h2>My journal</h2>${list.map((c) => `<article class="card"><span class="pill">${esc(c.mood)}</span><span class="small soft">${fmt(c.date)}</span>${c.intention ? `<p><b>Intention:</b> ${esc(c.intention)}</p>` : ''}${c.words ? `<p class="pre">${esc(c.words)}</p>` : ''}<button class="btn alt sm danger delc" data-id="${c.id}">Delete</button></article>`).join('') || '<p class="soft">Your check-ins will appear here.</p>'}`, () => {
    onSubmit('#check', async (d) => { await api('POST', '/checkins', { ...d, date: today() }); toast('Check-in saved.'); await render(); });
    del('.delc', 'Delete this check-in? This cannot be undone.', '/checkins', 'Check-in deleted.');
  }];
}

// ---- Login, sign up, account ----
function enter(user) { me = user; const to = after || '#/home'; after = ''; if (location.hash === to) render(); else location.hash = to; }
const login = () => [`<form class="card gold" id="login"><h1>Log in</h1>${field('Email', 'email', { type: 'email', req: 1, auto: 'email' })}${field('Password', 'password', { type: 'password', req: 1, auto: 'current-password' })}${err}<button class="btn">Log in</button><p class="small">New here? <a href="#/signup">Create an account</a></p></form>`, () => onSubmit('#login', async (d) => enter((await api('POST', '/login', d)).user))];
const signup = () => [`<form class="card gold" id="signup"><h1>Create your account</h1>${field('Your name', 'name', { req: 1, auto: 'name', ph: 'Shown on your community posts' })}${field('Email', 'email', { type: 'email', req: 1, auto: 'email' })}${field('Password (at least 10 characters)', 'password', { type: 'password', req: 1, auto: 'new-password' })}${err}<button class="btn">Create account</button><p class="small">Already a member? <a href="#/login">Log in</a></p></form>`, () => onSubmit('#signup', async (d) => enter((await api('POST', '/signup', d)).user))];
const setup = () => [`<form class="card gold" id="setup"><h1>Ayya’s account</h1><p class="soft">Makes Ayya’s account the first time. Later, it sets a new password if Ayya forgets it. You need the secret setup code.</p>${field('Setup code', 'code', { type: 'password', req: 1, auto: 'off' })}${field('Ayya’s email', 'email', { type: 'email', req: 1, auto: 'email' })}${field('New password (at least 10 characters)', 'password', { type: 'password', req: 1, auto: 'new-password' })}${field('Type the password again', 'again', { type: 'password', req: 1, auto: 'new-password' })}${err}<button class="btn">Save</button></form>`, () => onSubmit('#setup', async ({ again, ...d }) => {
  if (again !== d.password) throw new Error('The two passwords do not match.');
  enter((await api('POST', '/setup', d)).user);
})];
function account() {
  if (!me) return needLogin('My account', 'Log in to see your account.');
  return [`<h1>My account</h1><p class="soft">${esc(me.name)} · ${esc(me.email)}</p><form class="card" id="pw"><h3>Change password</h3>${field('Current password', 'current', { type: 'password', req: 1, auto: 'current-password' })}${field('New password (at least 10 characters)', 'password', { type: 'password', req: 1, auto: 'new-password' })}${err}<button class="btn">Change password</button></form>
  ${me.role === 'ayya' ? '' : `<form class="card" id="gone"><h3>Delete my account</h3><p>This permanently deletes your account, journal, assessments, posts, registration and booking requests.</p>${field('Your password', 'password', { type: 'password', req: 1, auto: 'current-password' })}${err}<button class="btn alt danger">Delete everything</button></form>`}`, () => {
    onSubmit('#pw', async (d, f) => { await api('POST', '/account/password', d); f.reset(); toast('Password changed. Other devices have been logged out.'); });
    onSubmit('#gone', async (d) => { if (confirm('Delete your account and everything in it? This cannot be undone.')) { await api('POST', '/account/delete', d); me = null; toast('Your account has been deleted.'); location.hash = '#/home'; } });
  }];
}

// ---- Ayya's admin ----
async function admin(what, id) {
  if (me?.role !== 'ayya') return [`<h1>Ayya’s admin</h1><div class="card"><p>This page is only for Ayya.</p></div>`];
  const back = '<p><a href="#/admin">← Back to admin</a></p>';
  if (what === 'session') {
    const s = id === 'new' ? { kind: 'announced', title: 'Session with Ayya', minutes: 120, time: '7:00 – 9:00 PM' } : (await api('GET', '/sessions')).find((x) => x.id === Number(id));
    if (!s) throw new Error('That session was not found.');
    return [`${back}<form class="card" id="es"><h1>${id === 'new' ? 'Add a session' : 'Edit session'}</h1><div class="grid">${field('Type', 'kind', { options: [['announced', 'Announced session'], ['recorded', 'Recorded']], value: s.kind })}${field('Title', 'title', { req: 1, value: s.title })}${field('Subject', 'subject', { value: s.subject, ph: 'Leave empty for “to be announced”' })}${field('Category', 'category', { value: s.category, ph: 'Circle, Practice, Teaching…' })}${field('Date (announced sessions)', 'date', { type: 'date', value: s.date })}${field('Time', 'time', { value: s.time })}${field('Minutes', 'minutes', { type: 'number', value: s.minutes })}${field('Recording link', 'url', { type: 'url', value: s.url, ph: 'https://…' })}</div>${field('Description', 'description', { area: 1, value: s.description })}${err}<button class="btn">Save session</button></form>`, () => onSubmit('#es', async (d) => { await (id === 'new' ? api('POST', '/admin/sessions', d) : api('PUT', `/admin/sessions/${s.id}`, d)); toast('Session saved.'); location.hash = '#/admin'; })];
  }
  if (what === 'teaching') {
    const t = id === 'new' ? {} : await api('GET', `/teachings/${encodeURIComponent(id)}`);
    return [`${back}<form class="card" id="et"><h1>${id === 'new' ? 'Add a teaching' : 'Edit teaching'}</h1><div class="grid">${field('Title', 'title', { req: 1, value: t.title })}${field('Subtitle', 'subtitle', { value: t.subtitle })}</div>${field('Date', 'date', { type: 'date', value: t.date })}${field('Short summary', 'summary', { area: 1, value: t.summary })}${field('Full teaching', 'body', { area: 1, long: 1, value: t.body, ph: 'Paste the full text here' })}<p class="small soft">Leave an empty line between paragraphs. Start a line with “## ” for a heading, “&gt; ” for a highlighted quote, or “- ” for a bullet. Put **two stars** around words to make them bold. Leave lines that start with “![” or “{{” as they are: they show pictures and the barrel animation.</p>${pic(t)}<label>${t.image ? 'Replace the picture' : 'Picture'} (JPG, PNG or WebP, up to 4 MB)<input type="file" name="image" accept="image/jpeg,image/png,image/webp"></label>${err}<button class="btn">Save teaching</button></form>`, () => {
      let saved = id === 'new' ? null : t.id;
      onSubmit('#et', async ({ image, ...d }) => {
        if (image.size > 4e6) throw new Error('That picture is larger than 4 MB. Please choose a smaller one.');
        if (saved) await api('PUT', `/admin/teachings/${saved}`, d); else saved = (await api('POST', '/admin/teachings', d)).id;
        if (image.size) await api('PUT', `/admin/teachings/${saved}/image`, image);
        toast('Teaching saved.'); location.hash = '#/admin';
      });
    }];
  }
  const [regs, books, sess, teach] = await Promise.all([api('GET', '/admin/registrations'), api('GET', '/admin/bookings'), api('GET', '/sessions'), api('GET', '/teachings')]);
  const item = (kind, x, line) => `<div class="q"><b>${esc(x.title)}</b><p class="small soft">${line}</p><div class="row"><a class="btn alt sm" href="#/admin/${kind}/${x.id}">Edit</a><button class="btn alt sm danger del-${kind}" data-id="${x.id}">Delete</button></div></div>`;
  return [`<h1>Ayya’s admin</h1><p class="soft">Only Ayya’s account can open this page. Followers’ journals and assessments are private and are not shown here.</p>
  <section class="card"><h2>Booking requests</h2>${books.map((b) => `<form class="q bk" data-id="${b.id}"><span class="pill ${b.status === 'confirmed' ? 'rec' : ''}">${b.status === 'requested' ? 'New request' : STATUS[b.status]}</span><p><b>${esc(b.name)}</b> · ${esc(b.contact)}<br>${fmt(b.date)}, ${esc(b.time)}<br>${esc(b.topic)}</p>${b.note ? `<p class="pre">${esc(b.note)}</p>` : ''}${b.status === 'cancelled' ? '' : `${field('Message to the follower (optional)', 'reply', { value: b.reply })}<p class="err" role="alert"></p><div class="row"><button type="button" class="btn sm" data-s="confirmed">Confirm</button><button type="button" class="btn alt sm danger" data-s="declined">Decline</button></div>`}</form>`).join('') || '<p class="soft">No requests yet.</p>'}</section>
  <section class="card"><h2>Journey waitlist (${regs.length})</h2>${regs.map((r) => `<div class="q"><b>${esc(r.full_name)}</b><p>${esc(r.phone)}${r.email ? ` · ${esc(r.email)}` : ''}<br><span class="small soft">Registered ${when(r.created_at)}</span></p>${r.note ? `<p class="pre">${esc(r.note)}</p>` : ''}</div>`).join('') || '<p class="soft">Nobody has registered yet.</p>'}</section>
  <section class="card"><h2>Sessions</h2><p><a class="btn" href="#/admin/session/new">Add a session</a></p>${sess.map((s) => item('session', s, s.kind === 'announced' ? `${fmt(s.date)} · ${esc(s.subject || 'Subject not set')}` : `Recorded · ${s.url ? 'link added' : 'no recording link yet'}`)).join('')}</section>
  <section class="card"><h2>Teachings</h2><p><a class="btn" href="#/admin/teaching/new">Add a teaching</a></p>${teach.map((t) => item('teaching', t, `${t.date ? `${fmt(t.date)} · ` : ''}${t.has_body ? 'Full text added' : 'Full text not added yet'}`)).join('')}</section>
  <p class="small soft">To remove a community post, open Community and press Delete on it.</p>`, () => {
    main.querySelectorAll('.bk').forEach((f) => { f.addEventListener('submit', (e) => e.preventDefault()); f.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', async () => {
      try { await api('POST', `/admin/bookings/${f.dataset.id}`, { status: b.dataset.s, reply: f.elements.reply.value }); toast(b.dataset.s === 'confirmed' ? 'Booking confirmed.' : 'Booking declined.'); await render(); } catch (x) { $('.err', f).textContent = x.message; }
    })); });
    del('.del-session', 'Delete this session? This cannot be undone.', '/admin/sessions', 'Session deleted.');
    del('.del-teaching', 'Delete this teaching and its picture? This cannot be undone.', '/admin/teachings', 'Teaching deleted.');
  }];
}

// ---- router ----
const pages = { home, sessions, teachings, community, guidance, checkin, login, signup, setup, account, admin };
let turn = 0;
async function render() {
  const mine = ++turn;
  const [, page = 'home', a, b] = location.hash.split('/');
  chrome();
  try {
    const out = await (Object.hasOwn(pages, page) ? pages[page] : home)(a, b);
    if (mine !== turn || !out) return; // a newer page was opened, or the login notice was shown
    main.innerHTML = out[0];
    out[1]?.();
  } catch (x) {
    if (mine === turn) main.innerHTML = `<div class="card"><h2>That did not work</h2><p>${esc(x.message)}</p><a class="btn" href="#/home">Go to Home</a></div>`;
  }
}
addEventListener('hashchange', async () => { if (location.hash === '#main') return; await render(); scrollTo(0, 0); main.focus({ preventScroll: true }); });
(async () => { try { me = (await api('GET', '/me')).user; } catch { /* render shows the problem */ } render(); })();
