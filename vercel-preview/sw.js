// Static-shell-only Service Worker for the Ascend Preview PWA.
// Strictly caches public UI shell assets and self-hosted fonts on the same origin.
// Never caches API calls, user input, or any cross-origin resource.
const CACHE_NAME = "ascend-preview-shell-v1";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/embed.html",
  "/showcase.html",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
  "/assets/app.js",
  "/assets/app.css",
  "/assets/showcase.js",
  "/assets/showcase.css",
  "/fonts/cormorant-garamond-latin-500-italic.woff2",
  "/fonts/cormorant-garamond-latin-500-normal.woff2",
  "/fonts/cormorant-garamond-latin-600-normal.woff2",
  "/fonts/cormorant-garamond-latin-700-normal.woff2",
  "/fonts/jetbrains-mono-latin-500-normal.woff2",
  "/fonts/jetbrains-mono-latin-600-normal.woff2",
  "/fonts/plus-jakarta-sans-latin-400-normal.woff2",
  "/fonts/plus-jakarta-sans-latin-500-normal.woff2",
  "/fonts/plus-jakarta-sans-latin-600-normal.woff2",
  "/fonts/plus-jakarta-sans-latin-700-normal.woff2",
  "/fonts/plus-jakarta-sans-latin-800-normal.woff2"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!STATIC_ASSETS.includes(url.pathname)) return;

  event.respondWith(
    caches.match(url.pathname).then((cached) => cached || fetch(req)),
  );
});
