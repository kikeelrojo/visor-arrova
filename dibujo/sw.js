"use strict";
/* sw.js · la app se abre también sin conexión. Siempre se pide primero a la red (nunca se queda en una versión vieja); la copia guardada solo se usa si no hay. */
const C = "dibujo", clave = u => { u = new URL(u); return u.origin + u.pathname.replace(/index\.html$/, ""); };
const guarda = async (u, r) => { if (r && r.ok && r.type === "basic") (await caches.open(C)).put(clave(u), r); };
self.addEventListener("install", ev => ev.waitUntil((async () => {
  self.skipWaiting(); const b = self.registration.scope, r = await fetch(b, {cache: "no-store"}), t = await r.clone().text(); await guarda(b, r);
  const l = [...t.matchAll(/(?:src|href)="([^"#]+)"/g)].map(m => m[1]).concat(["biblioteca.json", "../notas.json", "../lib/acad/acad-ts.min.js"]);
  await Promise.all(l.map(async x => { const u = new URL(x, b).href; if (new URL(u).origin === location.origin) try { await guarda(u, await fetch(u)); } catch (e) { /* se guardará al usarlo */ } }));
})()));
self.addEventListener("activate", ev => ev.waitUntil(self.clients.claim()));
self.addEventListener("fetch", ev => {
  const q = ev.request; if (q.method !== "GET" || new URL(q.url).origin !== location.origin) return;
  ev.respondWith((async () => { try { const r = await fetch(q); if (r.ok && r.type === "basic") ev.waitUntil(guarda(q.url, r.clone())); return r; } catch (e) { const r = await caches.match(clave(q.url)); if (r) return r; throw e; } })());
});
