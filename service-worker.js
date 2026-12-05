const CACHE_NAME = "time-manager-shell-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./offline.html",
  "./style.css",
  "./script.js",
  "./timerWorker.js",
  "./ding.mp3",
  "./ring.mp3",
  "./manifest.webmanifest",
  "./icons/time-manager-192.png",
  "./icons/time-manager-512.png",
  "./icons/apple-touch-icon.png"
];
const OFFLINE_URL = new URL("./offline.html", self.registration.scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith("time-manager-shell-") && cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);

  if (request.method !== "GET" || requestUrl.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (
        await caches.match(request) ||
        await caches.match(OFFLINE_URL)
      ))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => cachedResponse || fetch(request))
  );
});
