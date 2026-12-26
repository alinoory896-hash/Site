require('./_appsrc');
/* تست‌های P2: Service Worker و دسترس‌پذیری پایه — اجرا: node tests/p2-tests.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('PASS', name); }
  catch (error) { fail++; console.error('FAIL', name, '-', error.message); }
}

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
const swSource = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

test('ساختار landmark اصلی تکراری نیست و ناحیه محتوای زنده نام دارد', () => {
  assert.match(html, /<main>[\s\S]*<section id="view"[^>]*aria-label="محتوای صفحه"/);
  assert.doesNotMatch(html, /<section id="view"[^>]*aria-live/);
  assert.doesNotMatch(html, /<section[^>]*role="main"/);
});
test('فوکوس صفحه‌کلید با نشانگر قابل مشاهده مشخص می‌شود', () => {
  assert.match(css, /:focus-visible\s*\{/);
  assert.match(css, /outline:\s*3px solid var\(--gold\)/);
});
test('پنجره‌های ورودی عنوان دسترس‌پذیر و انتخابگر تاریخ کنترل‌های نام‌گذاری‌شده دارد', () => {
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');
  assert.match(ui, /aria-labelledby', 'ask-title'/);
  assert.match(ui, /aria-labelledby', 'confirm-title'/);
  assert.match(ui, /aria-label="ماه قبل"/);
  assert.match(ui, /aria-label="ماه بعد"/);
  assert.match(ui, /aria-pressed=/);
});
test('همه دارایی‌های پیش‌بارگذاری‌شده Service Worker در بسته وجود دارند', () => {
  const assets = [...swSource.matchAll(/^\s*'\.\/([^']+)'/gm)].map(m => m[1]);
  assert.ok(assets.length >= 20);
  assets.forEach(asset => assert.ok(fs.existsSync(path.join(root, asset)), 'دارایی مفقود: ' + asset));
});
test('Service Worker نسخه cache را مشخص می‌کند و نصب را بدون skipWaiting انجام می‌دهد', () => {
  assert.match(swSource, /CACHE_PREFIX \+ 'v65.2.3'/);
  assert.match(swSource, /cache\.addAll\(ASSETS\)/);
  const installBlock = swSource.match(/addEventListener\('install'[\s\S]*?\}\);/);
  assert.ok(installBlock && !/skipWaiting\s*\(/.test(installBlock[0]));
  assert.doesNotMatch(swSource, /clients\.claim\s*\(/);
});
test('Service Worker فقط cacheهای قدیمی با پیشوند خودش را حذف می‌کند', () => {
  assert.match(swSource, /key\.startsWith\(CACHE_PREFIX\) && key !== CACHE/);
});
test('Service Worker HTML را network-first و دارایی‌های ثابت را cache-first می‌کند', () => {
  assert.match(swSource, /if \(request\.mode === 'navigate'\)/);
  assert.match(swSource, /fetch\(request\)\.then\(response/);
  assert.match(swSource, /caches\.match\(request\)\.then\(cached =>/);
  assert.match(swSource, /url\.origin !== self\.location\.origin/);
  assert.match(swSource, /url\.search/);
});

(async () => {
  const listeners = {};
  const store = new Map();
  const cache = {
    async addAll(items) { this.assets = items.slice(); },
    async put(key, value) { store.set(typeof key === 'string' ? key : key.url, value); },
    async match(key) { return store.get(typeof key === 'string' ? key : key.url); }
  };
  const cacheNames = ['capital-manager-v1', 'unrelated-cache'];
  const deleted = [];
  const caches = {
    async open() { return cache; },
    async keys() { return cacheNames.slice(); },
    async delete(key) { deleted.push(key); return true; },
    async match(key) { return cache.match(key); }
  };
  const self = { location: { origin: 'https://example.test', href: 'https://example.test/app/' }, addEventListener(type, fn) { listeners[type] = fn; } };
  let fetchCalls = 0;
  const context = {
    self, caches, URL, Promise,
    Response: class Response { constructor(body, options = {}) { this.body = body; this.status = options.status || 200; this.statusText = options.statusText || 'OK'; this.headers = options.headers || {}; this.ok = this.status >= 200 && this.status < 300; this.type = 'basic'; } clone() { return new context.Response(this.body, { status: this.status, statusText: this.statusText, headers: this.headers }); } },
    fetch: async req => { fetchCalls++; if (context.offline) throw new Error('offline'); return new context.Response('network:' + req.url); }
  };
  vm.runInNewContext(swSource, context);

  try {
    let installPromise;
    listeners.install({ waitUntil(p) { installPromise = p; } });
    await installPromise;
    assert.ok(cache.assets.includes('./index.html'));
    pass++; console.log('PASS Service Worker پیش‌بارگذاری دارایی‌های اصلی را کامل می‌کند');

    let activation;
    listeners.activate({ waitUntil(p) { activation = p; } });
    await activation;
    assert.deepEqual(deleted, ['capital-manager-v1']);
    pass++; console.log('PASS فعال‌سازی فقط cache نسخه قدیمی برنامه را پاک می‌کند');

    const staticRequest = { method: 'GET', mode: 'no-cors', url: 'https://example.test/js/app.js', headers: { has: () => false } };
    await cache.put(staticRequest, new context.Response('cached-js'));
    let staticResponse;
    listeners.fetch({ request: staticRequest, respondWith(p) { staticResponse = p; } });
    const staticResult = await staticResponse;
    assert.equal(staticResult.body, 'cached-js');
    assert.equal(fetchCalls, 1);
    fetchCalls = 0;
    pass++; console.log('PASS دارایی ثابت از cache خوانده می‌شود و در پس‌زمینه تازه می‌شود (SWR)');

    const navRequest = { method: 'GET', mode: 'navigate', url: 'https://example.test/app/index.html', headers: { has: () => false } };
    let navResponse;
    listeners.fetch({ request: navRequest, respondWith(p) { navResponse = p; } });
    const navResult = await navResponse;
    assert.match(navResult.body, /^network:/);
    assert.equal(fetchCalls, 1);
    pass++; console.log('PASS درخواست HTML در حالت آنلاین شبکه‌اول است');

    await cache.put('https://example.test/app/index.html', new context.Response('cached-html'));
    context.offline = true;
    let offlineResponse;
    listeners.fetch({ request: navRequest, respondWith(p) { offlineResponse = p; } });
    const offlineResult = await offlineResponse;
    assert.equal(offlineResult.body, 'cached-html');
    pass++; console.log('PASS درخواست HTML در قطع اینترنت از نسخه cache شده استفاده می‌کند');
  } catch (error) {
    fail++; console.error('FAIL آزمون اجرایی Service Worker -', error.stack || error.message);
  }
  console.log(`\nنتیجه P2: ${pass} موفق، ${fail} ناموفق`);
  process.exit(fail ? 1 : 0);
})();
