import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The browser only ever calls same-origin /api/*; Vite forwards it to FastAPI.
  // Override the backend address with VITE_API_PROXY_TARGET in frontend/.env.local.
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:8001'

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true, // Google sign-in only allows the registered origin (localhost:5173)
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
