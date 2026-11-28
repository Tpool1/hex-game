import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCheckoutHandler } from './server/checkout.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8'
};
const portIndex = process.argv.indexOf('--port');
const port = Number(portIndex >= 0 ? process.argv[portIndex + 1] : process.env.PORT || 5173);
const checkout = createCheckoutHandler({env: {...process.env, PORT: String(port)}});
const client = process.env.ADSENSE_CLIENT || '';
const slot = process.env.ADSENSE_SLOT || '';
const adConfig = /^ca-pub-\d{16}$/.test(client) && /^\d{10}$/.test(slot)
  ? {available: true, client, slot} : {available: false};

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    if (await checkout(req, res)) return;
    if (!['GET','HEAD'].includes(req.method)) {
      res.writeHead(405, {Allow:'GET, HEAD'}).end();
      return;
    }
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/api/ads/config') {
      res.writeHead(200, {'Content-Type':'application/json', 'Cache-Control':'no-store'}).end(JSON.stringify(adConfig));
      return;
    }
    if (pathname === '/ads.txt' && adConfig.available) {
      res.writeHead(200, {'Content-Type': types['.txt']}).end('google.com, ' + client.slice(3) + ', DIRECT, f08c47fec0942fa0\n');
      return;
    }
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
    const file = resolve(root, relative);
    const allowed = relative === 'index.html' || relative === 'postgame-ad.html' ||
      relative.startsWith('assets/') || relative.startsWith('src/');
    if (!allowed || !file.startsWith(resolve(root) + sep) || relative.split('/').some(p => p.startsWith('.')) ||
        !types[extname(file)] || !(await stat(file)).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {'Content-Type':types[extname(file)], 'Cache-Control':relative.startsWith('assets/') ? 'public, max-age=86400' : 'no-cache'});
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
});
server.listen(port, '0.0.0.0', () => console.log(`Brinewick is ready at http://localhost:${server.address().port}`));
