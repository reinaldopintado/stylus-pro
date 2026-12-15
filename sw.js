const CACHE = 'stylus-v29';
const SHELL = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // guarda só o próprio app e as letras; dados do Google Drive vêm sempre direto da internet
  const u = new URL(e.request.url);
  if (u.origin !== self.location.origin && !/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) return;
  if (u.pathname.endsWith('/cancelados.json')) return; // códigos cancelados: sempre a lista atual
  // link com o nome da barbearia (/barbearia-do-ze): abre o próprio app, também sem internet
  let req = e.request;
  if (req.mode === 'navigate' && u.origin === self.location.origin) {
    const base = new URL('./', self.location).pathname, nome = u.pathname.slice(base.length);
    if (/^[^/.]+\/+$/.test(nome)) return e.respondWith(Response.redirect(base + nome.replace(/\/+$/, '') + u.search, 302));
    if (/^[^/.]+$/.test(nome)) req = new Request(base);
  }
  e.respondWith(
    caches.match(req).then(hit => {
      const net = fetch(req).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
