/* رابط ورودی: جداکننده سه‌رقمی خودکار مبالغ، انتخابگر تاریخ شمسی صفحه‌کلیدپذیر، و پنجره ورودی */
const UI = (() => {
  const MONEY = new Set(['amount', 'opening', 'total', 'prepay', 'profit', 'initial', 'current']);
  const DATES = new Set(['date', 'startDate', 'firstDue', 'from', 'to', 'due', 'payDate', 'dDate']);
  const NUM = new Set(['count', 'days', 'alertDays', 'dropPct']);
  const OPT = new Set(['from', 'to', 'due']);
  const e = Calc.esc;
  const ICON = {"home": "<path d=\"M3 11l9-8 9 8\"/><path d=\"M5 10v10h14V10\"/>", "plus": "<path d=\"M12 5v14M5 12h14\"/>", "swap": "<path d=\"M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4\"/>", "users": "<circle cx=\"9\" cy=\"8\" r=\"3.2\"/><path d=\"M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6\"/><path d=\"M16 5.5a3 3 0 010 5.8M18 14.5c1.8.8 3 2.6 3 5\"/>", "card": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"3\"/><path d=\"M3 10h18M7 15h3\"/>", "calendar": "<rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15\" rx=\"3\"/><path d=\"M8 3v4M16 3v4M3.5 10h17\"/>", "bell": "<path d=\"M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16z\"/><path d=\"M10 21h4\"/>", "chart": "<path d=\"M4 20V10M10 20V4M16 20v-7M3 21h18\"/>", "wallet": "<rect x=\"3\" y=\"6\" width=\"18\" height=\"13\" rx=\"3\"/><path d=\"M3 10h18\"/><circle cx=\"16.5\" cy=\"14.5\" r=\"1.2\"/>", "settings": "<path d=\"M4 7h10M18 7h2M4 17h2M10 17h10\"/><circle cx=\"16\" cy=\"7\" r=\"2\"/><circle cx=\"8\" cy=\"17\" r=\"2\"/>", "search": "<circle cx=\"11\" cy=\"11\" r=\"6.5\"/><path d=\"M20 20l-4-4\"/>", "menu": "<path d=\"M4 7h16M4 12h16M4 17h10\"/>", "arrowDown": "<path d=\"M12 4v16M6 14l6 6 6-6\"/>", "arrowUp": "<path d=\"M12 20V4M6 10l6-6 6 6\"/>", "sun": "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19\"/>", "moon": "<path d=\"M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z\"/>", "download": "<path d=\"M12 4v11M7 11l5 5 5-5M5 20h14\"/>", "clock": "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 7.5V12l3 2\"/>", "check": "<path d=\"M5 12.5l4.5 4.5L19 7.5\"/>", "file": "<path d=\"M7 3h7l5 5v13H7z\"/><path d=\"M14 3v5h5M12 12v6M9 15h6\"/>", "trend": "<path d=\"M4 16l5-5 4 4 7-8M15 7h5v5\"/>", "lock": "<rect x=\"5\" y=\"11\" width=\"14\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 018 0v4\"/>", "eye": "<path d=\"M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>", "eyeOff": "<path d=\"M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8\"/><path d=\"M9.9 5.2A10.4 10.4 0 0112 5c6.5 0 10 7 10 7a16.8 16.8 0 01-3.2 4.2M6.2 6.2A16.8 16.8 0 002 12s3.5 7 10 7a10.4 10.4 0 005.1-1.3\"/>"};
  Object.assign(ICON, {
    dashboard: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="5" rx="2"/><rect x="13" y="10" width="8" height="11" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    handshake: '<path d="m3 11 4-4 4 2 2-1 5 3-5 6-4-2-3 1z"/><path d="m7 7 3-3 4 1 3 3M10 13l4 4M13 11l4 3M17 7l4 4"/>',
    payments: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4M16 3l2 3"/>',
    account_balance: '<path d="m3 9 9-6 9 6M5 10v9M9 10v9M15 10v9M19 10v9M3 21h18M2 9h20"/>',
    event: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M3 10h18M8 14h3M8 17h3"/>',
    analytics: '<path d="M4 20V11M10 20V5M16 20v-8M22 20H2"/><path d="m4 8 6-4 6 5 5-6"/>'
  });
  const icon = (n, s) => `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${s || 22}" height="${s || 22}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[n] || ''}</svg>`;

  /* نمایش ارقام فارسی (فقط نمایشی؛ روی عناصر data-latin، code و input اعمال نمی‌شود - P2-8) */
  const faStr = s => String(s).replace(/(\d),(?=\d{3}(?!\d))/g, '$1٬').replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
  const skipNode = n => {
    let cur = n && n.nodeType === 3 ? n.parentNode : n;
    while (cur && cur.nodeType === 1) {
      if (['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'INPUT'].includes(cur.nodeName)) return true;
      if (cur.dataset && cur.dataset.latin !== undefined) return true;
      cur = cur.parentNode;
    }
    return false;
  };
  function fa(root) {
    if (skipNode(root)) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), L = [];
    while (w.nextNode()) L.push(w.currentNode);
    L.forEach(n => { if (!skipNode(n) && /\d/.test(n.nodeValue)) n.nodeValue = faStr(n.nodeValue); });
  }

  const p2 = n => String(n).padStart(2, '0');
  const fmtDigits = s => { const raw = Calc.latin(s); if (!/^[0-9,،٬\s]*$/.test(raw)) return null; return raw.replace(/[,،٬\s]/g, '').replace(/\B(?=(\d{3})+$)/g, ','); };
  function fmtInput(el) {
    const pos = el.selectionStart == null ? el.value.length : el.selectionStart;
    const f = fmtDigits(el.value);
    if (f === null) { el.setCustomValidity('فقط عدد صحیح مجاز است؛ اعشار و علامت منفی پذیرفته نمی‌شود.'); el.setAttribute('aria-invalid', 'true'); return; }
    el.setCustomValidity(''); el.removeAttribute('aria-invalid');
    const left = Calc.latin(el.value.slice(0, pos)).replace(/[^0-9]/g, '').length;
    el.value = faStr(f); let i = 0, c = 0;
    if (left > 0) for (i = 0; i < f.length; i++) { if (/\d/.test(f[i])) c++; if (c === left) { i++; break; } }
    try { el.setSelectionRange(i, i); } catch (_) {}
  }

  function enhance(root) {
    root.querySelectorAll('input').forEach(el => {
      const k = el.dataset.kind || (MONEY.has(el.name) ? 'money' : (DATES.has(el.name) || DATES.has(el.id)) ? 'date' : '');
      if (k === 'money') {
        el.dataset.money = '1'; el.inputMode = 'numeric'; el.autocomplete = 'off';
        if (el.value) { const f = fmtDigits(el.value); if (f !== null) el.value = faStr(f); }
      }
      if (k === 'date') {
        el.readOnly = true;
        if (el.value) el.value = faStr(el.value);
        el.dataset.date = '1';
        el.classList.add('cursor-pointer');
        if (OPT.has(el.name) || el.dataset.optional) el.dataset.optional = '1';
        if (!el.placeholder) el.placeholder = 'انتخاب تاریخ (Enter یا کلیک)';
      }
      if (NUM.has(el.name) && !el.dataset.kind) {
        el.dataset.fa = '1'; el.inputMode = 'numeric';
        if (el.value) el.value = faStr(el.value);
      }
    });
    tables(root);
  }

  function tables(root) {
    root.querySelectorAll('table').forEach(t => {
      const r0 = t.rows[0];
      if (!r0 || !r0.querySelector('th')) return;
      const h = [...r0.cells].map(c => c.textContent.trim());
      t.classList.add('rt');
      const card = t.closest('.card');
      if (card) card.classList.add('table-card');
      [...t.rows].slice(1).forEach(r => [...r.cells].forEach((c, i) => { c.dataset.l = h[i] || ''; }));
    });
  }

  /* P2-2: شمارنده قفل اسکرول تا بستن مودال تودرتو (مثل انتخابگر تاریخ داخل ask) قفل والد را باز نکند */
  let lockCount = 0;
  function lockScroll() {
    lockCount++;
    if (lockCount === 1) {
      document.body.dataset.scrollLock = '1';
      document.body.classList.add('no-scroll');
    }
  }
  function unlockScroll() {
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      delete document.body.dataset.scrollLock;
      document.body.classList.remove('no-scroll');
    }
  }

  function trapFocus(container) {
    const focusable = () => [...container.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(el => !el.disabled && el.offsetParent !== null);
    container.addEventListener('keydown', ev => {
      if (ev.key !== 'Tab') return;
      const list = focusable();
      if (!list.length) return;
      const first = list[0], last = list[list.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    });
  }

  function pick(el) {
    const tj = Calc.toJalali(...Calc.todayIso().split('-').map(Number)), iso = Calc.jToIso(el.value);
    const sj = iso ? Calc.toJalali(...iso.split('-').map(Number)) : null;
    let y = sj ? sj[0] : tj[0], m = sj ? sj[1] : tj[1];
    const ov = document.createElement('div');
    ov.className = 'ov pkov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', 'انتخاب تاریخ');
    lockScroll();
    document.body.appendChild(ov);
    trapFocus(ov);
    const prevFocus = document.activeElement;
    const closePick = () => { ov.remove(); unlockScroll(); if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (_) {} };
    ov.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePick(); } });
    const set = (yy, mm, dd) => { el.value = faStr(yy + '/' + p2(mm) + '/' + p2(dd)); el.dispatchEvent(new Event('change', { bubbles: true })); closePick(); };
    function draw() {
      const g = Cal.grid(y, m), years = [];
      for (let i = tj[0] - 20; i <= tj[0] + 10; i++) years.push(i);
      if (!years.includes(y)) years.push(y);
      ov.innerHTML = `<div class="pk"><div class="flex-row-sm"><button type="button" data-a="prev" aria-label="ماه قبل">›</button><select data-a="m" aria-label="ماه">${Cal.MN.map((n, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>${n}</option>`).join('')}</select><select data-a="y" aria-label="سال">${years.sort((a, b) => a - b).map(v => `<option value="${v}" ${v === y ? 'selected' : ''}>${v}</option>`).join('')}</select><button type="button" data-a="next" aria-label="ماه بعد">‹</button></div>
      <div class="g">${['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map(h => `<small class="text-center">${h}</small>`).join('')}${'<span></span>'.repeat(g.offset)}${g.days.map(d => `<button type="button" data-d="${d.d}" aria-label="${y}/${p2(m)}/${p2(d.d)}" aria-pressed="${!!(sj && sj[0] === y && sj[1] === m && sj[2] === d.d)}" class="${sj && sj[0] === y && sj[1] === m && sj[2] === d.d ? 'on' : ''} ${d.iso === Calc.todayIso() ? 'td' : ''}">${d.d}</button>`).join('')}</div>
      <div class="flex-row-sm"><button type="button" data-a="today">امروز</button> ${el.dataset.optional ? '<button type="button" data-a="clear">پاک کردن</button>' : ''}<button type="button" data-a="close">بستن</button></div></div>`;
    }
    ov.addEventListener('click', ev => {
      const b = ev.target.closest('button'); if (ev.target === ov) return closePick(); if (!b) return;
      if (b.dataset.d) return set(y, m, +b.dataset.d);
      const a = b.dataset.a;
      if (a === 'prev') { m--; if (m < 1) { m = 12; y--; } } else if (a === 'next') { m++; if (m > 12) { m = 1; y++; } }
      else if (a === 'today') return set(tj[0], tj[1], tj[2]);
      else if (a === 'clear') { el.value = ''; el.dispatchEvent(new Event('change', { bubbles: true })); return closePick(); }
      else if (a === 'close') return closePick();
      draw();
    });
    ov.addEventListener('change', ev => { if (ev.target.dataset.a === 'm') m = +ev.target.value; if (ev.target.dataset.a === 'y') y = +ev.target.value; draw(); });
    draw();
    setTimeout(() => { const f = ov.querySelector('button,select'); if (f) f.focus(); }, 30);
  }

  function ask(title, fields) {
    return new Promise(res => {
      const ov = document.createElement('div');
      ov.className = 'ov';
      ov.setAttribute('role', 'dialog');
      ov.setAttribute('aria-modal', 'true');
      ov.setAttribute('aria-labelledby', 'ask-title');
      const prevFocus = document.activeElement;
      const closeAsk = () => { ov.remove(); unlockScroll(); if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (_) {} };
      ov.innerHTML = `<form class="pk" role="document" novalidate><div class="grab"></div><b id="ask-title">${e(title)}</b>${fields.map(fl => `<label>${e(fl.label)}${fl.kind === 'select' ? `<select name="${e(fl.name)}" aria-label="${e(fl.label)}">${fl.options.map(o => `<option value="${e(o[0])}">${e(o[1])}</option>`).join('')}</select>` : `<input name="${e(fl.name)}" ${fl.kind === 'password' ? 'type="password"' : ''} data-kind="${fl.kind || 'text'}" ${fl.optional ? 'data-optional="1"' : ''} value="${e(fl.value || '')}" aria-label="${e(fl.label)}">${fl.kind === 'money' ? '<div class="amt-chips"><button type="button" class="amt-chip" data-action="add-amt-chip" data-amt="100000">+۱۰۰٬۰۰۰</button><button type="button" class="amt-chip" data-action="add-amt-chip" data-amt="500000">+۵۰۰٬۰۰۰</button><button type="button" class="amt-chip" data-action="add-amt-chip" data-amt="1000000">+۱٬۰۰۰٬۰۰۰</button></div>' : ''}`}</label>`).join('')}<div class="ask-error" role="alert" hidden></div><div class="modal-actions"><button type="submit" class="p flex-1">تأیید</button><button type="button" data-x>انصراف</button></div></form>`;
      ov.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); closeAsk(); res(null); } });
      lockScroll(); document.body.appendChild(ov); trapFocus(ov); enhance(ov);
      const f = ov.querySelector('form'), errBox = f.querySelector('.ask-error'), first = f.querySelector('input:not([data-date]),select');
      const clearErr = el => { if (el) el.removeAttribute('aria-invalid'); if (errBox) { errBox.hidden = true; errBox.textContent = ''; } };
      f.addEventListener('input', ev => clearErr(ev.target));
      f.addEventListener('change', ev => clearErr(ev.target));
      const showErr = (el, msg) => {
        if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
        if (el) { el.setAttribute('aria-invalid', 'true'); try { el.focus(); } catch (_) {} }
      };
      if (first) first.focus();
      const done = v => { closeAsk(); res(v); };
      f.onsubmit = ev => {
        ev.preventDefault();
        const data = Object.fromEntries(new FormData(f));
        for (const fl of fields) {
          const el = f.elements[fl.name];
          const raw = String(data[fl.name] == null ? '' : data[fl.name]).trim();
          const isOpt = !!fl.optional;
          if (fl.kind === 'select') {
            if (!isOpt && !raw) return showErr(el, `لطفاً «${fl.label}» را انتخاب کنید.`);
            continue;
          }
          if (!raw) {
            if (isOpt) continue;
            return showErr(el, `لطفاً «${fl.label}» را پر کنید.`);
          }
          if (fl.kind === 'money') {
            const n = Calc.parseMoney(raw);
            if (!Number.isSafeInteger(n) || n < 0 || (!fl.allowZero && n <= 0)) {
              return showErr(el, `مقدار «${fl.label}» باید عدد صحیح معتبر باشد.`);
            }
          } else if (fl.kind === 'date') {
            const iso = Calc.jToIso(raw);
            if (!iso || !Calc.isValidIso(iso)) return showErr(el, `تاریخ «${fl.label}» نامعتبر است.`);
          }
        }
        done(data);
      };
      ov.addEventListener('click', ev => { if (ev.target === ov || ev.target.dataset.x !== undefined) done(null); });
    });
  }

  if (typeof document !== 'undefined') {
    const conv = n => { if (n.nodeType === 3) { if (!skipNode(n) && /\d/.test(n.nodeValue)) n.nodeValue = faStr(n.nodeValue); } else if (n.nodeType === 1) fa(n); };
    const _faObs = new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(conv)));
    ['view', 'toast', 'bell', 'tabs'].forEach(id => { const el = document.getElementById(id); if (el) _faObs.observe(el, { childList: true, subtree: true }); });
    _faObs.observe(document.body, { childList: true });
    conv(document.body);
    document.addEventListener('input', ev => { const t = ev.target; if (t.dataset && t.dataset.fa) { const p = t.selectionStart; t.value = faStr(t.value); try { t.setSelectionRange(p, p); } catch (_) {} } });
    document.addEventListener('input', ev => { if (ev.target.matches && ev.target.matches('input[data-money]')) fmtInput(ev.target); });
    document.addEventListener('click', ev => { const el = ev.target.closest && ev.target.closest('input[data-date]'); if (el) { ev.preventDefault(); pick(el); } });
    /* P2-1: باز کردن انتخابگر تاریخ با کلیدهای Enter یا Space */
    document.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const el = ev.target.closest && ev.target.closest('input[data-date]');
      if (el) { ev.preventDefault(); pick(el); }
    });
  }

  function confirm(title, message, okLabel = 'تأیید', danger = false) {
    return new Promise(res => {
      const ov = document.createElement('div');
      ov.className = 'ov';
      ov.setAttribute('role', 'dialog');
      ov.setAttribute('aria-modal', 'true');
      ov.setAttribute('aria-labelledby', 'confirm-title');
      const prevFocus = document.activeElement;
      const close = v => { ov.remove(); unlockScroll(); if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (_) {} res(v); };
      ov.innerHTML = `<div class="pk" role="document"><div class="grab"></div><b id="confirm-title">${e(title)}</b>
        <p class="confirm-msg">${e(message)}</p>
        <div class="modal-actions"><button type="button" class="${danger ? 'd' : 'p'} flex-1" data-ok>${e(okLabel)}</button>
        <button type="button" class="flex-1" data-x>انصراف</button></div></div>`;
      lockScroll();
      document.body.appendChild(ov);
      trapFocus(ov);
      ov.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); close(false); } });
      ov.addEventListener('click', ev => {
        if (ev.target === ov || ev.target.dataset.x !== undefined) close(false);
        if (ev.target.dataset.ok !== undefined) close(true);
      });
      const btn = ov.querySelector('[data-ok]'); if (btn) btn.focus();
    });
  }

  const toastQueue = [];
  let toastBusy = false;
  function toast(msg, ms = 2800) {
    toastQueue.push({ msg: String(msg), ms });
    if (!toastBusy) drainToast();
  }
  function drainToast() {
    if (!toastQueue.length) { toastBusy = false; return; }
    toastBusy = true;
    const { msg, ms } = toastQueue.shift();
    const t = document.getElementById('toast');
    if (!t) { toastBusy = false; return; }
    t.textContent = msg;
    t.classList.add('toast-visible');
    setTimeout(() => { t.classList.remove('toast-visible'); setTimeout(drainToast, 200); }, ms);
  }

  function statusChip(text) {
    const t = String(text || '');
    let cls = 'chip-muted';
    if (/پرداخت شده|وصول شده|تسویه/.test(t)) cls = 'chip-ok';
    else if (/سررسید گذشته|معوق/.test(t)) cls = 'chip-bad';
    else if (/جزئی/.test(t)) cls = 'chip-warn';
    else if (/لغو|ابطال/.test(t)) cls = 'chip-muted';
    return `<span class="st ${cls}">${e(t)}</span>`;
  }

  return { fmtDigits, faStr, fa, icon, enhance, ask, pick, confirm, toast, statusChip, lockScroll, unlockScroll, trapFocus };
})();
