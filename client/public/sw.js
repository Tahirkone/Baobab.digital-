// The app icon is the exact uploaded CYBER logo image: /icon.jpg
// App icon uses the exact uploaded logo image at /icon.jpg.
const CACHE_PREFIX = "cyber-client-";
const CACHE = CACHE_PREFIX + "shell-v13";
const SHELL = ["/", "/manifest.webmanifest", "/app-icon.svg", "/brand-logo.svg"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).catch((error) => console.warn("CYBER offline shell cache skipped:", error)));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE).map((key) => caches.delete(key)))));
  self.clients.claim();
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
    const cached = await caches.match(request);
    if (request.mode === "navigate" && cached) {
      // Afficher immédiatement la dernière page connue, puis actualiser le cache en arrière-plan.
      fetch(request).then((response) => {
        if (response && response.ok && response.type === "basic") {
          caches.open(CACHE).then((cache) => cache.put(request, response.clone())).catch(() => undefined);
        }
      }).catch(() => undefined);
      return cached;
    }
    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === "basic") caches.open(CACHE).then((cache) => cache.put(request, response.clone())).catch(() => undefined);
      return response;
    } catch {
      if (cached) return cached;
      if (request.mode === "navigate") return (await caches.match("/")) || Response.error();
      return Response.error();
    }
  })());
});
