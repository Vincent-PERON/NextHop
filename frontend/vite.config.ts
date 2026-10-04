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
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // Même origine que l'UI : cookies de session SameSite=Strict + CSRF fonctionnent sans CORS.
    proxy: { '/api': { target: 'http://localhost:3333', changeOrigin: false } },
  },
})
