// CYBER GESTION uses the shared official CYBER icon.
const BUILD_ID = "__CYBER_BUILD_ID__";
const CACHE = "cyber-gestion-shell-" + BUILD_ID;
const SHELL = ["/", "/manifest.webmanifest", "/icon.svg", "/cyber-logo.png", "/brand-logo.svg"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("cyber-gestion-shell-") && key !== CACHE).map((key) => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/rest/") || url.pathname.startsWith("/auth/") || url.pathname.startsWith("/storage/")) return;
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
  event.respondWith(fetch(request).then((response) => {
    if (response && response.ok && response.type === "basic") caches.open(CACHE).then((cache) => cache.put(request, response.clone())).catch(() => undefined);
    return response;
  }).catch(() => caches.match(request).then((cached) => cached || caches.match("/"))));
});
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch { payload = { body: event.data ? event.data.text() : "" }; }
  const title = payload.title || "CYBER";
  const options = { body: payload.body || "Vous avez une nouvelle notification.", icon: "/cyber-logo.png", badge: "/cyber-logo.png", tag: payload.tag || payload.notificationId || "cyber-notification", renotify: true, data: { url: payload.url || "/" } };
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
      client.postMessage({ type: "CYBER_OPEN_NOTIFICATIONS" });
      await client.focus();
      return;
    }
    const openTarget = new URL(target);
    openTarget.searchParams.set("openNotifications", "1");
    await self.clients.openWindow(openTarget.href);
  })());
});
