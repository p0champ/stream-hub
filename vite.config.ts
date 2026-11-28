import { defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage } from 'node:http';
import { exactLinks } from './api/links';
import { proxyMotn } from './api/motn';
import { verifyTitle } from './api/verify';
import { handleState } from './api/state';
import { proxyTmdb } from './api/tmdb';

// Serves the /api routes locally the same way the Vercel functions do in production.
function serve(handler: (url: URL, request: Request) => Promise<Response>): Connect.NextHandleFunction {
  return async (req, res) => {
    const original = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '/';
    const url = new URL(original, 'http://localhost');
    let body: string | undefined;
    if (req.method === 'POST') {
      body = await new Promise<string>((resolve) => {
        let data = '';
        req.on('data', (c) => (data += c));
        req.on('end', () => resolve(data));
      });
    }
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (req.headers.authorization) headers.authorization = req.headers.authorization;
    const response = await handler(url, new Request(url, { method: req.method, body, headers }));
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  };
}

const tmdbMiddleware = serve((url) => proxyTmdb(url, process.env.TMDB_TOKEN));
const linksMiddleware = serve(exactLinks);
const verifyMiddleware = serve(verifyTitle);
const motnMiddleware = serve((url, request) => proxyMotn(url, request.headers.get('authorization')));
// Without Redis configured locally, sync uses an in-memory store.
process.env.YGG_STATE_MEMORY ??= '1';
const stateMiddleware = serve((_url, request) => handleState(request));

function tmdbDevProxy(): Plugin {
  return {
    name: 'tmdb-dev-proxy',
    configureServer(server) {
      server.middlewares.use('/api/tmdb', tmdbMiddleware);
      server.middlewares.use('/api/links', linksMiddleware);
      server.middlewares.use('/api/verify', verifyMiddleware);
      server.middlewares.use('/api/motn', motnMiddleware);
      server.middlewares.use('/api/state', stateMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/tmdb', tmdbMiddleware);
      server.middlewares.use('/api/links', linksMiddleware);
      server.middlewares.use('/api/verify', verifyMiddleware);
      server.middlewares.use('/api/motn', motnMiddleware);
      server.middlewares.use('/api/state', stateMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), tmdbDevProxy()],
});
