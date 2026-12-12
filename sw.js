// Tiradadi — service worker
// Tutta l'app vive nella cache del telefono e si apre SEMPRE da lì: senza rete, con rete
// lenta o con rete buona. Gli aggiornamenti arrivano solo cambiando VERSION: alla prima
// apertura online il telefono scarica la nuova versione completa e la usa dall'apertura dopo.
// >>> Aumenta VERSION a ogni modifica di qualunque file dell'app. <<<
const VERSION = 'v4';
const CACHE = 'tiradadi-' + VERSION;
const SCOPE = self.registration.scope; // es. https://mauroperrone.github.io/tiradadi/
const SHELL = new URL('index.html', SCOPE).href;
const ASSETS = [
  'index.html',
  'app.css',
  'app.js',
  'fonts/cinzel-700.woff2',
  'fonts/alegreya-sans-400.woff2',
  'fonts/alegreya-sans-700.woff2',
  'manifest.webmanifest',
  'favicon.png',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png'
].map((p) => new URL(p, SCOPE).href);

// Safari rifiuta una pagina presa dalla cache se era arrivata dopo un redirect:
// in quel caso salviamo una copia "pulita" della risposta.
async function clean(res) {
  if (!res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

// Scarica saltando la cache HTTP del browser e salva solo risposte complete e valide.
async function fetchAndStore(cache, url) {
  const res = await fetch(new Request(url, { cache: 'reload' }));
  if (!res.ok) throw new Error(url + ' -> HTTP ' + res.status);
  await cache.put(url, await clean(res));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(ASSETS.map((url) => fetchAndStore(cache, url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('tiradadi-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const OFFLINE_PAGE =
  '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Tiradadi</title></head>' +
  '<body style="margin:0;padding:32px 20px;background:#0d241e;color:#f0e8d5;font:17px/1.5 system-ui,sans-serif">' +
  '<h1 style="font-size:22px;color:#d4ab52">Tiradadi non è ancora salvato offline</h1>' +
  '<p>Aprilo una volta con una connessione buona (meglio Wi-Fi) e aspetta che in alto compaia «pronto offline».</p>' +
  '</body></html>';

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Solo i file dell'app: le chiamate ad Anthropic (importazione da foto) passano direttamente in rete.
  if (req.method !== 'GET' || !req.url.startsWith(SCOPE)) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(SHELL);
      if (cached) return cached;
      try {
        return await fetch(req);
      } catch (e) {
        return new Response(OFFLINE_PAGE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    return cached || fetch(req);
  })());
});
