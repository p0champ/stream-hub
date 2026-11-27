import { defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage } from 'node:http';
import { proxyTmdb } from './api/tmdb';

// Serves /api/tmdb locally the same way the Vercel function does in production.
const tmdbMiddleware: Connect.NextHandleFunction = async (req, res) => {
  const original = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '/';
  const response = await proxyTmdb(new URL(original, 'http://localhost'), process.env.TMDB_TOKEN);
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.end(Buffer.from(await response.arrayBuffer()));
};

function tmdbDevProxy(): Plugin {
  return {
    name: 'tmdb-dev-proxy',
    configureServer(server) {
      server.middlewares.use('/api/tmdb', tmdbMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/tmdb', tmdbMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), tmdbDevProxy()],
});
