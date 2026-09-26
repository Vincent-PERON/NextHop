import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // Même origine que l'UI : cookies de session SameSite=Strict + CSRF fonctionnent sans CORS.
    proxy: { '/api': { target: 'http://localhost:3333', changeOrigin: false } },
  },
})
