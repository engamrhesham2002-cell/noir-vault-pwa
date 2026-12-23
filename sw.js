const CACHE = "noir-vault-pwa-v2";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./crypto.js",
  "./app.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  if (e.request.url.includes("api.github.com")) return;
  e.respondWith(caches.match(e.request).then((res) => res || fetch(e.request)));
});
