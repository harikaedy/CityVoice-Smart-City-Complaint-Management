import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The browser only ever calls same-origin /api/*; Vite forwards it to FastAPI.
  // Override the backend address with VITE_API_PROXY_TARGET in frontend/.env.local.
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:8001'

  // Demo through a VS Code dev tunnel (https://<id>-5173.<region>.devtunnels.ms):
  // run with TUNNEL=1 so the HMR websocket goes through the tunnel's 443.
  const tunnel = process.env.TUNNEL === '1'

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      strictPort: true, // Google sign-in only allows the registered origins
      allowedHosts: ['.devtunnels.ms', 'localhost'],
      ...(tunnel ? { hmr: { clientPort: 443, protocol: 'wss' } } : {}),
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
