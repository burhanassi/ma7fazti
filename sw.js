// عامل الخدمة — يتيح فتح التطبيق دون إنترنت
const CACHE = "mahfazti-v2";

// ملفات واجهة التطبيق (مسارات نسبية لتعمل من مسار فرعي على GitHub Pages)
const SHELL = [
  "./",
  "./index.html",
  "./css/styles.css",
  "./js/app.js",
  "./js/firebase.js",
  "./js/firebase-config.js",
  "./js/utils.js",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // لا نتدخّل في طلبات Firestore/Auth — لها آلية عدم الاتصال الخاصة بها
  const bypass = /firestore\.googleapis\.com|identitytoolkit|googleapis\.com\/.*token|google\.firestore/.test(url.href);
  if (bypass) return;

  // ملفات Firebase من gstatic: cache-first ليعمل التطبيق دون إنترنت
  if (url.hostname === "www.gstatic.com") {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }).catch(() => hit))
    );
    return;
  }

  // نفس الأصل (ملفات الموقع): cache-first مع تحديث بالخلفية
  if (url.origin === self.location.origin) {
    e.respondWith(
      caches.match(req).then((hit) => {
        const net = fetch(req).then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        }).catch(() => hit);
        return hit || net;
      })
    );
  }
});
