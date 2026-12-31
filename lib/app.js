// The app itself: every address under /api and /uploads. api/index.js runs it on Vercel, local.js on this computer.
const crypto = require('node:crypto');
const { start, all, get, run, transaction, hashPassword, checkPassword } = require('./db');

const ONLINE = !!process.env.VERCEL;
const PORT = Number(process.env.PORT) || 4321;
const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const LOGIN_DAYS = 30;
const MOODS = ['Anxious', 'Restless', 'Okay', 'Calm', 'Peaceful', 'Grateful'];

class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---- input checks ----
function text(v, label, max, required = true) {
  v = typeof v === 'string' ? v.replaceAll('\0', '').trim() : '';
  if (required && !v) throw new Fail(400, `Please fill in: ${label}.`);
  if (v.length > max) throw new Fail(400, `${label} is too long (limit ${max} characters).`);
  return v;
}
function day(v, label, required = true) {
  v = text(v, label, 10, required);
  if (!v) return '';
  const d = new Date(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(d) || d.toISOString().slice(0, 10) !== v) throw new Fail(400, `${label} is not a valid date.`);
  return v;
}
function oneOf(v, label, options) {
  if (!options.includes(v)) throw new Fail(400, `Please choose: ${label}.`);
  return v;
}
function email(v, required = true) {
  v = text(v, 'Email', 200, required).toLowerCase();
  if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new Fail(400, 'That email address does not look right.');
  return v;
}
function newPassword(v) {
  if (typeof v !== 'string' || v.length < 10) throw new Fail(400, 'Use a password of at least 10 characters.');
  if (v.length > 200) throw new Fail(400, 'That password is too long.');
  return v;
}
function personName(v, user) {
  v = text(v, 'Name', 80);
  if (user?.role !== 'ayya' && /^ayya\b/i.test(v)) throw new Fail(400, 'The name “Ayya” is reserved.');
  return v;
}
function link(v) {
  v = text(v, 'Recording link', 500, false);
  if (v && !/^https?:\/\//i.test(v)) throw new Fail(400, 'The recording link must start with https://');
  return v;
}
// The earliest date it still is anywhere on Earth, so nobody's "today" is refused.
const earliestToday = () => new Date(Date.now() - 12 * 3600000).toISOString().slice(0, 10);
const changed = async (q) => { const r = await q; if (!r.changes) throw new Fail(404, 'Not found.'); return { ok: true }; };

// ---- logins ----
// Tries are counted in the database, because online the app runs as several copies that share nothing else.
async function limit(name, max, minutes) {
  const key = sha(name);
  await run("DELETE FROM kudil.attempts WHERE at < now() - interval '1 day'");
  const { id } = await get('INSERT INTO kudil.attempts (key) VALUES (?) RETURNING id', key);
  const { n } = await get('SELECT COUNT(*)::int AS n FROM kudil.attempts WHERE key = ? AND at > now() - make_interval(mins => ?::int)', key, minutes);
  if (n <= max) return;
  await run('DELETE FROM kudil.attempts WHERE id = ?', id);
  throw new Fail(429, 'Too many tries. Please wait a while and try again.');
}

function setCookie(res, value, maxAge) {
  res.setHeader('Set-Cookie', `kudil=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${ONLINE ? '; Secure' : ''}`);
}
async function startLogin(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await run('DELETE FROM kudil.logins WHERE expires_at < ?', Date.now());
  await run('INSERT INTO kudil.logins VALUES (?,?,?)', sha(token), userId, Date.now() + LOGIN_DAYS * 86400000);
  setCookie(res, token, LOGIN_DAYS * 86400);
}
const cookie = (req) => /(?:^|;\s*)kudil=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
async function currentUser(req) {
  const token = cookie(req);
  return token && await get('SELECT u.* FROM kudil.logins l JOIN kudil.users u ON u.id = l.user_id WHERE l.token_hash = ? AND l.expires_at > ?', sha(token), Date.now());
}
async function clash(message, q) { try { return await q; } catch (e) { if (e.code === '23505') throw new Fail(409, message); throw e; } }
const publicUser = (u) => u ? { id: u.id, name: u.name, email: u.email, role: u.role } : null;
const DUMMY = hashPassword(crypto.randomBytes(16).toString('hex'));

function sessionInput(b) {
  const kind = oneOf(b.kind, 'Type', ['announced', 'recorded']);
  const minutes = Number(b.minutes) || 0;
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1000) throw new Fail(400, 'Minutes must be a whole number.');
  return [kind, text(b.title, 'Title', 200), text(b.subject, 'Subject', 300, false), text(b.category, 'Category', 60, false), minutes,
    text(b.description, 'Description', 3000, false), day(b.date, 'Date', kind === 'announced'), text(b.time, 'Time', 60, false), link(b.url)];
}
const teachingInput = (b) => [text(b.title, 'Title', 200), text(b.subtitle, 'Subtitle', 300, false), day(b.date, 'Date', false),
  text(b.summary, 'Summary', 2000, false), text(b.body, 'Full teaching', 200000, false)];

