import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://qcuwewlgadtfssqpaqxw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_SPgffKCgUlyj8AIQ3DM36w_bSg21BLl';
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const $ = (id) => document.getElementById(id);
const fmt = (n) => new Intl.NumberFormat('ar-EG').format(Number(n) || 0);
const money = (n) => new Intl.NumberFormat('ar-EG').format(Number(n) || 0);
const WALLET = { etisalat: 'اتصالات كاش', orange: 'أورنج كاش' };
const PLAN = { free: 'مجاني', monthly: 'برو شهري', annual: 'برو سنوي' };

let payments = [];
let users = [];

function toast(msg) {
  const t = $('adm-toast');
  t.textContent = msg;
  t.classList.add('is-on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('is-on'), 2600);
}

function when(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
}
function day(iso) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- gate ---------- */
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace('./account.html'); return; }

  const { data: me, error } = await sb.rpc('admin_me');
  if (error || !me || !me.is_admin) {
    $('adm-gate').classList.add('acc-hidden');
    $('adm-denied').classList.remove('acc-hidden');
    return;
  }
  $('adm-gate').classList.add('acc-hidden');
  $('adm-app').classList.remove('acc-hidden');
  $('adm-whoami').textContent = 'داخل بحساب ' + (me.email || session.user.email || '') + '، وهو الحساب الوحيد المسموح له بالصفحة دي.';
  await refresh();
}

async function refresh() {
  const [ov, pend, usersRes, hist] = await Promise.all([
    sb.rpc('admin_overview'),
    sb.rpc('admin_payments', { p_status: 'pending' }),
    sb.rpc('admin_users'),
    sb.rpc('admin_payments', { p_status: 'approved' }),
  ]);
  if (ov.error) { toast('مش قادر أقرأ الأرقام: ' + ov.error.message); return; }
  const rej = await sb.rpc('admin_payments', { p_status: 'rejected' });

  paintStats(ov.data);
  payments = pend.data || [];
  users = usersRes.data || [];
  paintPending(payments);
  paintUsers(users);
  paintHistory([...(hist.data || []), ...(rej.data || [])]
    .sort((a, b) => String(b.reviewed_at || '').localeCompare(String(a.reviewed_at || '')))
    .slice(0, 12));
}

function paintStats(o) {
  const cells = [
    ['طلبات مستنية', o.pending, o.pending > 0],
    ['مشتركين نشطين', o.active_subs, false],
    ['حسابات', o.users, false],
    ['ترجمات الشهر', o.translations_month, false],
  ];
  $('adm-stats').innerHTML = cells.map(([label, val, alert]) =>
    `<div class="adm-stat${alert ? ' is-alert' : ''}"><b>${fmt(val)}</b><span>${label}</span></div>`).join('');
}

async function signedUrl(path) {
  if (!path) return null;
  const { data, error } = await sb.storage.from('receipts').createSignedUrl(path, 900);
  if (error) return null;
  return data.signedUrl;
}

async function paintPending(list) {
  const host = $('adm-pending');
  if (!list.length) {
    host.innerHTML = '<div class="adm-empty">مفيش طلبات مستنية دلوقتي. أول ما حد يرفع إيصال هتلاقيه هنا.</div>';
    return;
  }
  host.innerHTML = list.map((p) => `
    <article class="adm-pay" data-pay="${esc(p.id)}">
      <div class="adm-thumb" data-receipt="${esc(p.receipt_path || '')}"><span>بنحمّل الإيصال…</span></div>
      <div class="adm-info">
        <h3>${esc(p.email || 'حساب من غير بريد')}</h3>
        <dl>
          <div><dt>الخطة</dt><dd>${esc(p.plan_name || PLAN[p.plan_id] || p.plan_id)}</dd></div>
          <div><dt>المبلغ</dt><dd>${money(p.amount_egp)} ج.م</dd></div>
          <div><dt>حوّل على</dt><dd>${esc(WALLET[p.wallet] || p.wallet)}</dd></div>
          <div><dt>من رقم</dt><dd dir="ltr">${esc(p.sender_number || '—')}</dd></div>
          <div><dt>وصل</dt><dd>${when(p.created_at)}</dd></div>
        </dl>
      </div>
      <div class="adm-acts">
        <button type="button" class="acc-btn acc-btn-primary" data-approve="${esc(p.id)}">اقبل</button>
        <button type="button" class="acc-btn acc-btn-danger" data-reject="${esc(p.id)}">ارفض</button>
      </div>
    </article>`).join('');

  for (const p of list) {
    const url = await signedUrl(p.receipt_path);
    const box = host.querySelector(`[data-pay="${CSS.escape(p.id)}"] .adm-thumb`);
    if (!box) continue;
    if (!url) { box.innerHTML = '<span>الإيصال مش متاح</span>'; continue; }
    box.innerHTML = `<img src="${esc(url)}" alt="إيصال التحويل">`;
    box.addEventListener('click', () => window.open(url, '_blank', 'noopener'));
  }
}

