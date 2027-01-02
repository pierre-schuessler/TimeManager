const CACHE_NAME = "time-manager-shell-v117";
const APP_SHELL = [
  "./",
  "./index.html",
  "./offline.html",
  "./legal.html",
  "./style.css",
  "./themes.css",
  "./timerWorker.js",
  "./ding.mp3",
  "./ring.mp3",
  "./manifest.webmanifest",
  "./icons/time-manager-192.png",
  "./icons/time-manager-512.png",
  "./icons/apple-touch-icon.png",
  "./src/main.js",
  "./src/audio.js",
  "./src/progress-morph.js",
  "./src/timer.js",
  "./src/core/agenda.js",
  "./src/core/dates.js",
  "./src/core/duration.js",
  "./src/core/events.js",
  "./src/core/objectives.js",
  "./src/core/friends.js",
  "./src/core/qr.js",
  "./src/core/stats.js",
  "./src/core/tasks.js",
  "./src/core/timer-math.js",
  "./src/core/sha256.js",
  "./src/core/theme.js",
  "./src/core/settings.js",
  "./src/debug-config.js",
  "./src/io/auth.js",
  "./src/io/firebase.js",
  "./src/io/firebase-backend.js",
  "./src/io/friends.js",
  "./src/io/local-backend.js",
  "./src/io/objectives.js",
  "./src/io/store.js",
  "./src/io/theme.js",
  "./src/ui/agenda.js",
  "./src/ui/auth-modals.js",
  "./src/ui/context.js",
  "./src/ui/debug.js",
  "./src/ui/focused.js",
  "./src/ui/friends.js",
  "./src/ui/header.js",
  "./src/ui/help.js",
  "./src/ui/inputs.js",
  "./src/ui/legal.js",
  "./src/ui/modal.js",
  "./src/ui/objectives.js",
  "./src/ui/scales.js",
  "./src/ui/statistics.js",
  "./src/ui/tasks.js",
  "./src/ui/theme.js",
  "./src/ui/whats-new.js"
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

function revalidatedRequest(request) {
  // Navigation requests cannot be re-created; all other same-origin GETs
  // bypass the browser HTTP cache so a reload picks up the newest modules.
  if (request.mode === "navigate") return request;
  try {
    return new Request(request, { cache: "no-store" });
  } catch {
    return request;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);

  if (request.method !== "GET" || requestUrl.origin !== self.location.origin) return;

  event.respondWith(
    fetch(revalidatedRequest(request)).catch(async (networkError) => {
      const cachedResponse = await caches.match(request);
      if (cachedResponse) return cachedResponse;

      if (request.mode === "navigate") {
        const offlineResponse = await caches.match(OFFLINE_URL);
        if (offlineResponse) return offlineResponse;
      }

      throw networkError;
    })
  );
});
