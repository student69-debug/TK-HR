/* TK HR service worker (17 Dec 2026, user: "อยากทำเป็น PWA"). Copied from Student Life sw.js (commit 6e5f3ae) with TK HR names.
   Scope = /TK-HR/ only (Student Life's worker lives at its own path; the two never touch each other's pages or caches).
   - Web Push: a message carries no personal data: title, body, the page to open (a #/ route of TK HR), a tag that replaces an older note.
   - App badge: one number in Cache Storage 'hr-badge' (+1 per notification; the open page sets it to the bell's count).
   - Program files with a ?v= stamp (js / css / pictures) are kept in 'hr-static' and served from there; never index.html, never Supabase,
     never any data. A new stamp = a new address = downloaded once; the older copy of that file is deleted. */
const BADGE = 'hr-badge';
async function getBadge() { try { const r = await (await caches.open(BADGE)).match('/n'); return r ? Number(await r.text()) || 0 : 0; } catch (x) { return 0; } }
async function setBadge(n) {
  n = Math.max(0, Math.min(999, Number(n) || 0));
  try { await (await caches.open(BADGE)).put('/n', new Response(String(n))); } catch (x) { /* number only */ }
  try { if (self.navigator.setAppBadge) { if (n) await self.navigator.setAppBadge(n); else await self.navigator.clearAppBadge(); } } catch (x) { /* not supported */ }
}
const STATIC = 'hr-static';
const FILE = /\.(js|css|png|webp|jpg|jpeg|svg|ico|webmanifest)$/;
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || /^(localhost|127\.0\.0\.1)$/.test(self.location.hostname)) return; // development / tests: files change without a new stamp
  const u = new URL(r.url);
  if (u.origin !== self.location.origin || !u.pathname.startsWith(new URL(self.registration.scope).pathname) || !u.searchParams.get('v') || !FILE.test(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(STATIC);
    const hit = await c.match(r);
    if (hit) return hit;
    const res = await fetch(r);
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      e.waitUntil((async () => {
        await c.put(r, copy);
        for (const k of await c.keys()) { const ku = new URL(k.url); if (ku.pathname === u.pathname && ku.search !== u.search) await c.delete(k); }
      })().catch(() => {}));
    }
    return res;
  })().catch(() => fetch(r))); // no Cache Storage (private mode, full disk): plain network
});
self.addEventListener('message', (e) => { if (e.data && typeof e.data.badge === 'number') e.waitUntil(setBadge(e.data.badge)); });
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  const url = typeof d.url === 'string' && /^#\//.test(d.url) ? d.url : '#/';
  e.waitUntil(Promise.all([self.registration.showNotification(d.title || 'TK HR', {
    body: d.body || '', icon: 'img/icon-192.png?v=20261223b', badge: 'img/favicon.png', lang: 'th',
    tag: d.tag || undefined, renotify: !!d.tag, data: { url },
  }), getBadge().then((n) => setBadge(n + 1))]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.url) || '#/';
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = wins.find((c) => c.url.startsWith(self.registration.scope));
    if (open) { open.postMessage({ go: hash }); return open.focus(); }
    return self.clients.openWindow(self.registration.scope + hash);
  })());
});
