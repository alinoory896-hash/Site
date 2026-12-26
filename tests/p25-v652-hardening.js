/* P25 — رگرسیون‌های امنیت Vault، اعتبارسنجی HC، قفل مشترک و جداسازی ترجیح تم. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { TextEncoder, TextDecoder } = require('node:util');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
let passed = 0, failed = 0;

async function test(name, fn) {
  try { await fn(); passed++; console.log('✓', name); }
  catch (error) { failed++; console.error('✗', name, '—', error && error.stack || error); }
}

function makeEnv(options = {}) {
  const ls = new Map(options.localStorage || []);
  const idb = new Map(options.idb || []);
  const lockNames = [];
  let lockQueue = Promise.resolve();
  const localStorage = {
    get length() { return ls.size; },
    key: index => [...ls.keys()][index] ?? null,
    getItem: key => ls.has(String(key)) ? ls.get(String(key)) : null,
    setItem: (key, value) => {
      key = String(key);
      if (options.failLocalSet && options.failLocalSet(key, String(value))) throw new Error('injected localStorage set failure');
      ls.set(key, String(value));
    },
    removeItem: key => {
      key = String(key);
      if (options.failLocalRemove && options.failLocalRemove(key)) throw new Error('injected localStorage remove failure');
      ls.delete(key);
    }
  };
  const navigator = {
    userAgent: 'Capital Manager P25 test harness',
    locks: {
      request(name, _opts, callback) {
        lockNames.push(name);
        const run = lockQueue.then(callback);
        lockQueue = run.catch(() => {});
        return run;
      }
    }
  };
  const sandbox = {
    console, Date, Math, JSON, Object, Array, Number, String, Set, Map, RegExp, Error,
    Promise, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout, setImmediate, structuredClone,
    crypto: webcrypto, TextEncoder, TextDecoder, btoa, atob,
    localStorage, navigator, window: { addEventListener() {} }
  };
  vm.createContext(sandbox);
  for (const file of ['js/calculations.js', 'js/storage-idb.js', 'js/database.js', 'js/backup.js']) {
    vm.runInContext(read(file), sandbox, { filename: file });
  }
  const modules = vm.runInContext('({ DB, Vault, IDBStore, Backup })', sandbox);
  modules.IDBStore.isSupported = () => true;
  modules.IDBStore.keys = async () => [...idb.keys()];
  modules.IDBStore.get = async key => {
    if (options.overrideGet) { const result = options.overrideGet(key, idb.has(key) ? idb.get(key) : null); if (result !== undefined) return result; }
    return idb.has(key) ? idb.get(key) : null;
  };
  modules.IDBStore.set = async (key, value) => {
    if (options.failSet && options.failSet(key, value)) return false;
    idb.set(key, value); return true;
  };
  modules.IDBStore.remove = async key => {
    if (options.failRemove && options.failRemove(key)) return false;
    idb.delete(key); return true;
  };
  modules.IDBStore.putWithRev = async (key, value, revKey, expectedRev, nextRev) => {
    const storedRev = Number(idb.get(revKey)) || 0;
    let payloadRev = 0;
    try { payloadRev = JSON.parse(idb.get(key) || '{}').rev || 0; } catch (_) {}
    if (Math.max(storedRev, payloadRev) > expectedRev) return { ok: false, conflict: true, actualRev: Math.max(storedRev, payloadRev) };
    idb.set(key, value); idb.set(revKey, nextRev); return { ok: true, rev: nextRev };
  };
  modules.IDBStore.replaceMany = async (entries, removeKeys) => {
    if (options.failReplaceMany && options.failReplaceMany()) throw new Error('injected atomic transaction failure');
    const next = new Map(idb);
    for (const key of removeKeys) next.delete(key);
    for (const entry of entries) next.set(entry.key, entry.value);
    idb.clear(); next.forEach((value, key) => idb.set(key, value));
    return true;
  };
  modules._ls = ls;
  modules._idb = idb;
  modules._lockNames = lockNames;
  modules._sandbox = sandbox;
  return modules;
}

async function prepareFinancialData(env) {
  const { DB } = env;
  await DB.commitWithLock(state => {
    state.accounts.push({ id: 'a1', name: 'حساب آزمون', type: 'bank', opening: 2500000, archived: false });
  });
  DB.saveAutoSnapshot(DB.get());
  const corruptKey = DB.KEY + '-corrupt-1700000000000';
  env._ls.set(corruptKey, JSON.stringify({ legacySensitiveSnapshot: 'sample-private-data' }));
  env._idb.set(DB.KEY, JSON.stringify(DB.get()));
  env._idb.set(DB.AUTOSNAP_KEY, env._ls.get(DB.AUTOSNAP_KEY));
  env._idb.set(corruptKey, env._ls.get(corruptKey));
  env._idb.set(DB.KEY + ':rev', DB.get().rev);
  env._idb.set('legacy-orphan-snapshot', 'plain-sensitive-orphan');
  return { corruptKey, keys: [DB.KEY, DB.AUTOSNAP_KEY, corruptKey], snapshot: JSON.parse(JSON.stringify(DB.get())) };
}

(async () => {
  await test('P25-01: strict Schema مقادیر legacy تم شامل hc را می‌پذیرد و تم نامعتبر را رد می‌کند', async () => {
    const env = makeEnv();
    const valid = env.DB.empty(); valid.settings.theme = 'hc';
    assert.deepEqual(Array.from(env.DB.validate(valid, { strict: true })), []);
    valid.settings.theme = 'ultraviolet';
    assert.ok(Array.from(env.DB.validate(valid, { strict: true })).some(e => String(e).includes('قالب ظاهری')));
  });

  await test('P25-02: commit تنظیمات نامعتبر را قبل از persistence رد و revision را rollback می‌کند', async () => {
    const env = makeEnv();
    const before = env.DB.get().rev;
    await assert.rejects(env.DB.commitWithLock(state => { state.settings.theme = 'neon'; }), /تنظیمات تغییرکرده معتبر نیست/);
    assert.equal(env.DB.get().rev, before);
    assert.equal(env.DB.get().settings.theme, 'light');
  });

  await test('P25-03: فعال‌سازی Vault، main و snapshot و quarantine را رمز می‌کند و orphanها را حذف می‌کند', async () => {
    const env = makeEnv();
    const prepared = await prepareFinancialData(env);
    const before = env.DB.get().rev;
    await env.DB.withVaultLock(async context => {
      assert.equal(context.revision, before);
      await env.Vault.enable('strong-test-password', prepared.keys);
      await env.DB.secureVaultMirrors(prepared.keys);
      await env.Vault.flush();
    });
    assert.equal(env.Vault.active(), true);
    for (const key of prepared.keys) {
      assert.match(env._ls.get(key), /^E1:/, `localStorage key ${key} should be encrypted`);
      assert.match(env._idb.get(key), /^E1:/, `IndexedDB key ${key} should be encrypted`);
    }
    assert.equal(env._idb.has('legacy-orphan-snapshot'), false);
    assert.equal(env._idb.get(env.DB.KEY + ':rev'), before);
    assert.equal(env.DB.get().rev, before, 'Vault transition must not change financial revision');
  });

  await test('P25-04: unlock نسخه‌های حساس و mirror را ممیزی می‌کند و سپس داده و Vault قابل استفاده‌اند', async () => {
    const env = makeEnv();
    const prepared = await prepareFinancialData(env);
    await env.DB.withVaultLock(async () => {
      await env.Vault.enable('strong-test-password', prepared.keys);
      await env.DB.secureVaultMirrors(prepared.keys);
    });
    const lockedEnv = makeEnv({ localStorage: [...env._ls], idb: [...env._idb] });
    await lockedEnv.Vault.unlock('strong-test-password', prepared.keys);
    await lockedEnv.DB.secureVaultMirrors(prepared.keys);
    await lockedEnv.Vault.flush();
    lockedEnv.DB.checkRemote();
    assert.equal(lockedEnv.Vault.active(), true);
    assert.equal(lockedEnv.DB.get().accounts[0].id, 'a1');
    assert.equal(lockedEnv.DB.get().accounts[0].opening, 2500000);
  });

  await test('P25-05: خاموش‌سازی Vault فقط پس از mirror plaintext موفق، کلید را پاک می‌کند', async () => {
    const env = makeEnv();
    const prepared = await prepareFinancialData(env);
    await env.DB.withVaultLock(async () => {
      await env.Vault.enable('strong-test-password', prepared.keys);
      await env.DB.secureVaultMirrors(prepared.keys);
    });
    await env.DB.withVaultLock(async () => {
      await env.Vault.disable('strong-test-password', prepared.keys, async () => env.DB.syncToIDB());
    });
    assert.equal(env.Vault.active(), false);
    assert.doesNotMatch(env._ls.get(env.DB.KEY), /^E1:/);
    assert.doesNotMatch(env._idb.get(env.DB.KEY), /^E1:/);
    assert.doesNotMatch(env._idb.get(prepared.corruptKey), /^E1:/);
    assert.equal(JSON.parse(env._idb.get(env.DB.KEY)).accounts[0].id, 'a1');
  });

  await test('P25-06: شکست تراکنش اتمیک با fallback set/remove ترمیم و read-back تأیید می‌شود', async () => {
    let failOnce = true;
    const env = makeEnv({ failReplaceMany: () => { if (failOnce) { failOnce = false; return true; } return false; } });
    const prepared = await prepareFinancialData(env);
    await env.DB.withVaultLock(async () => {
      await env.Vault.enable('strong-test-password', prepared.keys);
      await env.DB.secureVaultMirrors(prepared.keys);
    });
    assert.equal(env.Vault.active(), true);
    for (const key of prepared.keys) assert.match(env._idb.get(key), /^E1:/);
    assert.equal(env._idb.has('legacy-orphan-snapshot'), false);
  });

  await test('P25-07: شکست set در fallback باعث رد migration و قفل یکپارچگی می‌شود', async () => {
    const env = makeEnv({
      failReplaceMany: () => true,
      failSet: key => key === 'capital-manager-v1'
    });
    const prepared = await prepareFinancialData(env);
    await env.Vault.enable('strong-test-password', prepared.keys);
    await assert.rejects(env.DB.secureVaultMirrors(prepared.keys), /جایگزینی fallback/);
    env.DB.lockForVaultIntegrity(new Error('injected persistence failure'));
    assert.equal(env.DB.recoveryInfo().writeLocked, true);
    assert.equal(env.Vault.active(), true, 'Vault remains active; integrity failure cannot be reported as success');
    assert.equal(env._idb.get(env.DB.KEY), JSON.stringify(env.DB.get()), 'plain mirror is still present, therefore the migration remains unconfirmed');
  });

  await test('P25-08: شکست remove در fallback مستقلاً شناسایی می‌شود', async () => {
    const env = makeEnv({
      failReplaceMany: () => true,
      failRemove: key => key === 'legacy-orphan-snapshot'
    });
    const prepared = await prepareFinancialData(env);
    await env.Vault.enable('strong-test-password', prepared.keys);
    await assert.rejects(env.DB.secureVaultMirrors(prepared.keys), /حذف fallback/);
    assert.equal(env._idb.has('legacy-orphan-snapshot'), true, 'failed deletion is visible and cannot be treated as success');
  });

  await test('P25-09: read-back نادرست پس از write هم مانع تأیید Vault می‌شود', async () => {
    let forcePlainRead = false;
    const env = makeEnv({ overrideGet: (key, value) => forcePlainRead && key === 'capital-manager-v1' ? JSON.stringify(env.DB.get()) : undefined });
    const prepared = await prepareFinancialData(env);
    await env.Vault.enable('strong-test-password', prepared.keys);
    forcePlainRead = true;
    await assert.rejects(env.DB.secureVaultMirrors(prepared.keys), /تأیید رمزنگاری مجدد/);
    env.DB.lockForVaultIntegrity(new Error('read-back verification failed'));
    assert.equal(env.DB.recoveryInfo().writeLocked, true);
  });

  await test('P25-10: transition Vault و commit مالی از نام قفل Web Locks یکسان استفاده می‌کنند', async () => {
    const env = makeEnv();
    const before = env.DB.get().rev;
    await env.DB.commitWithLock(state => { state.settings.alertDays = 9; });
    await env.DB.withVaultLock(async () => {});
    assert.equal(env._lockNames.length, 2);
    assert.equal(env._lockNames[0], env._lockNames[1]);
    assert.equal(env._lockNames[0], env.DB.KEY + ':commit');
    assert.equal(env.DB.get().rev, before + 1);
  });

  await test('P25-11: تغییر تم از مسیر UI هیچ commit مالی یا تغییر settings.theme ایجاد نمی‌کند', async () => {
    const app = read('js/app.js');
    const actions = read('js/actions.js');
    const toggle = app.slice(app.indexOf('function toggleTheme()'), app.indexOf('/* P2-11'));
    const hc = actions.slice(actions.indexOf("'toggle-hc':"), actions.indexOf("'menu':"));
    assert.doesNotMatch(toggle, /DB\.commit|commitWithLock/);
    assert.doesNotMatch(hc, /DB\.commit|commitWithLock|settings\.theme/);
    assert.match(toggle, /setThemePreference\(choice\)/);
    assert.match(hc, /setThemePreference\(next\)/);
  });

  await test('P25-12: Vault در مرورگر بدون Web Locks به‌صورت fail-closed رد می‌شود', async () => {
    const env = makeEnv();
    // در این محیط وجود window بدون navigator.locks معادل مرورگری بدون قفل اتمیک است.
    vm.runInContext('navigator.locks = undefined', env._sandbox);
    assert.throws(() => env.DB.withVaultLock(async () => {}), /Web Locks/);
  });


  await test('P25-13: Backup/Restore واقعی با HC از اعتبارسنجی Strict عبور می‌کند و اطلاعات مالی را حفظ می‌کند', async () => {
    const env = makeEnv();
    const prepared = await prepareFinancialData(env);
    await env.DB.commitWithLock(state => { state.settings.theme = 'hc'; });
    const before = JSON.parse(JSON.stringify(env.DB.get()));
    const envelope = await env.Backup.buildBackupEnvelopeAsync(before);
    const content = JSON.stringify(envelope);
    assert.deepEqual(Array.from(env.DB.validate(envelope, { strict: true })), []);
    await env.DB.commitWithLock(state => {
      state.accounts.push({ id: 'a2', name: 'حساب پس از پشتیبان', type: 'cash', opening: 100000, archived: false });
    });
    const file = { size: content.length, text: async () => content };
    await env.Backup.importJSON(file, '', content);
    assert.equal(env.DB.get().settings.theme, 'hc');
    assert.deepEqual(JSON.parse(JSON.stringify(env.DB.get().accounts)), before.accounts);
    assert.deepEqual(JSON.parse(JSON.stringify(env.DB.get().transactions)), before.transactions);
    assert.deepEqual(JSON.parse(JSON.stringify(env.DB.get().contracts)), before.contracts);
  });

  await test('P25-14: Backup خراب یا دستکاری‌شده پیش از جایگزینی داده رد می‌شود', async () => {
    const env = makeEnv();
    const prepared = await prepareFinancialData(env);
    const before = JSON.stringify(env.DB.get());
    const envelope = await env.Backup.buildBackupEnvelopeAsync(env.DB.get());
    envelope._checksum = '0'.repeat(64);
    const content = JSON.stringify(envelope);
    const file = { size: content.length, text: async () => content };
    await assert.rejects(env.Backup.importJSON(file, '', content), /checksum/);
    assert.equal(JSON.stringify(env.DB.get()), before);
  });

  await test('P25-15: فایل قدیمی بدون checksum با schema نسخه ۲ قابل مهاجرت و بازیابی است', async () => {
    const env = makeEnv();
    await prepareFinancialData(env);
    const legacy = JSON.parse(JSON.stringify(env.DB.get()));
    legacy.version = 2;
    delete legacy._checksum;
    const content = JSON.stringify(legacy);
    const file = { size: content.length, text: async () => content };
    await env.Backup.importJSON(file, '', content);
    assert.equal(env.DB.get().version, 3);
    assert.equal(env.DB.get().accounts[0].name, 'حساب آزمون');
  });

  await test('P25-16: fallbackهای CSS بدون وابستگی اجباری به color-mix، :has و dvh موجودند', async () => {
    const css = read('css/material3.css');
    assert.doesNotMatch(css, /:has\s*\(/);
    assert.match(css, /@supports\s+not\s*\(color:\s*color-mix/);
    assert.match(css, /height:\s*100vh;[\s\S]{0,100}height:\s*100dvh/);
    assert.match(css, /max-height:\s*min\(90vh,\s*860px\);[\s\S]{0,100}max-height:\s*min\(90dvh,\s*860px\)/);
    assert.match(css, /@supports\s+not\s*\(backdrop-filter:/);
  });
  console.log(`\nنتیجه P25 v65.2.3 hardening: ${passed}/16 موفق، ${failed} ناموفق`);
  if (failed) process.exit(1);
})();
