import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// SECURITY GUARD: Vite inlines every VITE_* variable into the public browser bundle.
// Refuse to build if a secret-looking variable is exposed that way (e.g. VITE_GEMINI_API_KEY).
function assertNoClientExposedSecrets(mode: string) {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const offenders = Object.keys(env).filter(
    (k) => /(API_?KEY|SECRET|PRIVATE|TOKEN|PASSWORD)/i.test(k) && String(env[k] || '').trim().length > 0
  );
  if (offenders.length > 0) {
    throw new Error(
      `[Nexvora security] Refusing to build: ${offenders.join(', ')} would be exposed in the public browser bundle. ` +
        'Remove the VITE_ prefix and keep secrets server-side only (e.g. GEMINI_API_KEY), then ROTATE the exposed key.'
    );
  }
}

export default defineConfig(({ mode }) => {
  assertNoClientExposedSecrets(mode);
  return {
    plugins: [
      react(), 
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['apple-touch-icon.png'],
        manifest: {
          id: '/',
          name: 'NEXVORA — Business Operating System',
          short_name: 'NEXVORA',
          description: 'AI-powered business operating system for Indian businesses.',
          orientation: 'portrait-primary',
          categories: ['business', 'finance', 'productivity'],
          theme_color: '#090d16',
          background_color: '#090d16',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          // Never serve the app shell for API, Firebase auth handler or static legal pages.
          navigateFallbackDenylist: [/^\/api\//, /^\/__\//, /^\/privacy/, /^\/delete-account/, /^\/\.well-known\//],
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve('.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'recharts',
        'motion',
      ],
    },
    server: {
      hmr: false,
      watch: {},
    },
    build: {
      sourcemap: false,
      // Vite 8 (Rolldown) uses its built-in Oxc minifier by default; no esbuild dependency needed.
      // Manual vendor chunking removed: the Rollup-style manualChunks hook is not guaranteed in Rolldown.
      chunkSizeWarningLimit: 2500,
    },
  };
});
