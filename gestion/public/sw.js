const CACHE = "cyber-gestion-shell-v8";
const SHELL = ["/", "/manifest.webmanifest", "/icon.svg", "/brand-logo.svg"];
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

  // Les ressources compilées par Vite ont des noms hachés et peuvent être
  // servies depuis le cache dès la deuxième ouverture de l'application.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      const network = fetch(request).then((response) => {
        if (response && response.ok && response.type === "basic") {
          cache.put(request, response.clone()).catch(() => undefined);
        }
        return response;
      });
      if (cached) {
        event.waitUntil(network.then(() => undefined).catch(() => undefined));
        return cached;
      }
      try { return await network; }
      catch { return Response.error(); }
    })());
    return;
  }

  event.respondWith(fetch(request).then((response) => {
    if (response && response.ok && response.type === "basic") {
      caches.open(CACHE).then((cache) => cache.put(request, response.clone())).catch(() => undefined);
    }
    return response;
  }).catch(() => caches.match(request).then((cached) => cached || caches.match("/"))));
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }
  const title = payload.title || "CYBER";
  const options = {
    body: payload.body || "Vous avez une nouvelle notification.",
    icon: "/icon.svg",
    badge: "/icon.svg",
    tag: payload.tag || payload.notificationId || "cyber-notification",
    renotify: true,
    data: { url: payload.url || "/" },
  };
  const tasks = [self.registration.showNotification(title, options)];
  const count = Number(payload.badgeCount || 0);
  if (count > 0 && self.registration.setAppBadge) {
    tasks.push(self.registration.setAppBadge(count));
  } else if (count === 0 && self.registration.clearAppBadge) {
    tasks.push(self.registration.clearAppBadge());
  }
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
