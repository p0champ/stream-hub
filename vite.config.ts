import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { handleState } from './api/state'

/** /api/state in development (in-memory), so syncing works locally like on Vercel. */
function api(): Plugin {
  const mount = (server: { middlewares: { use: (path: string, fn: any) => void } }) => {
    server.middlewares.use('/api/state', async (req: any, res: any) => {
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c)
      const request = new Request('http://local/api/state', {
        method: req.method,
        headers: { 'content-type': 'application/json' },
        body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
      })
      const r = await handleState(request)
      res.statusCode = r.status
      res.setHeader('content-type', 'application/json')
      res.end(await r.text())
    })
  }
  return { name: 'dt-api', configureServer: mount, configurePreviewServer: mount }
}

export default defineConfig({
  plugins: [react(), api()],
  server: { host: true },
})
