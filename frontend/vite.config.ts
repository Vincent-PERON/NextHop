import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    vue(),
    tailwindcss(),
    // Précache l'app shell (JS/CSS/HTML/icônes) pour un démarrage hors-ligne (ronde des baies).
    // Ne fait JAMAIS de runtime-caching sur /api : les données métier passent explicitement par
    // IndexedDB (voir @/offline), pour garder un contrôle total et prévisible de la synchronisation.
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false, // on garde le manifest.webmanifest statique existant tel quel
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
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
