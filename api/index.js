// Vercel runs this for every /api and /uploads address (see vercel.json). The pages in public/ are served by Vercel itself.
module.exports = require('../lib/app');
