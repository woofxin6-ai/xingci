/* 星慈・關係經營管理中心 — 經營後台 service worker（由 build/build_deploy.py 產生）
 * 外殼（頁面、程式、樣式、字型、圖示）預先快取；同網站的請求採「網路優先、離線時用快取」，更新後自動換新版。
 * 資料一律經網路：Apps Script（script.google.com）與 Google 登入等外部請求不攔截、不快取。 */
var VERSION = 'xc-desk-b4ef1feb6e';
var SHELL = ["./", "./index.html", "./manifest.webmanifest", "../config.js", "../core/data.js", "../core/pricing.js", "../core/store.js", "../core/blobs.js", "../core/ui.js", "../core/line-preview.js", "../core/photos.js", "../core/gas.js", "../core/ui.css", "../assets/icons/icon-32.png", "../assets/icons/icon-180.png", "../assets/icons/icon-192.png", "../assets/icons/icon-512.png", "../assets/icons/icon-maskable-512.png", "../assets/img/logo-mark.png", "../assets/img/logo-mark-sm.png", "../assets/img/logo-wordmark.png", "./desk.css", "./img/logo-light.png", "./js/app.js", "./js/flows.js", "./js/kit.js", "./js/pages-msg.js", "./js/pages-ops.js", "./js/pages-people.js", "./js/pages-perf.js", "./js/pages-settings.js"];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('xc-desk-') === 0 && k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  /* 商品照片與字型：內容固定，先用快取（第一次使用時存入） */
  if (/\/assets\/(products|fonts)\//.test(url.pathname)) {
    e.respondWith(caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) { if (res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); } return res; });
    }));
    return;
  }
  e.respondWith(fetch(req).then(function (res) {
    if (res.ok && res.type === 'basic') { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('./index.html');
      return new Response('', { status: 504, statusText: 'offline' });
    });
  }));
});
