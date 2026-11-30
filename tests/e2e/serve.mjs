// Serves the built app (dist/) for the browser checks. Movie data and links are replayed from a saved copy
// (tests/e2e/api-cache.json.gz), so a slow or unreachable live site can't make the checks skip anything; requests not
// in it go to the live site's own API (which holds the TMDB token). RECORD=1 refreshes the saved copy.
// Household sync answers as an empty, working store, so nothing real is touched.
// Usage: node tests/e2e/serve.mjs [port=4300]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

const port = Number(process.argv[2] ?? 4300);
const dist = new URL('../../dist/', import.meta.url).pathname;
const LIVE = 'https://yggdrasil-gray.vercel.app';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const CACHE_FILE = new URL('./api-cache.json.gz', import.meta.url).pathname;
const RECORD = !!process.env.RECORD;
const cache = new Map(
  (() => {
    try {
      return RECORD ? [] : Object.entries(JSON.parse(gunzipSync(readFileSync(CACHE_FILE)).toString('utf8')));
    } catch {
      return [];
    }
  })(),
);
const save = () => writeFileSync(CACHE_FILE, gzipSync(JSON.stringify(Object.fromEntries([...cache].sort(([a], [b]) => a.localeCompare(b)))), { level: 9 }));

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/tmdb' || url.pathname === '/api/links') {
      let body = cache.get(req.url);
      if (!body) {
        const r = await fetch(LIVE + req.url);
        body = { status: r.status, text: await r.text() };
        if (r.ok) {
          cache.set(req.url, body);
          if (RECORD) save();
        }
      }
      res.writeHead(body.status, { 'content-type': 'application/json' });
      return res.end(body.text);
    }
    if (url.pathname === '/api/state') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(req.method === 'GET' ? '{"docs":{}}' : '{"ok":true}');
    }
    if (url.pathname.startsWith('/api/')) {
      res.writeHead(503, { 'content-type': 'application/json' });
      return res.end('{"error":"not set up in the checks"}');
    }
    const file = join(dist, url.pathname === '/' ? 'index.html' : url.pathname);
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      return res.end(data);
    } catch {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(await readFile(join(dist, 'index.html')));
    }
  } catch (e) {
    res.writeHead(502);
    res.end(String(e));
  }
}).listen(port, () => console.log(`serving dist on ${port}`));
