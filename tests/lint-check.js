/* بررسی خودکار استانداردها، CSP، امنیت، دسترس‌پذیری و همگام‌سازی نسخه — اجرا: npm run lint */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const jsFiles = fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js')).sort().map(f => 'js/' + f);
const allJs = [...jsFiles, 'sw.js'];

const failures = [];
const check = (name, ok, detail = '') => {
  if (ok) console.log('PASS', name);
  else { failures.push(`${name}${detail ? ': ' + detail : ''}`); console.error('FAIL', name, detail); }
};

// 1. CSP / dangerous JS patterns
for (const [label, re] of [
  ['No inline style= attributes in JS', /style\s*=\s*["']/],
  ['No .style. mutations in JS', /\.style\./],
  ['No Math.random() in JS', /Math\.random\s*\(/],
  ['No eval() or new Function() in JS', /\beval\s*\(|new\s+Function\s*\(/],
  ['No document.write() in JS', /document\.write\s*\(/]
]) {
  const hits = [];
  for (const jf of allJs) {
    const lines = read(jf).split('\n');
    lines.forEach((l, i) => { if (re.test(l)) hits.push(`${jf}:${i + 1}`); });
  }
  check(label, hits.length === 0, hits.join(', '));
}

// 2. index.html CSP & defer scripts
const html = read('index.html');
const scripts = html.match(/<script\b[^>]*src="js\/[^"]+"[^>]*>/g) || [];
const nonDefer = scripts.filter(s => !/\bdefer\b/.test(s));
check('All local JS scripts in index.html use defer', scripts.length > 0 && nonDefer.length === 0, nonDefer.join(', '));
check('CSP meta tag present in index.html', html.includes('Content-Security-Policy'));

// 3. views.js tables & buttons
const views = read('js/views.js');
const tables = (views.match(/<table\b/g) || []).length;
const theads = (views.match(/<thead\b/g) || []).length;
check('All <table> elements in js/views.js have <thead>', tables === theads, `tables=${tables}, theads=${theads}`);
const buttons = views.match(/<button\b[^>]*>/g) || [];
const noType = buttons.filter(b => !/\btype=/.test(b));
check('All <button> elements in js/views.js have explicit type=', noType.length === 0, `${noType.length} missing`);

// 4. CSS token consolidation & balanced braces
const css = read('css/style.css');
const opens = (css.match(/\{/g) || []).length;
const closes = (css.match(/\}/g) || []).length;
check('CSS braces balanced', opens === closes, `${opens}/${closes}`);
check('Single :root token block', (css.match(/:root\{/g) || []).length === 1);
check('Single [data-theme=dark] token block', (css.match(/\[data-theme=dark\]\{/g) || []).length === 1);
check('No .rt tr:first-child hiding first tbody row on mobile', !css.includes('.rt tr:first-child'));
check('scroll-form opens enclosing details.box', read('js/actions.js').includes('box.open = true'));
check('Single [data-theme=hc] token block', (css.match(/\[data-theme=hc\]\{/g) || []).length === 1);

// 5. Version sync between package.json and sw.js
const pkg = JSON.parse(read('package.json'));
const sw = read('sw.js');
const releaseCache = 'v' + String(pkg.version).split('.').slice(0, 2).join('.');
check('sw.js cache version matches package.json', sw.includes(`'${releaseCache}'`), `expected ${releaseCache}`);

if (failures.length > 0) {
  console.error(`\nLint failed: ${failures.length} error(s)`);
  process.exit(1);
}
console.log('\nLint passed: all invariants verified.');