function paintUsers(list) {
  const host = $('adm-users');
  if (!list.length) { host.innerHTML = '<div class="adm-empty">مفيش حسابات لسه.</div>'; return; }
  host.innerHTML = list.map((u) => {
    const quota = Number(u.quota) || 0;
    const used = Number(u.used_month) || 0;
    const pct = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;
    const pro = u.plan_id && u.plan_id !== 'free';
    return `
    <article class="adm-user" data-user="${esc(u.id)}">
      <div class="adm-who"><b>${esc(u.email || 'من غير بريد')}</b><small>${u.is_owner ? 'حساب مستقل · مش تابع لأي خطة' : (u.expires_at ? 'بينتهي ' + day(u.expires_at) : 'من غير اشتراك نشط')}</small></div>
      <span class="adm-plan${(pro || u.is_owner) ? ' is-pro' : ''}">${u.is_owner ? 'حساب المالك · مفتوح' : esc(u.plan_name || PLAN[u.plan_id] || u.plan_id)}</span>
      ${u.is_owner
        ? `<div class="adm-meter adm-owner">مفيش حدود ولا خطة ولا تجربة على الحساب ده</div><div class="adm-meter adm-trial">مش محتاج تجديد ولا اشتراك</div>`
        : `<div class="adm-meter">${fmt(used)} من ${fmt(quota)} ترجمة الشهر ده<i><s style="width:${pct}%"></s></i></div>
      <div class="adm-meter adm-trial">تجربة: ${fmt(u.trial_used)}${Number(u.bonus) ? ' · إضافي ' + fmt(u.bonus) : ''}</div>`}
      <div class="adm-acts">${u.is_owner ? '<span class="adm-trial">مش بيتعدّل</span>' : `<button type="button" class="acc-btn acc-btn-secondary" data-edit="${esc(u.id)}">تعديل</button>`}</div>
    </article>`;
  }).join('');
  host.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openUser(b.dataset.edit)));
}

function paintHistory(list) {
  const host = $('adm-history');
  if (!list.length) { host.innerHTML = '<div class="adm-empty">مفيش مراجعات لسه.</div>'; return; }
  host.innerHTML = list.map((p) => {
    const ok = p.status === 'approved';
    return `
    <article class="adm-pay" data-pay="${esc(p.id)}" style="grid-template-columns:1fr auto">
      <div class="adm-info">
        <h3>${esc(p.email || 'حساب')}</h3>
        <dl>
          <div><dt>الخطة</dt><dd>${esc(p.plan_name || PLAN[p.plan_id] || p.plan_id)}</dd></div>
          <div><dt>المبلغ</dt><dd>${money(p.amount_egp)} ج.م</dd></div>
          <div><dt>المراجعة</dt><dd>${when(p.reviewed_at)}</dd></div>
          ${p.reject_reason ? `<div><dt>السبب</dt><dd>${esc(p.reject_reason)}</dd></div>` : ''}
        </dl>
      </div>
      <div class="adm-acts"><span class="adm-plan${ok ? ' is-pro' : ''}">${ok ? 'اتقبل' : 'اترفض'}</span></div>
    </article>`;
  }).join('');
}

/* ---------- actions ---------- */
let approveId = null, rejectId = null, userId = null;

function openApprove(p) {
  approveId = p.id;
  $('approve-who').textContent = `${p.email || 'حساب'} · ${p.plan_name || PLAN[p.plan_id] || p.plan_id} · ${money(p.amount_egp)} ج.م`;
  $('approve-months').value = p.months || 1;
  $('approve-bonus').value = 0;
  $('dlg-approve').showModal();
}

function openUser(id) {
  const u = users.find((x) => x.id === id);
  userId = id;
  $('user-who').textContent = u ? (u.email || '') : '';
  $('user-plan').value = u ? (u.plan_id || 'free') : 'free';
  $('user-bonus').value = u ? (Number(u.bonus) || 0) : 0;
  $('user-days').value = 0;
  $('dlg-user').showModal();
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-approve]');
  if (a) {
    const p = payments.find((x) => x.id === a.dataset.approve);
    if (p) openApprove(p);
    return;
  }
  const r = e.target.closest('[data-reject]');
  if (r) {
    rejectId = r.dataset.reject;
    $('reject-reason').value = '';
    $('dlg-reject').showModal();
    return;
  }
  if (e.target.closest('[data-close]')) {
    const d = e.target.closest('dialog');
    if (d) d.close();
  }
});

$('form-approve').addEventListener('submit', async (e) => {
  e.preventDefault();
  const months = Number($('approve-months').value) || null;
  const bonus = Number($('approve-bonus').value) || 0;
  $('dlg-approve').close();
  const { error } = await sb.rpc('admin_approve', { p_payment: approveId, p_months: months, p_bonus: bonus });
  if (error) { toast('مقدرتش أفعّل: ' + error.message); return; }
  toast('اتفعّل الاشتراك.');
  await refresh();
});

$('form-reject').addEventListener('submit', async (e) => {
  e.preventDefault();
  const reason = $('reject-reason').value.trim();
  $('dlg-reject').close();
  const { error } = await sb.rpc('admin_reject', { p_payment: rejectId, p_reason: reason });
  if (error) { toast('مقدرتش أرفض: ' + error.message); return; }
  toast('الطلب اترفض.');
  await refresh();
});

$('form-user').addEventListener('submit', async (e) => {
  e.preventDefault();
  const plan = $('user-plan').value;
  const bonus = Number($('user-bonus').value) || 0;
  const days = Number($('user-days').value) || 0;
  $('dlg-user').close();
  const { error } = await sb.rpc('admin_set_user', { p_user: userId, p_plan: plan, p_bonus: bonus, p_days: days });
  if (error) { toast('مقدرتش أحفظ: ' + error.message); return; }
  toast('الحساب اتحدّث.');
  await refresh();
});

/* theme */
const themeBtn = $('theme-btn');
themeBtn.addEventListener('click', () => {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const next = dark ? 'light' : 'dark';
  if (next === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  else document.documentElement.removeAttribute('data-theme');
  try { localStorage.setItem('abber-theme', next); } catch (e) {}
});

boot();
