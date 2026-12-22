import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      // globPatterns below already includes all public icons & manifest (avoids duplicate precache entries).
      includeAssets: [],
      manifest: {
        id: '/',
        name: 'Swiggy Swash',
        short_name: 'Swiggy Swash',
        description:
          'Concept prototype for pooled hostel-gate food deliveries at NIT Jamshedpur. Demo data only.',
        theme_color: '#ea580c',
        background_color: '#fbf4e9',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        // Cache ONLY static app-shell assets (vite-plugin-pwa auto-adds manifest & manifest icons).
        globPatterns: ['**/*.{js,css,html,svg}', 'apple-touch-icon.png'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /supabase\.co/],
        // NEVER cache Supabase or any network API responses.
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 1024 * 1024,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  server: {
    port: 5173,
    host: '127.0.0.1',
    watch: {
      ignored: ['**/reference/**'],
    },
    fs: {
      deny: ['reference'],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
