import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// ReEdit is a static, client-only application: there is no backend and no
// network dependency at runtime. All processing happens in the browser.
export default defineConfig(({ mode }) => {
  // Cloud previews get a fresh hostname per session. It arrives as the
  // standard additional-host env var, so only the current preview is allowed —
  // never a blanket wildcard.
  const env = loadEnv(mode, '.', '')
  const previewHosts = (env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean)

  return {
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      allowedHosts: ['localhost', '127.0.0.1', ...previewHosts],
    },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1600,
    },
  }
})
