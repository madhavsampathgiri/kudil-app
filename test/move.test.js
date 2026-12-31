const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = path.join(__dirname, '..'), base = 'http://localhost:4396';
async function withApp(dir, work) {
  const child = spawn(process.execPath, ['local.js'], { cwd: root, env: { ...process.env, KUDIL_DATA: dir, PORT: '4396', KUDIL_SETUP_CODE: 'test-only-setup-code' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, no) => { let said = ''; child.stdout.on('data', (d) => { said += d; if (/running at/.test(said)) ok(); }); child.once('exit', no); });
  try { await work(); } finally { child.kill(); await new Promise((r) => child.once('exit', r)); }
}
const read = async (u) => (await fetch(`${base}/api${u}`)).json();
test('data from the first version is carried over, and survives a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kudil-move-'));
  fs.mkdirSync(path.join(dir, 'uploads')); fs.writeFileSync(path.join(dir, 'uploads', 'a-1.jpg'), Buffer.from('ffd8ff00', 'hex'));
  const { hashPassword } = require('../lib/db');
  const old = new DatabaseSync(path.join(dir, 'kudil.db'));
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT, password TEXT, role TEXT, created_at TEXT);
    CREATE TABLE logins (token_hash TEXT, user_id INTEGER, expires_at INTEGER); CREATE TABLE sessions (id INTEGER PRIMARY KEY, kind TEXT, title TEXT);
    CREATE TABLE teachings (id INTEGER PRIMARY KEY, title TEXT, image TEXT); CREATE TABLE registrations (user_id INTEGER, full_name TEXT, phone TEXT);
    CREATE TABLE assessments (id INTEGER PRIMARY KEY, user_id INTEGER, name TEXT, date TEXT, ratings TEXT, total INTEGER); CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INTEGER, topic TEXT, body TEXT);
    CREATE TABLE with_you (post_id INTEGER, user_id INTEGER); CREATE TABLE bookings (id INTEGER PRIMARY KEY, user_id INTEGER, topic TEXT, name TEXT, contact TEXT, date TEXT, time TEXT);
    CREATE TABLE checkins (id INTEGER PRIMARY KEY, user_id INTEGER, date TEXT, mood TEXT, words TEXT);
    INSERT INTO teachings VALUES (5, 'Mine', 'a-1.jpg'); INSERT INTO sessions VALUES (3, 'recorded', 'S');`);
  old.prepare("INSERT INTO users VALUES (7,'Ayya','ayya@example.test',?,'ayya','2026-01-01 00:00:00')").run(await hashPassword('test-only-password'));
  old.prepare("INSERT INTO checkins VALUES (2,7,'2026-01-01','Calm','kept')").run();
  old.close();
  await withApp(dir, async () => {
    assert.deepEqual((await read('/teachings')).map((t) => t.title), ['Mine']);
    assert.equal((await fetch(`${base}/uploads/a-1.jpg`)).status, 200);
  });
  await withApp(dir, async () => {
    const go = (m, u, cookie, body) => fetch(`${base}/api${u}`, { method: m, headers: { origin: base, cookie }, body: body && JSON.stringify(body) });
    const r = await go('POST', '/login', '', { email: 'ayya@example.test', password: 'test-only-password' });
    assert.equal(r.status, 200);
    const cookie = r.headers.get('set-cookie').split(';')[0];
    assert.equal((await (await go('GET', '/checkins', cookie)).json())[0].words, 'kept');
    assert.equal((await (await go('POST', '/admin/teachings', cookie, { title: 'Next' })).json()).id, 6);
  });
  fs.rmSync(dir, { recursive: true, force: true });
});
