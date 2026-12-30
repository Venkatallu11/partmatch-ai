// Local server: `npm run dev`, then open http://localhost:3000
//
// Reads settings from .env if there is one. Without DATABASE_URL it keeps its
// data in .data/, and without search keys it shows sample offers. Rewrites and
// headers come from vercel.json, so pages behave the way they do in production.

import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

const { config } = await import('../server/config.js');
const { handleRequest } = await import('../server/app.js');

if (!config.databaseUrl) {
  const { useDriver } = await import('../server/db.js');
  const { localDatabase } = await import('./local-db.js');
  useDriver(localDatabase(process.env.LOCAL_DB ?? join(root, '.data')));
}
if (!config.searchReady) process.env.DEMO_MODE = '1';

const publicDir = join(root, 'public');
const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

// Supports the few pattern forms vercel.json uses: /a, /a/:id, /:page(x|y), /(.*)
const toRegex = (source) =>
  new RegExp(`^${source.replace(/:\w+\*/g, '.*').replace(/:\w+(\([^)]*\))/g, '$1').replace(/:\w+/g, '[^/]+')}$`);
const pageRewrites = vercel.rewrites
  .filter(({ source }) => !source.startsWith('/api'))
  .map(({ source, destination }) => ({ regex: toRegex(source), destination }));
const headerRules = vercel.headers.map(({ source, headers }) => ({ regex: toRegex(source), headers }));

function findFile(path) {
  const file = normalize(join(publicDir, path));
  return file.startsWith(publicDir + sep) && existsSync(file) && statSync(file).isFile() ? file : null;
}

function servePage(path, res) {
  const target = pageRewrites.find(({ regex }) => regex.test(path))?.destination;
  let file = findFile(path === '/' ? 'index.html' : path) ?? (target && findFile(target));
  if (!file) {
    res.statusCode = 404;
    file = findFile('404.html');
  }
  for (const { regex, headers } of headerRules) {
    // Local pages are plain http, so asking for https only would break them.
    if (regex.test(path)) for (const { key, value } of headers) if (key !== 'Strict-Transport-Security') res.setHeader(key, value);
  }
  if (!path.startsWith('/fonts/')) res.setHeader('cache-control', 'no-store');
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
  return pipeline(createReadStream(file), res);
}

async function serveApi(req, res) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  headers.set('x-real-ip', req.socket.remoteAddress ?? '127.0.0.1');
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const response = await handleRequest(
    new Request(new URL(req.url, `http://${req.headers.host}`), {
      method: req.method,
      headers,
      ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
    }),
  );
  res.statusCode = response.status;
  for (const [name, value] of response.headers) res.appendHeader(name, value);
  res.end(Buffer.from(await response.arrayBuffer()));
}

const port = Number(process.env.PORT) || 3000;
createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  Promise.resolve(pathname.startsWith('/api/') ? serveApi(req, res) : servePage(decodeURIComponent(pathname), res)).catch(
    (error) => {
      console.error(error);
      res.statusCode = 500;
      res.end();
    },
  );
}).listen(port, () => {
  console.log(`PartMatch AI on http://localhost:${port}`);
  if (config.demoMode) console.log('Showing sample offers. Add search keys to .env for live ones.');
});
