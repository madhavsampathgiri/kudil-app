// Runs Kudil on this computer only, with a small built-in database in the data folder. Vercel does not use this file.
const http = require('node:http'), crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const db = require('./lib/db');
const pages = require('./lib/static');

const PORT = Number(process.env.PORT) || 4321;
const dir = process.env.KUDIL_DATA || path.join(__dirname, 'data');
process.env.KUDIL_SETUP_CODE ||= crypto.randomBytes(12).toString('hex');
const app = require('./lib/app');

// The first version kept its data in kudil.db. If that file is there, everything in it is copied across once; the file is only read.
async function moveOld(query) {
  const file = path.join(dir, 'kudil.db');
  if (!fs.existsSync(file)) return db.addStartingContent(query);
  const { DatabaseSync } = require('node:sqlite');
  const old = new DatabaseSync(file, { readOnly: true });
  for (const table of ['users', 'logins', 'sessions', 'teachings', 'registrations', 'assessments', 'posts', 'with_you', 'bookings', 'checkins']) {
    const rows = old.prepare(`SELECT * FROM ${table}`).all();
    for (const row of rows) {
      const names = Object.keys(row);
      await query(`INSERT INTO kudil.${table} (${names.join(',')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(row));
      if (table === 'teachings' && row.image) await query('INSERT INTO kudil.pictures VALUES ($1,$2)', [row.image, fs.readFileSync(path.join(dir, 'uploads', path.basename(row.image)))]);
    }
    if (rows.length && 'id' in rows[0]) await query(`SELECT setval(pg_get_serial_sequence('kudil.${table}', 'id'), (SELECT MAX(id) FROM kudil.${table}))`);
  }
  old.close();
}

// On a very busy computer the built-in database sometimes fails to start, so it is tried again.
// A new one is made to one side and moved into place only when complete, so a half-made one is never used.
async function openDatabase() {
  const place = path.join(dir, 'pg'), fresh = path.join(dir, 'pg-new');
  for (let tries = 1; ; tries++) {
    try {
      if (!fs.existsSync(place)) {
        fs.rmSync(fresh, { recursive: true, force: true });
        await (await PGlite.create(fresh)).close();
        fs.renameSync(fresh, place);
      }
      return await PGlite.create(place);
    } catch (e) {
      if (tries === 3) throw e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

const server = http.createServer((req, res) => (/^\/(api|uploads)\//.test(req.url) ? app : pages)(req, res));
// The address is taken first, so two copies can never open the same data together.
server.listen(PORT, '127.0.0.1', async () => {
  fs.mkdirSync(dir, { recursive: true });
  const pg = await openDatabase();
  const via = (c) => async (sql, values) => { const r = await c.query(sql, values); return { rows: r.rows, count: r.affectedRows }; };
  db.use({ query: via(pg), transaction: (work) => pg.transaction((tx) => work(via(tx))) }, moveOld);
  await db.start();
  console.log(`Kudil is running at http://localhost:${PORT}\nTo make Ayya's account or reset its password, open http://localhost:${PORT}/#/setup\nSetup code: ${process.env.KUDIL_SETUP_CODE}`);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await pg.close(); process.exit(0); });
});
