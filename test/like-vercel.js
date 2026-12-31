// Copies how Vercel runs Kudil: vercel.json decides what goes to api/index.js, and the database is reached over the network with POSTGRES_URL.
const http = require('node:http');
const { PGlite } = require('@electric-sql/pglite');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');
(async () => {
  const pg = await PGlite.create();
  const socket = new PGLiteSocketServer({ db: pg, port: 4397, host: '127.0.0.1' });
  await socket.start();
  process.env.VERCEL = '1';
  process.env.POSTGRES_URL = 'postgres://postgres:postgres@127.0.0.1:4397/postgres?sslmode=require&supa=base-pooler.x';
  const app = require('../api/index'), pages = require('../lib/static');
  const toApp = require('../vercel.json').rewrites.map((r) => new RegExp(`^${r.source}$`));
  http.createServer((req, res) => (req.url.startsWith('/api?') || toApp.some((re) => re.test(req.url.split('?')[0])) ? app : pages)(req, res)).listen(process.env.PORT, '127.0.0.1', () => console.log('running at'));
})();
