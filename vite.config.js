import { defineConfig } from 'vite';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
}

// Service worker: cache-first for this app's own files, versioned by a hash of the build output.
// A new version installs in the background; the app shows an "update" banner and
// asks the waiting worker to take over (skipWaiting) when the user taps it.
function serviceWorker(version, files) {
  return `const CACHE = 'cafe-${version}';
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('cafe-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())
));
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreVary: true }).then((hit) => hit || fetch(e.request).catch((err) => {
      if (e.request.mode === 'navigate') return caches.match(new URL('./index.html', self.registration.scope));
      throw err;
    }))
  );
});
`;
}

export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'offline',
      closeBundle() {
        const files = walk('dist').filter((f) => !f.endsWith('/sw.js'));
        const version = createHash('sha256').update(files.map((f) => readFileSync(f)).join('')).digest('hex').slice(0, 12);
        writeFileSync('dist/sw.js', serviceWorker(version, files.map((f) => './' + f.slice(5))));
      },
    },
  ],
});
