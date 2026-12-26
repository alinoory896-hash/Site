/* P24 — regression checks for the Material 3 visual system and app-shell accessibility. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html');
const css = read('css/material3.css');
const ui = read('js/ui.js');
const app = read('js/app.js');
const boot = read('js/boot.js');
const views = read('js/views.js');
const sw = read('sw.js');
const pkg = JSON.parse(read('package.json'));
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('✓', name); }

test('P24-1: the shared Material 3 stylesheet loads after the legacy foundation', () => {
  assert.match(html, /css\/style\.css/);
  assert.match(html, /css\/material3\.css/);
  assert.ok(html.indexOf('css/material3.css') > html.indexOf('css/style.css'));
});
test('P24-2: shared tokens include surface, semantic, shape, spacing and motion roles', () => {
  for (const token of ['--surface:', '--pri:', '--pri-c:', '--sec-c:', '--ter-c:', '--err-c:', '--ok:', '--shape-xl:', '--space-8:', '--motion-medium:']) {
    assert.ok(css.includes(token), `missing token ${token}`);
  }
});
test('P24-3: Light, Dark and High Contrast themes are centrally defined', () => {
  assert.match(css, /:root\s*\{/);
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.match(css, /:root\[data-theme="hc"\]/);
});
test('P24-4: responsive breakpoints and reduced-motion behavior are defined', () => {
  assert.match(css, /max-width:\s*800px/);
  assert.match(css, /max-width:\s*480px/);
  assert.match(css, /min-width:\s*801px/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});
test('P24-5: focus visibility, target sizes and high-contrast preferences are covered', () => {
  assert.match(css, /:focus-visible/);
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /prefers-contrast:\s*more/);
});
test('P24-6: local icon system contains semantic navigation glyphs', () => {
  for (const glyph of ['dashboard:', 'receipt:', 'handshake:', 'payments:', 'account_balance:', 'event:', 'analytics:']) assert.ok(ui.includes(glyph));
  assert.match(ui, /aria-hidden="true" focusable="false"/);
  assert.match(app, /transactions: 'receipt'/);
  assert.match(app, /debts: 'handshake'/);
});
test('P24-7: toolbar controls expose meaningful accessible names and tooltips', () => {
  assert.match(app, /setAttribute\('aria-label', tb\.title\)/);
  assert.match(boot, /اعلان‌ها/);
  assert.match(html, /aria-label="مخفی‌سازی یا نمایش مبالغ"/);
  assert.match(html, /aria-label="تغییر قالب: روشن، تیره یا سیستم"/);
});
test('P24-8: all current screens and responsive navigation remain present', () => {
  for (const page of ['dashboard', 'transactions', 'debts', 'installments', 'capital', 'calendar', 'notifications', 'reports', 'accounts', 'settings']) assert.ok(views.includes(`${page}:`), `missing page ${page}`);
  assert.match(html, /id="tabs"/);
  assert.match(html, /id="nav"/);
});
test('P24-9: service worker precaches the new stylesheet and release versions agree', () => {
  assert.match(sw, /CACHE_PREFIX \+ 'v65\.2\.3'/);
  assert.match(sw, /'\.\/css\/material3\.css'/);
  assert.equal(pkg.version, '65.2.3');
});
test('P24-10: privacy control no longer falls back to emoji glyphs', () => {
  assert.doesNotMatch(boot, /🙈|👁/);
});
console.log(`\nنتیجه P24 Material 3: ${passed}/10 موفق`);
