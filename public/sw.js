/* 居鑑 PWA Service Worker：保留最新線上資料，同時加速重複開啟與提供離線提示。 */
const CACHE_NAME = "jujian-pwa-v4";
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/hg-icon-192.png",
  "/hg-icon-512.png",
  "/hg-apple-touch-icon.png",
  "/hg-apple-touch-icon-dark.png",
];

const OFFLINE_HTML = `<!doctype html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>居鑑｜目前離線</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #f6f7f9; color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", sans-serif; }
  main { max-width: 360px; padding: 28px 24px; border-radius: 16px; background: #ffffff; box-shadow: 0 8px 24px rgba(15, 23, 42, .08); text-align: center; }
  h1 { margin: 0 0 10px; font-size: 20px; }
  p { margin: 0 0 18px; color: #475569; font-size: 14px; line-height: 1.6; }
  button { padding: 10px 18px; border: 0; border-radius: 10px; background: #0f172a; color: #ffffff; font-size: 14px; font-weight: 700; cursor: pointer; }
  @media (prefers-color-scheme: dark) {
    body { background: #0b0b0b; color: #f8fafc; }
    main { background: #16181d; }
    p { color: #cbd5e1; }
    button { background: #f8fafc; color: #0f172a; }
  }
</style>
</head>
<body>
  <main>
    <h1>目前沒有網路連線</h1>
    <p>居鑑需要網路載入最新的建案實價登錄與地圖圖磚，請連上網路後再試一次。</p>
    <button type="button" onclick="location.reload()">重新載入</button>
  </main>
</body>
</html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("jujian-pwa-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          return new Response(OFFLINE_HTML, {
            status: 503,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }),
    );
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/data/") ||
    PRECACHE_URLS.includes(url.pathname);

  if (!isStaticAsset) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      const networkFetch = fetch(request)
        .then((response) => {
          if (response.ok) {
            cache.put(request, response.clone()).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    }),
  );
});
