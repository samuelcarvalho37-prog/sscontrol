import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

function healthIdentity(env: Record<string, string>) {
  return {
    name: 'vorqix-production-health',
    configureServer(server: import('vite').ViteDevServer) {
      server.middlewares.use('/health', (_request, response) => {
        response.statusCode = 200
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'no-store')
        response.end(JSON.stringify({
          service: 'vorqix-production',
          name: 'VORQIX Produção',
          port: server.config.server.port,
          environment: env.APP_ENVIRONMENT ?? 'DEVELOPMENT',
          tenant: env.VITE_DEV_TENANT_SLUG ?? 'multi-tenant',
          version: env.VITE_FRONTEND_VERSION ?? 'unknown',
          api_url: env.VITE_API_BASE_URL ?? '',
        }))
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '..', '')
  return {
    envDir: '..',
    plugins: [react(), healthIdentity(env)],
    server: {
      port: Number(env.VORQIX_PRODUCTION_PORT ?? 5183),
      host: '127.0.0.1',
      strictPort: true,
      fs: { allow: [fileURLToPath(new URL('../', import.meta.url))] },
      proxy: {
        '/api': {
          target: env.VITE_API_BASE_URL ?? env.VORQIX_API_URL ?? 'http://127.0.0.1:3333',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  }
})
