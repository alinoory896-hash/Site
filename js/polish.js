/* چیدمان: فرم‌ها و بخش‌های ثانویه جمع‌شونده، حالت خالی */
const OPEN_BOXES = new Set();
function boxUp(nodes, key, title) {
  if (!nodes.length) return;
  const d = document.createElement('details'), s = document.createElement('summary');
  d.className = 'box'; s.textContent = title; d.open = OPEN_BOXES.has(key);
  d.addEventListener('toggle', () => { d.open ? OPEN_BOXES.add(key) : OPEN_BOXES.delete(key); });
  nodes[0].before(d); d.append(s, ...nodes);
}
const BOX_TITLES = { 'add-acc': '+ حساب جدید', 'add-contract': '+ قرارداد اقساطی جدید', 'add-debt': '+ طلب یا بدهی جدید', 'add-capital': '+ حرکت سرمایه', 'add-asset': '+ دارایی جدید', 'add-plan': '+ برنامه مالی', 'apply-report': 'انتخاب گزارش و فیلترها' };
/* فرم قرارداد در سه مرحله */
function stepForm(form) {
  if (!form || form.dataset.stepped) return;
  form.dataset.stepped = '1';
  const steps = [];
  [...form.children].forEach(el => {
    if (el.classList.contains('section-title')) steps.push([]);
    if (steps.length && !el.matches('button[type="submit"]')) steps[steps.length - 1].push(el);
  });
  const submit = form.querySelector('button[type="submit"]'), nav = document.createElement('div');
  nav.className = 'modal-actions form-span-all';
  const back = document.createElement('button'), next = document.createElement('button');
  back.type = next.type = 'button'; back.textContent = 'مرحله قبل'; next.textContent = 'مرحله بعد'; next.className = 'p';
  nav.append(back, next); submit.before(nav);
  let at = 0;
  const show = n => {
    at = n;
    steps.forEach((g, i) => g.forEach(el => el.classList.toggle('step-off', i !== n)));
    back.hidden = n === 0; next.hidden = n === steps.length - 1; submit.classList.toggle('step-off', n !== steps.length - 1);
  };
  const valid = () => steps[at].every(el => [...el.querySelectorAll('input, select')].every(f => f.closest('[hidden]') || f.reportValidity()));
  back.addEventListener('click', () => show(at - 1));
  next.addEventListener('click', () => { if (valid()) show(at + 1); });
  /* Enter در مرحله‌های اول و دوم به مرحله بعد می‌رود */
  form.addEventListener('keydown', ev => { if (ev.key === 'Enter' && at < steps.length - 1 && ev.target.matches('input')) { ev.preventDefault(); next.click(); } });
  show(0);
}

function polish() {
  const view = document.querySelector('#view');
  if (!view || document.querySelector('.lock-screen')) return;
  Object.entries(BOX_TITLES).forEach(([name, title]) => {
    const f = view.querySelector(`form[data-submit="${name}"]`), card = f && f.closest('.card');
    if (card && !card.closest('details.box')) {
      if (name === 'add-acc' && !DB.get().accounts.length) OPEN_BOXES.add(name);
      boxUp([card], name, title);
    }
  });
  if (page === 'dashboard') boxUp([...view.querySelectorAll(':scope > .sec, :scope > .grid')], 'stats', 'آمار کامل');
  if (page === 'dashboard') boxUp([...view.children].filter(c => !c.matches('.hero, details') && c.querySelector('svg, .legend-swatch')), 'charts', 'نمودارها');
  if (page === 'settings') view.querySelectorAll(':scope > .card').forEach((card, i) => {
    const h = card.querySelector('h2, h3, b');
    if (h) boxUp([card], 'set' + i, h.textContent.trim());
  });
  if (page === 'debts') view.querySelectorAll('.card.tw').forEach(c => {
    if (c.querySelectorAll('tr').length === 1) c.insertAdjacentHTML('beforeend', '<p class="info-note">هنوز موردی ثبت نشده است. از «+ طلب یا بدهی جدید» اضافه کنید.</p>');
  });
  stepForm(view.querySelector('form[data-submit="add-contract"]'));
  const period = view.querySelector('form[data-submit="add-contract"] select[name="period"]');
  const days = view.querySelector('form[data-submit="add-contract"] input[name="days"]');
  if (period && days) {
    const sync = () => { days.closest('label').hidden = period.value !== 'custom'; };
    period.addEventListener('change', sync); sync();
  }
}
const renderPlain = render;
render = opts => { renderPlain(opts); polish(); };
render({ preserveForms: true });
