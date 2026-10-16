import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  // Aucune sourcemap en production : elles redonneraient le code source d'origine à quiconque ouvre les outils du navigateur.
  build: { sourcemap: false },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // Même origine que l'UI : cookies de session SameSite=Strict + CSRF fonctionnent sans CORS.
    // API_PROXY_TARGET : l'API de l'environnement Docker de test (docker-compose.dev.yml) ; par défaut, celle de l'hôte.
    proxy: { '/api': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:3333', changeOrigin: false } },
    // Dans Docker (montage de l'hôte), les événements de fichiers ne sont pas toujours transmis : repli sur l'interrogation.
    watch: process.env.VITE_USE_POLLING ? { usePolling: true, interval: 300 } : undefined,
  },
})
