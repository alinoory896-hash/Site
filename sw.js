/* Service Worker نسخه‌دار v65.2.2: HTML شبکه‌اول، دارایی‌های ثابت stale-while-revalidate */
const CACHE_PREFIX = 'capital-manager-';
const CACHE = CACHE_PREFIX + 'v65.2.2';
const ASSETS = [
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './css/style.css',
  './css/material3.css',
  './css/fonts.css',
  './fonts/Vazirmatn-Regular.woff2',
  './fonts/Vazirmatn-Bold.woff2',
  './js/calculations.js',
  './js/storage-idb.js',
  './js/database.js',
  './js/accounts.js',
  './js/transactions.js',
  './js/installments.js',
  './js/debts.js',
  './js/capital.js',
  './js/savings.js',
  './js/reports.js',
  './js/calendar.js',
  './js/notifications.js',
  './js/categories.js',
  './js/search.js',
  './js/charts.js',
  './js/dashboard.js',
  './js/backup.js',
  './js/ui.js',
  './js/app.js',
  './js/views.js',
  './js/actions.js',
  './js/boot.js',
  './js/polish.js'
];

self.addEventListener('install', event => {
  // اگر حتی یک دارایی ضروری cache نشود، نصب جدید fail می‌شود و نسخه فعال حفظ می‌ماند.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', event => {
  // حذف فقط cacheهای قدیمی با پیشوند این برنامه
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key))
    ))
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || (request.headers && request.headers.has('range'))) return;

  if (request.mode === 'navigate') {
    // HTML شبکه‌اول است تا پس از انتشار نسخه جدید، پوسته قدیمی بی‌صدا نمایش داده نشود.
    event.respondWith(fetch(request).then(response => {
      if (response && response.ok && response.type === 'basic') {
        const copy = response.clone();
        const p = caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
        if (event.waitUntil) event.waitUntil(p);
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(request) || await caches.match(new URL('./index.html', self.location.href).href);
      return cached || new Response('برای اجرای آفلاین، ابتدا برنامه را یک بار در حالت آنلاین باز کنید.', {
        status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }));
    return;
  }

  // دارایی‌های ثابت: stale-while-revalidate تا هم سریع/آفلاین باشند و هم در پس‌زمینه تازه شوند.
  if (url.search || !/\.(?:css|js|woff2|json|svg|png)$/i.test(url.pathname)) return;
  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request).then(response => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          const p = caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
          if (event.waitUntil) event.waitUntil(p);
        }
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
