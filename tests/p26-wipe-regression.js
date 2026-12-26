/* Regression tests for full wipe confirmation and secure reset path. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const actions = fs.readFileSync(path.join(ROOT, 'js/actions.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

assert.match(actions, /async function wipe\s*\(/);
assert.match(actions, /String\(r\.w\s*\|\|\s*''\)\.trim\(\)\s*!==\s*'حذف'/);
assert.match(actions, /DB\.withVaultLock\(async\s*\(\)\s*=>/);
assert.match(actions, /const sensitiveKeys = getVaultKeys\(\)/);
assert.doesNotMatch(actions, /\bVAULT_KEYS\b/, 'undefined VAULT_KEYS identifier must not be used');
assert.match(actions, /await DB\.replace\(DB\.empty\(\)\)/);
assert.match(actions, /'wipe':\s*\(\)\s*=>\s*safe\(async\s*\(\)\s*=>\s*wipe\(\)\)/);
assert.equal(pkg.version, '65.2.3');
assert.match(sw, /v65\.2\.3/);
console.log('P26 wipe regression: 8/8 checks passed');
