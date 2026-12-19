/* Sprout 的 Service Worker
   只做一件事：把核心文件放进缓存，断网也能打开。
   改了文件记得把 CACHE_VERSION 加一，否则浏览器会继续用旧缓存。 */

  const CACHE_VERSION = "manman-v44";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./logic.js",
  "./app.js",
  "./manifest.json",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 所有同源资源都先走网络拿最新版本，断网时再回落到缓存。
  event.respondWith(
    fetch(request, { cache: "no-store" })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          const key = request.mode === "navigate" ? "./index.html" : request;
          caches.open(CACHE_VERSION).then((cache) => cache.put(key, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          if (request.mode === "navigate") {
            return caches
              .match("./index.html", { ignoreSearch: true })
              .then((fallback) => fallback || caches.match("./", { ignoreSearch: true }));
          }
          return cached;
        })
      )
  );
});