// ---- routes: [method, pattern, who, handler]. who = 'any' | 'user' | 'ayya' ----
const routes = [
  ['GET', '/api/me', 'any', async ({ user }) => ({ user: publicUser(user) })],
  ['POST', '/api/signup', 'any', async ({ body, res, ip }) => {
    await limit(`signup:${ip}`, 20, 60);
    const name = personName(body.name), mail = email(body.email), hash = await hashPassword(newPassword(body.password));
    if (await get('SELECT 1 FROM kudil.users WHERE email = ?', mail)) throw new Fail(409, 'There is already an account with that email. Please log in.');
    const { id } = await clash('There is already an account with that email. Please log in.', get('INSERT INTO kudil.users (name,email,password) VALUES (?,?,?) RETURNING id', name, mail, hash));
    await startLogin(res, id);
    return { user: publicUser(await get('SELECT * FROM kudil.users WHERE id = ?', id)) };
  }],
  // Makes Ayya's account, or sets a new password for it. Needs the secret setup code (KUDIL_SETUP_CODE).
  ['POST', '/api/setup', 'any', async ({ body, res, ip }) => {
    await limit(`setup:${ip}`, 10, 60);
    const code = process.env.KUDIL_SETUP_CODE || '';
    if (code.length < 16) throw new Fail(403, 'Setup is switched off. Add a KUDIL_SETUP_CODE of at least 16 characters, then restart or redeploy.');
    if (!crypto.timingSafeEqual(Buffer.from(sha(String(body.code || '').trim())), Buffer.from(sha(code.trim())))) throw new Fail(403, 'That setup code is not right.');
    const mail = email(body.email), hash = await hashPassword(newPassword(body.password));
    const ayya = await get("SELECT id, email FROM kudil.users WHERE role = 'ayya'");
    if (ayya && ayya.email !== mail) throw new Fail(409, 'Ayya already has an account with a different email. Enter that email to set a new password.');
    if (ayya) {
      await run('UPDATE kudil.users SET password = ? WHERE id = ?', hash, ayya.id);
      await run('DELETE FROM kudil.logins WHERE user_id = ?', ayya.id);
      await run('DELETE FROM kudil.attempts WHERE key = ?', sha(`login:${mail}`));
    }
    const id = ayya?.id ?? (await clash('A follower already uses that email. Please use a different one for Ayya.', get("INSERT INTO kudil.users (name,email,password,role) VALUES ('Ayya',?,?,'ayya') RETURNING id", mail, hash))).id;
    await startLogin(res, id);
    return { user: publicUser(await get('SELECT * FROM kudil.users WHERE id = ?', id)) };
  }],
  ['POST', '/api/login', 'any', async ({ body, res }) => {
    const mail = email(body.email);
    await limit(`login:${mail}`, 8, 15);
    const u = await get('SELECT * FROM kudil.users WHERE email = ?', mail);
    const ok = await checkPassword(String(body.password || '').slice(0, 200), u ? u.password : await DUMMY);
    if (!u || !ok) throw new Fail(401, 'That email and password do not match.');
    await run('DELETE FROM kudil.attempts WHERE key = ?', sha(`login:${mail}`));
    await startLogin(res, u.id);
    return { user: publicUser(u) };
  }],
  ['POST', '/api/logout', 'any', async ({ req, res }) => {
    if (cookie(req)) await run('DELETE FROM kudil.logins WHERE token_hash = ?', sha(cookie(req)));
    setCookie(res, '', 0);
    return { ok: true };
  }],
  ['POST', '/api/account/password', 'user', async ({ body, user, res }) => {
    await limit(`pw:${user.id}`, 8, 15);
    if (!await checkPassword(String(body.current || '').slice(0, 200), user.password)) throw new Fail(400, 'Your current password is not right.');
    await run('UPDATE kudil.users SET password = ? WHERE id = ?', await hashPassword(newPassword(body.password)), user.id);
    await run('DELETE FROM kudil.logins WHERE user_id = ?', user.id); // signs out every other device
    await startLogin(res, user.id);
    return { ok: true };
  }],
  ['POST', '/api/account/delete', 'user', async ({ body, user, res }) => {
    if (user.role === 'ayya') throw new Fail(400, 'Ayya’s account cannot be deleted here.');
    await limit(`pw:${user.id}`, 8, 15);
    if (!await checkPassword(String(body.password || '').slice(0, 200), user.password)) throw new Fail(400, 'That password is not right.');
    await run('DELETE FROM kudil.users WHERE id = ?', user.id);
    setCookie(res, '', 0);
    return { ok: true };
  }],

  ['GET', '/api/sessions', 'any', () => all("SELECT * FROM kudil.sessions ORDER BY kind, date, id")],
  ['GET', '/api/teachings', 'any', () => all("SELECT id,title,subtitle,date,summary,image,body <> '' AS has_body FROM kudil.teachings ORDER BY position, id")],
  ['GET', '/api/teachings/:id', 'any', async ({ id }) => { const t = await get('SELECT * FROM kudil.teachings WHERE id = ?', id); if (!t) throw new Fail(404, 'Not found.'); return t; }],

  ['GET', '/api/registration', 'user', async ({ user }) => ({ registration: await get('SELECT * FROM kudil.registrations WHERE user_id = ?', user.id) || null })],
  ['POST', '/api/registration', 'user', async ({ body, user }) => {
    await run(`INSERT INTO kudil.registrations (user_id,full_name,phone,email,note) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET full_name=excluded.full_name, phone=excluded.phone, email=excluded.email, note=excluded.note`,
    user.id, text(body.full_name, 'Full name', 120), text(body.phone, 'Phone / WhatsApp', 40), email(body.email, false), text(body.note, 'Note', 2000, false));
    return { ok: true };
  }],
  ['DELETE', '/api/registration', 'user', async ({ user }) => changed(run('DELETE FROM kudil.registrations WHERE user_id = ?', user.id))],

  ['GET', '/api/assessments', 'user', async ({ user }) => (await all('SELECT * FROM kudil.assessments WHERE user_id = ? ORDER BY date DESC, id DESC', user.id)).map((a) => ({ ...a, ratings: JSON.parse(a.ratings) }))],
  ['POST', '/api/assessments', 'user', async ({ body, user }) => {
    const r = body.ratings;
    if (!Array.isArray(r) || r.length !== 15 || !r.every((n) => Number.isInteger(n) && n >= 1 && n <= 10)) throw new Fail(400, 'Please rate all 15 questions first.');
    const total = r.reduce((a, b) => a + b, 0);
    await run('INSERT INTO kudil.assessments (user_id,name,date,ratings,total,commitment) VALUES (?,?,?,?,?,?)',
      user.id, text(body.name, 'Name', 120), day(body.date, 'Date'), JSON.stringify(r), total, text(body.commitment, 'Commitment', 3000, false));
    return { ok: true, total };
  }],
  ['DELETE', '/api/assessments/:id', 'user', async ({ id, user }) => changed(run('DELETE FROM kudil.assessments WHERE id = ? AND user_id = ?', id, user.id))],

  ['GET', '/api/posts', 'user', async ({ user }) => all(`SELECT p.id, p.topic, p.body, p.created_at, COALESCE(u.name,'Ayya') AS author,
      (p.user_id IS NULL OR u.role = 'ayya') AS by_ayya, (p.user_id IS NOT NULL AND p.user_id = $1 OR $2 = 'ayya') AS can_delete,
      (SELECT COUNT(*)::int FROM kudil.with_you w WHERE w.post_id = p.id) AS with_count,
      EXISTS (SELECT 1 FROM kudil.with_you w WHERE w.post_id = p.id AND w.user_id = $1) AS with_me
      FROM kudil.posts p LEFT JOIN kudil.users u ON u.id = p.user_id ORDER BY p.created_at DESC, p.id DESC LIMIT 200`, user.id, user.role)],
  ['POST', '/api/posts', 'user', async ({ body, user }) => {
    await limit(`post:${user.id}`, 20, 15);
    await run('INSERT INTO kudil.posts (user_id,topic,body) VALUES (?,?,?)', user.id, text(body.topic, 'Topic', 40), text(body.body, 'Your post', 5000));
    return { ok: true };
  }],
  ['POST', '/api/posts/:id/with', 'user', async ({ id, user }) => {
    if (!await get('SELECT 1 FROM kudil.posts WHERE id = ?', id)) throw new Fail(404, 'Not found.');
    if (!(await run('DELETE FROM kudil.with_you WHERE post_id = ? AND user_id = ?', id, user.id)).changes) await run('INSERT INTO kudil.with_you VALUES (?,?)', id, user.id);
    return { ok: true };
  }],
  ['DELETE', '/api/posts/:id', 'user', async ({ id, user }) => changed(user.role === 'ayya' ? await run('DELETE FROM kudil.posts WHERE id = ?', id) : await run('DELETE FROM kudil.posts WHERE id = ? AND user_id = ?', id, user.id))],

  ['GET', '/api/bookings', 'user', async ({ user }) => all('SELECT * FROM kudil.bookings WHERE user_id = ? ORDER BY date DESC, id DESC', user.id)],
  ['POST', '/api/bookings', 'user', async ({ body, user }) => {
    await limit(`book:${user.id}`, 10, 60);
    const date = day(body.date, 'Preferred day');
    if (date < earliestToday()) throw new Fail(400, 'Please choose a day that has not passed.');
    await run('INSERT INTO kudil.bookings (user_id,topic,name,contact,date,time,note) VALUES (?,?,?,?,?,?,?)', user.id, text(body.topic, 'What is this about', 80),
      text(body.name, 'Your name', 120), text(body.contact, 'Phone or email', 200), date, text(body.time, 'Preferred time', 20), text(body.note, 'Note', 3000, false));
    return { ok: true };
  }],
  ['POST', '/api/bookings/:id/cancel', 'user', async ({ id, user }) => changed(run("UPDATE kudil.bookings SET status='cancelled' WHERE id = ? AND user_id = ? AND status IN ('requested','confirmed')", id, user.id))],

  ['GET', '/api/checkins', 'user', async ({ user }) => all('SELECT * FROM kudil.checkins WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 400', user.id)],
  ['POST', '/api/checkins', 'user', async ({ body, user }) => {
    await run('INSERT INTO kudil.checkins (user_id,date,mood,intention,words) VALUES (?,?,?,?,?)', user.id, day(body.date, 'Date'),
      oneOf(body.mood, 'How you are arriving', MOODS), text(body.intention, 'Intention', 500, false), text(body.words, 'Your words', 10000, false));
    return { ok: true };
  }],
  ['DELETE', '/api/checkins/:id', 'user', async ({ id, user }) => changed(run('DELETE FROM kudil.checkins WHERE id = ? AND user_id = ?', id, user.id))],

  // Ayya only. Journals and assessments are deliberately not available here.
  ['GET', '/api/admin/registrations', 'ayya', () => all('SELECT full_name,phone,email,note,created_at FROM kudil.registrations ORDER BY created_at DESC')],
  ['GET', '/api/admin/bookings', 'ayya', () => all("SELECT * FROM kudil.bookings ORDER BY status = 'requested' DESC, date DESC, id DESC")],
  ['POST', '/api/admin/bookings/:id', 'ayya', async ({ id, body }) => {
    const status = oneOf(body.status, 'Confirm or decline', ['confirmed', 'declined']);
    const reply = text(body.reply, 'Message', 1000, false);
    return clash('Another booking is already confirmed for that day and time.', changed(run("UPDATE kudil.bookings SET status = ?, reply = ? WHERE id = ? AND status <> 'cancelled'", status, reply, id)));
  }],
  ['POST', '/api/admin/sessions', 'ayya', async ({ body }) => { await run('INSERT INTO kudil.sessions (kind,title,subject,category,minutes,description,date,time,url) VALUES (?,?,?,?,?,?,?,?,?)', ...sessionInput(body)); return { ok: true }; }],
  ['PUT', '/api/admin/sessions/:id', 'ayya', async ({ id, body }) => changed(run('UPDATE kudil.sessions SET kind=?,title=?,subject=?,category=?,minutes=?,description=?,date=?,time=?,url=? WHERE id=?', ...sessionInput(body), id))],
  ['DELETE', '/api/admin/sessions/:id', 'ayya', async ({ id }) => changed(run('DELETE FROM kudil.sessions WHERE id = ?', id))],
  ['POST', '/api/admin/teachings', 'ayya', async ({ body }) => {
    const { id } = await get('INSERT INTO kudil.teachings (title,subtitle,date,summary,body,position) VALUES (?,?,?,?,?,(SELECT COALESCE(MIN(position),0)-1 FROM kudil.teachings)) RETURNING id', ...teachingInput(body));
    return { ok: true, id };
  }],
  ['PUT', '/api/admin/teachings/:id', 'ayya', async ({ id, body }) => changed(run('UPDATE kudil.teachings SET title=?,subtitle=?,date=?,summary=?,body=? WHERE id=?', ...teachingInput(body), id))],
  ['DELETE', '/api/admin/teachings/:id', 'ayya', async ({ id }) => {
    const t = await get('DELETE FROM kudil.teachings WHERE id = ? RETURNING image', id);
    if (!t) throw new Fail(404, 'Not found.');
    await run('DELETE FROM kudil.pictures WHERE name = ?', t.image);
    return { ok: true };
  }],
  ['PUT', '/api/admin/teachings/:id/image', 'ayya', async ({ id, raw }) => {
    const t = await get('SELECT image FROM kudil.teachings WHERE id = ?', id);
    if (!t) throw new Fail(404, 'Not found.');
    const ext = raw.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpg'
      : raw.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png'
      : raw.subarray(0, 4).toString() === 'RIFF' && raw.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
    if (!ext) throw new Fail(400, 'Please choose a JPG, PNG or WebP picture.');
    const name = `${crypto.randomUUID()}.${ext}`;
    await transaction(async (query) => {
      await query('INSERT INTO kudil.pictures VALUES (?,?)', name, raw);
      await query('UPDATE kudil.teachings SET image = ? WHERE id = ?', name, id);
      await query('DELETE FROM kudil.pictures WHERE name = ?', t.image);
    });
    return { ok: true };
  }],
].map(([method, pattern, who, handler]) => ({ method, who, handler, isImage: pattern.endsWith('/image'), re: new RegExp(`^${pattern.replace(':id', '(\\d{1,9})')}$`) }));

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= max) parts.push(c); });
    req.on('end', () => size > max ? reject(new Fail(413, 'That is too large.')) : resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
async function picture(res, name) {
  const p = /^[\w-]+\.(png|jpg|webp)$/.test(name) && await get('SELECT data FROM kudil.pictures WHERE name = ?', name);
  if (!p) throw new Fail(404, 'Not found.');
  res.writeHead(200, { 'Content-Type': TYPES[name.split('.').pop()], 'Cache-Control': 'public, max-age=86400' });
  res.end(Buffer.from(p.data));
}

module.exports = async function app(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  const json = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  try {
    if (!ONLINE && !LOCAL_HOSTS.has(req.headers.host)) throw new Fail(403, 'Not allowed.');
    let pathname;
    try {
      const u = new URL(req.url, 'http://x');
      pathname = decodeURIComponent(u.pathname);
      if (pathname === '/api') pathname = u.searchParams.get('at') || pathname; // in case Vercel passes on its rewritten address
    } catch { throw new Fail(400, 'Bad address.'); }
    const isPicture = pathname.startsWith('/uploads/') && req.method === 'GET';
    const route = routes.find((r) => r.method === req.method && r.re.test(pathname));
    if (!route && !isPicture) throw new Fail(404, 'Not found.');
    // Changes must come from this app's own pages.
    if (req.method !== 'GET' && req.headers.origin !== `${ONLINE ? 'https' : 'http'}://${req.headers.host}`) throw new Fail(403, 'Not allowed.');
    await start();
    if (isPicture) return await picture(res, pathname.slice(9));
    const user = await currentUser(req);
    if (route.who !== 'any' && !user) throw new Fail(401, 'Please log in first.');
    if (route.who === 'ayya' && user.role !== 'ayya') throw new Fail(403, 'Only Ayya can do this.');
    let body = {}, raw;
    if (req.method !== 'GET') {
      raw = await readBody(req, route.isImage ? 4e6 : 1e6);
      if (!route.isImage && raw.length) { try { body = JSON.parse(raw); } catch { throw new Fail(400, 'Bad request.'); } }
      if (!body || typeof body !== 'object') throw new Fail(400, 'Bad request.');
    }
    // Vercel fills in the visitor's address itself; a visitor cannot fake it there.
    const ip = (ONLINE && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket?.remoteAddress;
    json(200, await route.handler({ req, res, user, body, raw, id: Number(route.re.exec(pathname)[1]), ip }));
  } catch (e) {
    // Database errors can quote what someone typed, so only the kind of error is written to the log.
    if (!(e instanceof Fail)) console.error('Error:', req.method, String(req.url).split('?')[0], e.code ? `database code ${e.code}` : e.stack || e.message);
    if (!res.headersSent) json(e.status || 500, { error: e instanceof Fail ? e.message : 'Something went wrong. Please try again.' });
    else res.end();
  }
};
