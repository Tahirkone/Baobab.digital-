// NEXO PWA — privilégier les fichiers en ligne et garder le cache comme secours hors connexion.
const CACHE_PREFIX = "cyber-client-";
const CACHE = CACHE_PREFIX + "shell-v49";
const IMAGE_CACHE = CACHE_PREFIX + "images-v1";
const SHELL = ["/", "/manifest.webmanifest", "/icon.svg", "/nexo-icon.svg", "/brand-logo.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch((error) => console.warn("NEXO offline shell cache skipped:", error))
  );
  // Active immédiatement la nouvelle version du service worker.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE && key !== IMAGE_CACHE)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch { payload = { body: event.data ? event.data.text() : "" }; }
  const title = payload.title || "NEXO";
  const options = {
    body: payload.body || "Vous avez une nouvelle activité sur NEXO.",
    icon: "/nexo-icon.svg",
    badge: "/nexo-icon.svg",
    tag: payload.tag || payload.notificationId || "nexo-notification",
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
  if (request.method !== "GET") return;

  // Images distantes publiques : garder une copie après le premier affichage.
  if (request.destination === "image" && url.origin !== self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(IMAGE_CACHE);
      try {
        const response = await fetch(request);
        if (response && (response.ok || response.type === "opaque")) {
          try { await cache.put(request, response.clone()); } catch { /* Cache facultatif */ }
        }
        return response;
      } catch {
        return (await cache.match(request)) || Response.error();
      }
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;

  // Les API et le fichier de version ne doivent jamais être servis depuis le cache PWA.
  if (url.pathname === "/version.json" || url.pathname.startsWith("/supabase/") ||
      url.pathname.startsWith("/rest/") || url.pathname.startsWith("/auth/") ||
      url.pathname.startsWith("/storage/")) return;

  // JS/CSS et autres ressources : réseau d'abord pour récupérer chaque déploiement.
  // Le cache n'est utilisé qu'en cas d'absence de réseau.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith((async () => {
      // Ne jamais bloquer le chargement d'un fichier sur une écriture du cache.
      // Safari/iOS peut refuser cache.put (quota, stockage temporaire ou mémoire).
      try {
        const response = await fetch(request, { cache: "no-store" });
        if (response && response.ok) {
          try {
            const cache = await caches.open(CACHE);
            await cache.put(request, response.clone());
          } catch (cacheError) {
            console.warn("NEXO asset cache skipped:", url.pathname, cacheError);
          }
          return response;
        }
        try {
          const cache = await caches.open(CACHE);
          const fallback = await cache.match(request);
          return fallback || response;
        } catch {
          return response || Response.error();
        }
      } catch (networkError) {
        try {
          const cache = await caches.open(CACHE);
          const fallback = await cache.match(request);
          return fallback || Response.error();
        } catch {
          return Response.error();
        }
      }
    })());
    return;
  }

  // Pages : réseau d'abord ; ancienne page uniquement si l'appareil est hors ligne.
  event.respondWith((async () => {
    try {
      const response = await fetch(request, { cache: "no-store" });
      if (response && response.ok && response.type === "basic") {
        const cache = await caches.open(CACHE);
        cache.put(request, response.clone()).catch(() => undefined);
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
