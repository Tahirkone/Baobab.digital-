// The app icon is the exact uploaded CYBER logo image: /icon.jpg
// App icon uses the exact uploaded logo image at /icon.jpg.
const CACHE_PREFIX = "cyber-client-";
const CACHE = CACHE_PREFIX + "shell-v44";
const SHELL = ["/", "/manifest.webmanifest", "/icon.svg", "/cyber-logo.png", "/brand-logo.svg"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).catch((error) => console.warn("CYBER offline shell cache skipped:", error)));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE).map((key) => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch { payload = { body: event.data ? event.data.text() : "" }; }
  const title = payload.title || "CYBER CLIENT";
  const options = {
    body: payload.body || "Vous avez une nouvelle activité sur CYBER.",
    icon: "/cyber-logo.png",
    badge: "/cyber-logo.png",
    tag: payload.tag || payload.notificationId || "cyber-notification",
    renotify: true,
    data: { url: payload.url || "/" },
  };
  const tasks = [self.registration.showNotification(title, options)];
  const count = Number(payload.badgeCount || 0);
  if (count > 0 && self.registration.setAppBadge) tasks.push(self.registration.setAppBadge(count));
  else if (count === 0 && self.registration.clearAppBadge) tasks.push(self.registration.clearAppBadge());
  event.waitUntil(Promise.all(tasks));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      if ("navigate" in client) await client.navigate(target);
      await client.focus();
      return;
    }
    await self.clients.openWindow(target);
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname === "/version.json" || url.pathname.startsWith("/rest/") || url.pathname.startsWith("/auth/") || url.pathname.startsWith("/storage/")) return;
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response && response.ok && response.type === "basic") cache.put(request, response.clone()).catch(() => undefined);
        return response;
      } catch { return Response.error(); }
    })());
    return;
  }
  event.respondWith((async () => {
    // Navigation réseau d'abord : une nouvelle version est affichée dès que
    // la connexion fonctionne. Le cache reste le secours en mode hors ligne.
    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === "basic") {
        caches.open(CACHE).then((cache) => cache.put(request, response.clone())).catch(() => undefined);
      }
      return response;
    } catch {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === "navigate") return (await caches.match("/")) || Response.error();
      return Response.error();
    }
  })());
});
