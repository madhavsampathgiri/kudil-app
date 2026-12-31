// Serves the pages in public/. Only used on this computer; online, Vercel does this.
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg' };
module.exports = (req, res) => {
  let name;
  try { name = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { name = '/none'; }
  const file = path.resolve(root, `.${path.posix.normalize(name === '/' ? '/index.html' : name)}`);
  if (!file.startsWith(root + path.sep) || !TYPES[path.extname(file)] || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
  for (const h of require('../vercel.json').headers.flatMap((x) => x.headers)) res.setHeader(h.key, h.value);
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
};
