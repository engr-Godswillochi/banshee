import { readdirSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';

/**
 * Emits sw.js with the exact list of built files, so the first visit caches the whole app
 * and Banshee keeps working with no connection at all.
 */
function offline(): Plugin {
  return {
    name: 'banshee-offline',
    apply: 'build',
    generateBundle(_options, bundle) {
      const publicFiles = readdirSync('public', { recursive: true, withFileTypes: true })
        .filter((d) => d.isFile())
        .map((d) => `${d.parentPath.replace(/^public\/?/, '')}${d.parentPath === 'public' ? '' : '/'}${d.name}`);
      const files = ['./', ...Object.keys(bundle).filter((f) => !f.endsWith('.map')), ...publicFiles];
      const version = Date.now().toString(36);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `// Generated at build time by vite.config.ts.
const CACHE = 'banshee-${version}';
const FILES = ${JSON.stringify(files, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  // Pages: network first so updates arrive, cache when offline. Assets: cache first.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(request, { ignoreSearch: true }).then((hit) => hit || caches.match('./app.html')),
      ),
    );
    return;
  }
  event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
});
`,
      });
    },
  };
}

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    // The landing page at the root, the app itself at app.html.
    rollupOptions: { input: { index: 'index.html', app: 'app.html' } },
  },
  plugins: [offline()],
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 60_000,
  },
});
