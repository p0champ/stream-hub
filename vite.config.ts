import { defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage } from 'node:http';
import { exactLinks } from './api/links';
import { proxyTmdb } from './api/tmdb';

// Serves the /api routes locally the same way the Vercel functions do in production.
function serve(handler: (url: URL) => Promise<Response>): Connect.NextHandleFunction {
  return async (req, res) => {
    const original = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '/';
    const response = await handler(new URL(original, 'http://localhost'));
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  };
}

const tmdbMiddleware = serve((url) => proxyTmdb(url, process.env.TMDB_TOKEN));
const linksMiddleware = serve(exactLinks);

function tmdbDevProxy(): Plugin {
  return {
    name: 'tmdb-dev-proxy',
    configureServer(server) {
      server.middlewares.use('/api/tmdb', tmdbMiddleware);
      server.middlewares.use('/api/links', linksMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/tmdb', tmdbMiddleware);
      server.middlewares.use('/api/links', linksMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), tmdbDevProxy()],
});
