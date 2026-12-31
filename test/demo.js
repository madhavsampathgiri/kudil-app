// A practice copy with made-up people, on port 4322. Its data is thrown away on every start.
// Logins: ayya@example.test and asha@example.test, password: practice-only-1234
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const dir = path.join(os.tmpdir(), 'kudil-demo');
fs.rmSync(dir, { recursive: true, force: true });
Object.assign(process.env, { KUDIL_DATA: dir, PORT: '4322', KUDIL_SETUP_CODE: 'practice-setup-code' });
require('../local');
const send = (url, body) => fetch(`http://localhost:4322/api${url}`, { method: 'POST', headers: { origin: 'http://localhost:4322' }, body: JSON.stringify(body) });
const password = 'practice-only-1234';
const wait = setInterval(async () => {
  if (!(await fetch('http://localhost:4322/api/teachings').catch(() => ({}))).ok) return;
  clearInterval(wait);
  await send('/setup', { code: 'practice-setup-code', email: 'ayya@example.test', password });
  await send('/signup', { name: 'Asha', email: 'asha@example.test', password });
  console.log('Practice accounts are ready.');
}, 1000);
