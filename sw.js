/* Atelanira, fonctionnement hors connexion. © 2026 LEROY Aurélien. Tous droits réservés.
   À chaque mise à jour des fichiers, augmente VERSION : les appareils installés prendront la nouvelle version. */
const VERSION = 'atelanira-1', SHARE = 'atelanira-partage';
const BASE = ['./', 'manifest.json', 'icons/icon-192.png', 'lib/lexend.woff2', 'lib/tf.min.js', 'lib/model.js', 'lib/jspdf.umd.min.js'];
// L'isolateur de chant (25 Mo) n'est gardé qu'après sa première utilisation.

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(BASE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('atelanira-') && n !== VERSION && n !== SHARE).map(n => caches.delete(n)))).then(() => self.clients.claim())));

async function receive(req) {  // « Partager vers Atelanira » depuis une autre application
  const f = (await req.formData()).get('son');
  if (f) await (await caches.open(SHARE)).put('son', new Response(f, { headers: { 'Content-Type': f.type || 'audio/mp4', 'X-Nom': encodeURIComponent(f.name || '') } }));
  return Response.redirect('./?partage', 303);
}
async function page(req) {  // la page : réseau d'abord, copie locale hors connexion
  const c = await caches.open(VERSION);
  try { const r = await fetch(req); if (r.ok) c.put('./', r.clone()); return r; } catch { return await c.match('./') || Response.error(); }
}
async function asset(req) {  // le reste : copie locale d'abord
  const c = await caches.open(VERSION), hit = await c.match(req, { ignoreSearch: true }); if (hit) return hit;
  const r = await fetch(req); if (r.status === 200) c.put(req, r.clone()).catch(() => {}); return r;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname.endsWith('/partage')) e.respondWith(receive(e.request));
  else if (e.request.method === 'GET') e.respondWith(e.request.mode === 'navigate' ? page(e.request) : asset(e.request));
});
