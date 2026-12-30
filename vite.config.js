import { createBrotliDecompress } from "node:zlib"
import { createReadStream, statSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { lanOnly } from './shared/lan-access.js'

function unityDataResponseHeaders() {
  const serveUnityData = (root) => (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return next()
    const pathname = new URL(req.url || '/', 'http://vite.local').pathname
    const types = new Map([
      ['/unity/Build/unity.data.br', 'application/octet-stream'],
      ['/unity/Build/unity.framework.js.br', 'application/javascript'],
      ['/unity/Build/unity.wasm.br', 'application/wasm'],
    ])
    if (!types.has(pathname)) return next()

    const file = resolve(root, pathname.slice(1))
    let stat
    try {
      stat = statSync(file)
      if (!stat.isFile()) return next()
    } catch {
      return next()
    }

    res.statusCode = 200
    const brotli = /\bbr\b/.test(req.headers['accept-encoding'] || '')
    res.setHeader('Content-Type', types.get(pathname))
    res.setHeader('Vary', 'Accept-Encoding')
    if (brotli) {
      res.setHeader('Content-Encoding', 'br')
      res.setHeader('Content-Length', String(stat.size))
    }
    res.setHeader('Cache-Control', 'no-cache')
    if (req.method === 'HEAD') return res.end()

    const stream = createReadStream(file)
    stream.on('error', next)
    if (brotli) stream.pipe(res)
    else stream.pipe(createBrotliDecompress()).on('error', next).pipe(res)
  }

  return {
    name: 'seatspace-unity-data-response-headers',
    configureServer(server) {
      server.middlewares.use((req, res, next) => lanOnly(req, res, next))
      server.middlewares.use(serveUnityData(server.config.publicDir))
    },
    configurePreviewServer(server) {
      const outputRoot = resolve(server.config.root, server.config.build.outDir)
      server.middlewares.use(serveUnityData(outputRoot))
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), unityDataResponseHeaders()],
  server: {
    host: '0.0.0.0',
    port: 5181,
    strictPort: true,
    // Watching Unity's generated package cache keeps directory handles open on
    // Windows and prevents Unity Package Manager from renaming packages.
    watch: {
      ignored: [
        '**/UnityVirtualLibrary',
        '**/UnityVirtualLibrary/**',
        '**/UnityVirtualLibraryBuildTemp',
        '**/UnityVirtualLibraryBuildTemp/**',
        '**/tmp/**',
        '**/dist/**',
      ],
    },
    proxy: {
      '/api': 'http://127.0.0.1:4000',
    },
  },
})
