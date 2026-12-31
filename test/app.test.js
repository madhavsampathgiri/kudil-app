// Every check runs twice: here against the version for this computer, and from online.test.js against the Vercel version.
// Throwaway data only. Your real data is not touched.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const root = path.join(__dirname, '..');
const ONLINE = !!process.env.KUDIL_TEST_ONLINE;
const PORT = ONLINE ? '4398' : '4399';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kudil-test-'));
const CODE = 'test-only-setup-code';
const env = { ...process.env, KUDIL_DATA: dir, PORT, KUDIL_SETUP_CODE: CODE };
const base = `http://localhost:${PORT}`, origin = ONLINE ? `https://localhost:${PORT}` : base;
let child, a, b, ayya;
const PW = 'test-only-password';

function client() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const r = await fetch(`${base}/api${url}`, { method, headers: { origin, cookie, ...headers }, body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { status: r.status, data: await r.json(), setCookie: c };
  };
}
before(async () => {
  child = spawn(process.execPath, [ONLINE ? 'test/like-vercel.js' : 'local.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, no) => { let said = ''; child.stdout.on('data', (d) => { said += d; if (/running at/.test(said)) ok(); }); child.once('exit', no); });
  a = client(); b = client(); ayya = client();
  assert.equal((await a('POST', '/signup', { name: 'Asha', email: 'a@example.test', password: PW })).status, 200);
  assert.equal((await b('POST', '/signup', { name: 'Bala', email: 'b@example.test', password: PW })).status, 200);
  assert.equal((await ayya('POST', '/setup', { code: CODE, email: 'ayya@example.test', password: PW })).data.user.role, 'ayya');
  assert.equal((await ayya('POST', '/login', { email: 'AYYA@example.test', password: PW })).data.user.role, 'ayya');
});
after(async () => { child.kill(); await new Promise((r) => child.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true }); });

test('signing up can never make an Ayya', async () => {
  const c = client();
  assert.equal((await c('POST', '/signup', { name: 'Sly', email: 's@example.test', password: PW, role: 'ayya' })).data.user.role, 'follower');
  assert.equal((await client()('POST', '/signup', { name: ' Ayya', email: 'f@example.test', password: PW })).status, 400);
  assert.equal((await client()('POST', '/signup', { name: 'X', email: 'x@example.test', password: 'short' })).status, 400);
});
test('every admin address refuses visitors and followers', async () => {
  const urls = [['GET', '/admin/registrations'], ['GET', '/admin/bookings'], ['POST', '/admin/bookings/1'], ['POST', '/admin/sessions'], ['PUT', '/admin/sessions/1'], ['DELETE', '/admin/sessions/1'], ['POST', '/admin/teachings'], ['PUT', '/admin/teachings/1'], ['DELETE', '/admin/teachings/1'], ['PUT', '/admin/teachings/1/image']];
  for (const [m, u] of urls) { assert.equal((await client()(m, u)).status, 401, u); assert.equal((await a(m, u)).status, 403, u); }
});
test('private pages need a login', async () => {
  for (const u of ['/posts', '/checkins', '/assessments', '/bookings', '/registration']) assert.equal((await client()('GET', u)).status, 401);
  for (const u of ['/sessions', '/teachings']) assert.equal((await client()('GET', u)).status, 200);
});
test('journals are seen and deleted only by their owner', async () => {
  assert.equal((await a('POST', '/checkins', { date: '2026-12-30', mood: 'Calm', words: 'private words' })).status, 200);
  const { id } = (await a('GET', '/checkins')).data[0];
  assert.deepEqual((await b('GET', '/checkins')).data, []);
  assert.deepEqual((await ayya('GET', '/checkins')).data, []);
  assert.equal((await b('DELETE', `/checkins/${id}`)).status, 404);
  assert.equal((await a('DELETE', `/checkins/${id}`)).status, 200);
});
test('assessments are totalled by the server and private', async () => {
  const ok = { name: 'Asha', date: '2026-12-30', ratings: [3, 6, 10, 7, 10, 10, 6, 7, 10, 10, 9, 10, 10, 6, 4], total: 999 };
  assert.equal((await a('POST', '/assessments', ok)).data.total, 118);
  for (const ratings of [[1, 2], Array(15).fill(0), Array(15).fill(11), Array(15).fill('5')]) assert.equal((await a('POST', '/assessments', { ...ok, ratings })).status, 400);
  assert.deepEqual((await b('GET', '/assessments')).data, []);
  assert.equal((await b('DELETE', `/assessments/${(await a('GET', '/assessments')).data[0].id}`)).status, 404);
});
test('registration goes to Ayya only, once per person', async () => {
  for (const phone of ['111', '222']) await a('POST', '/registration', { full_name: 'Asha', phone });
  const list = (await ayya('GET', '/admin/registrations')).data;
  assert.equal(list.length, 1); assert.equal(list[0].phone, '222');
  assert.equal((await b('GET', '/registration')).data.registration, null);
});
test('bookings: ask, confirm, no double booking, cancel', async () => {
  const ask = { topic: 'Grief', name: 'N', contact: 'c', date: '2099-01-05', time: '10:00 AM' };
  await a('POST', '/bookings', ask); await b('POST', '/bookings', ask);
  assert.equal((await a('POST', '/bookings', { ...ask, date: '2020-01-01' })).status, 400);
  const mine = (await a('GET', '/bookings')).data[0], theirs = (await b('GET', '/bookings')).data[0];
  assert.equal((await b('POST', `/bookings/${mine.id}/cancel`)).status, 404);
  assert.equal((await ayya('POST', `/admin/bookings/${mine.id}`, { status: 'confirmed', reply: 'Welcome' })).status, 200);
  assert.equal((await ayya('POST', `/admin/bookings/${theirs.id}`, { status: 'confirmed' })).status, 409);
  assert.equal((await a('GET', '/bookings')).data[0].reply, 'Welcome');
  assert.equal((await a('POST', `/bookings/${mine.id}/cancel`)).status, 200);
  assert.equal((await ayya('POST', `/admin/bookings/${mine.id}`, { status: 'confirmed' })).status, 404);
});
test('posts: own delete, Ayya delete, with-you toggles', async () => {
  await a('POST', '/posts', { topic: 'Sharing', body: '<img src=x onerror=alert(1)>' });
  const p = (await b('GET', '/posts')).data[0];
  assert.equal(p.author, 'Asha'); assert.equal(p.can_delete, false); assert.equal(p.email, undefined); assert.equal(p.by_ayya, false);
  assert.equal((await b('DELETE', `/posts/${p.id}`)).status, 404);
  await b('POST', `/posts/${p.id}/with`); assert.equal((await b('GET', '/posts')).data[0].with_count, 1);
  await b('POST', `/posts/${p.id}/with`); assert.equal((await b('GET', '/posts')).data[0].with_count, 0);
  assert.equal((await ayya('DELETE', `/posts/${p.id}`)).status, 200);
});
test('Ayya can edit sessions and teachings, with safe links and pictures', async () => {
  const s = { kind: 'recorded', title: 'T', url: 'javascript:alert(1)' };
  assert.equal((await ayya('POST', '/admin/sessions', s)).status, 400);
  assert.equal((await ayya('POST', '/admin/sessions', { ...s, url: 'https://example.test/v' })).status, 200);
  const { id } = (await ayya('POST', '/admin/teachings', { title: 'New', body: 'Hello' })).data;
  assert.equal((await client()('GET', `/teachings/${id}`)).data.body, 'Hello');
  assert.equal((await ayya('PUT', `/admin/teachings/${id}/image`, Buffer.from('<svg onload=alert(1)>'))).status, 400);
  assert.equal((await ayya('PUT', `/admin/teachings/${id}/image`, fs.readFileSync(path.join(root, 'public/images/logo.png')))).status, 200);
  const { image } = (await client()('GET', `/teachings/${id}`)).data;
  assert.equal((await fetch(`${base}/uploads/${image}`)).headers.get('content-type'), 'image/png');
  assert.equal((await ayya('DELETE', `/admin/teachings/${id}`)).status, 200);
  assert.equal((await fetch(`${base}/uploads/${image}`)).status, 404);
});
test('other websites cannot act for a logged-in person', async () => {
  assert.equal((await a('POST', '/checkins', { mood: 'Calm' }, { origin: 'http://evil.test' })).status, 403);
  if (ONLINE) return; // online, Vercel itself only passes on requests for Kudil's own address
  const status = await new Promise((ok) => http.get({ port: 4399, host: '127.0.0.1', path: '/api/me', headers: { host: 'evil.test' } }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(status, 403);
});
test('the database and code cannot be downloaded', async () => {
  for (const p of ['/data/kudil.db', '/package.json', '/lib/db.js', '/content/so-what.md', '/..%2fdata/kudil.db', '/%2e%2e/local.js', '/uploads/..%2fkudil.db', '/..%5clocal.js', '/uploads/..%5ckudil.db']) assert.equal((await fetch(base + p)).status, 404, p);
});
test('login cookie, changing password, wrong-password limit', async () => {
  const c = client(), c2 = client();
  assert.match((await c('POST', '/signup', { name: 'Chitra', email: 'c@example.test', password: PW })).setCookie, ONLINE ? /HttpOnly; SameSite=Strict;.*Secure/ : /HttpOnly; SameSite=Strict/);
  await c2('POST', '/login', { email: 'c@example.test', password: PW });
  assert.equal((await c('POST', '/account/password', { current: 'wrong', password: 'another-password' })).status, 400);
  assert.equal((await c('POST', '/account/password', { current: PW, password: 'another-password' })).status, 200);
  assert.equal((await c2('GET', '/checkins')).status, 401);
  assert.equal((await c('GET', '/checkins')).status, 200);
  await c('POST', '/logout'); assert.equal((await c('GET', '/checkins')).status, 401);
  let last; for (let i = 0; i < 9; i++) last = await client()('POST', '/login', { email: 'c@example.test', password: 'nope' });
  assert.equal(last.status, 429);
});
test('deleting an account removes everything in it', async () => {
  const d = client();
  await d('POST', '/signup', { name: 'Devi', email: 'd@example.test', password: PW });
  await d('POST', '/registration', { full_name: 'Devi', phone: '9' }); await d('POST', '/posts', { topic: 'Sharing', body: 'bye' });
  assert.equal((await d('POST', '/account/delete', { password: 'wrong' })).status, 400);
  assert.equal((await d('POST', '/account/delete', { password: PW })).status, 200);
  assert.ok(!(await ayya('GET', '/admin/registrations')).data.some((r) => r.full_name === 'Devi'));
  assert.ok(!(await b('GET', '/posts')).data.some((p) => p.body === 'bye'));
  assert.equal((await ayya('POST', '/account/delete', { password: PW })).status, 400);
});
test('the full teachings and their pictures are there', async () => {
  const list = (await client()('GET', '/teachings')).data.filter((t) => require('../lib/seed').teachings.some((s) => s.title === t.title));
  assert.equal(list.length, 7);
  for (const { id } of list) {
    const t = (await client()('GET', `/teachings/${id}`)).data;
    assert.ok(t.body.length > 900, t.title);
    const pictures = [...t.body.matchAll(/\]\((\/images\/[^)]+)\)/g)].map((m) => m[1]);
    if (t.image) pictures.push(`/uploads/${t.image}`);
    for (const p of pictures) assert.equal((await fetch(base + p)).headers.get('content-type'), 'image/jpeg', p);
  }
});
test('teaching text cannot add code to the page', () => {
  const src = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
  const code = `${/^const esc = .*$/m.exec(src)[0]}\n${src.slice(src.indexOf('const inline ='), src.indexOf('// The animated barrel'))}\nprose`;
  const prose = require('node:vm').runInNewContext(code);
  assert.equal(prose('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  for (const bad of ['[x](javascript:alert(1))', '![a](https://evil.test/a.png)', '[x](https://a.test/"onclick="y)', '![" onload="x](/images/a.jpg)']) assert.doesNotMatch(prose(bad), /href="javascript|src="https|" ?on\w+=/, bad);
  assert.equal(prose('- a\n- **b**'), '<ul><li>a</li><li><strong>b</strong></li></ul>');
});
test('Ayya\'s setup needs the code, and can set a new password', async () => {
  const good = { code: CODE, email: 'ayya@example.test', password: 'brand-new-password' };
  assert.equal((await client()('POST', '/setup', { ...good, code: 'guess' })).status, 403);
  assert.equal((await client()('POST', '/setup', { ...good, email: 'other@example.test' })).status, 409);
  assert.equal((await client()('POST', '/setup', good)).data.user.role, 'ayya');
  assert.equal((await ayya('GET', '/admin/bookings')).status, 401);
  assert.equal((await ayya('POST', '/login', good)).status, 200);
});
test('odd input is refused, not a crash', async () => {
  if (ONLINE) assert.equal((await fetch(`${base}/api?at=/api/teachings`)).status, 200);
  if (ONLINE) assert.equal((await fetch(`${base}/api?at=/api/checkins`)).status, 401);
  assert.equal((await client()('GET', '/teachings/999999999')).status, 404);
  assert.equal((await client()('GET', '/teachings/99999999999')).status, 404);
  assert.equal((await b('POST', '/posts', { topic: 'Sharing', body: 'a\0b' })).status, 200);
  const both = await Promise.all([1, 2].map(() => client()('POST', '/signup', { name: 'Twin', email: 'twin@example.test', password: PW })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
});
