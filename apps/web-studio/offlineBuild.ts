import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

async function filesUnder(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => {
    const path = resolve(root, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  }))).flat();
}

export function offlineStudio(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'vigil-offline-studio',
    apply: 'build',
    configResolved(resolved) { config = resolved; },
    transformIndexHtml() {
      return [{
        tag: 'script', attrs: { defer: true, src: './register-offline.js' }, injectTo: 'head',
      }];
    },
    async closeBundle() {
      const root = resolve(config.root, config.build.outDir);
      const entries = (await filesUnder(root)).map(path => relative(root, path).split(sep).join('/'))
        .filter(name => name !== 'sw.js' && name !== 'samples/xianxia_swordsman.glb').sort();
      const hash = createHash('sha256');
      for (const name of entries) hash.update(name).update(await readFile(resolve(root, name)));
      const cache = 'vigil-studio-' + hash.digest('hex').slice(0, 20);
      const script = [
        'const cacheName = ' + JSON.stringify(cache) + ';',
        'const assets = ' + JSON.stringify(entries.map(name => './' + name)) + ';',
        `const urls = new Set(assets.map(name => new URL(name, self.registration.scope).href));
self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll(assets.map(name => new Request(new URL(name, self.registration.scope), {cache:'reload'})));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys())
      if (name.startsWith('vigil-studio-') && name !== cacheName) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const key = request.mode === 'navigate' && new URL(request.url).pathname === new URL(self.registration.scope).pathname ? new URL('./index.html', self.registration.scope).href : request.url;
  if (!urls.has(key)) return;
  event.respondWith((async () => {
    const cached = await (await caches.open(cacheName)).match(key);
    return cached || fetch(request);
  })());
});`
      ];
      await writeFile(resolve(root, 'sw.js'), script.join('\n'));
    },
  };
}
