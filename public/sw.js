/* Memento service worker: app shell cache, web push, notification actions. */
const CACHE = "memento-v2";
const SHELL = ["/", "/inbox", "/home", "/vault", "/icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Pages: network first, fall back to the cached shell so the app opens offline
// (captures typed offline are queued in localStorage and synced later).
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  if (req.url.includes("/api/")) return;
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("/"))),
    );
    return;
  }
  if (req.url.includes("/_next/static/") || req.url.includes("/icons/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            const copy = res.clone();
            if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy));
            return res;
          }),
      ),
    );
  }
});

self.addEventListener("push", (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { title: e.data ? e.data.text() : "Memento" };
  }
  const opts = {
    body: data.body || "",
    tag: data.tag,
    renotify: !!data.tag,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: data.url || "/", itemId: data.itemId || null },
    actions: data.actions || [],
    vibrate: [80, 40, 80],
  };
  e.waitUntil(self.registration.showNotification(data.title || "Memento", opts));
});

self.addEventListener("notificationclick", (e) => {
  const n = e.notification;
  const { url, itemId } = n.data || {};
  n.close();
  if (itemId && (e.action === "done" || e.action === "snooze")) {
    // If it can't be sent, say so (a silent failure looks finished but isn't).
    const failed = () =>
      self.registration.showNotification(n.title, { body: `Couldn't ${e.action === "done" ? "mark it done" : "snooze it"}. Tap to open.`, icon: "/icons/icon-192.png", data: { url: "/" }, actions: [] });
    e.waitUntil(
      fetch(`/api/items/${itemId}/${e.action}`, { method: "POST", credentials: "include" }).then((r) => (r.ok || r.status === 404 ? undefined : failed()), failed),
    );
    return;
  }
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ("focus" in w) {
          w.navigate(url || "/");
          return w.focus();
        }
      }
      return self.clients.openWindow(url || "/");
    }),
  );
});
