/* اجرای یکپارچه مجموعه تست‌های Node — اجرا: node tests/run-all.js */
const { execFileSync } = require('child_process');
const path = require('path');

const suites = [
  'run-tests.js',
  'p2-tests.js',
  'p4-regression.js',
  'p5-audit-fixes.js',
  'p6-ui-ux.js',
  'p7-final-audit.js',
  'p8-features.js',
  'p9-v25-audit.js',
  'p10-idb-storage.js',
  'p11-fixes.js',
  'p12-v41-audit.js',
  'p13-v55-audit.js',
  'p14-v56-audit.js',
  'p15-v59-audit.js',
  'p16-v60-esm-idb.js',
  'p17-v61-audit.js',
  'p18-v62-audit.js',
  'p19-v63-audit.js',
  'p20-v64-tags.js',
  'p21-v65-audit.js',
  'p22-v66-hardening.js',
  'p23-idb-transaction.js',
  'p24-material3.js',
  'p25-v652-hardening.js',
  'p26-wipe-regression.js'
];

let failed = 0;
for (const s of suites) {
  const full = path.join(__dirname, s);
  process.stdout.write(`\n=== ${s} ===\n`);
  try {
    const out = execFileSync(process.execPath, [full], { encoding: 'utf8' });
    const lines = out.trim().split('\n');
    console.log(lines.slice(-2).join('\n'));
  } catch (err) {
    failed++;
    console.error(`FAILED: ${s}`);
    if (err.stdout) console.error(err.stdout);
    if (err.stderr) console.error(err.stderr);
  }
}

console.log(`\nجمع‌بندی کل: ${suites.length - failed}/${suites.length} مجموعه موفق`);
if (failed > 0) process.exit(1);
