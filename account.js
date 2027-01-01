import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://qcuwewlgadtfssqpaqxw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_SPgffKCgUlyj8AIQ3DM36w_bSg21BLl';
// تبديل مزوّد الدخول من سطر واحد
const AUTH_PROVIDER = 'google';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const $ = (id) => document.getElementById(id);
const fmt = (n) => new Intl.NumberFormat('ar-EG').format(n);


// الهوية البصرية: لو مفيش صورة حقيقية بنعرض الحرف الأول بلون العلامة، مش صورة جوجل الافتراضية.
function initialBadge(name) {
  const ch = (name.trim()[0] || 'ع').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="#21533e"/><text x="48" y="50" text-anchor="middle" dominant-baseline="central" font-family="Fustat,system-ui,sans-serif" font-size="42" font-weight="800" fill="#fbf7e6">${ch}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function setAvatar(url, name) {
  // صور جوجل المولّدة (حرف على خلفية ملوّنة) مش من هويتنا، ومنعرضهاش.
  // صورة حقيقية بترجع من غير ما نلمسها؛ أي حاجة تانية بتاخد شارة العلامة.
  const img = $('acc-avatar');
  img.classList.remove('acc-hidden');
  img.onerror = () => { img.onerror = null; img.src = initialBadge(name); };
  if (!url) { img.src = initialBadge(name); return; }
  const probe = new Image();
  probe.crossOrigin = 'anonymous';
  probe.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = 32; c.height = 32;
      const ctx = c.getContext('2d');
      ctx.drawImage(probe, 0, 0, 32, 32);
      const d = ctx.getImageData(0, 0, 32, 32).data;
      // صورة جوجل المولّدة: لون واحد مسطح + حرف. الصورة الحقيقية فيها تدرّجات كتير.
      const buckets = new Set();
      let top = 0;
      const counts = new Map();
      for (let i = 0; i < d.length; i += 4) {
        const key = (d[i] >> 5) + ',' + (d[i + 1] >> 5) + ',' + (d[i + 2] >> 5);
        counts.set(key, (counts.get(key) || 0) + 1);
        buckets.add(key);
      }
      for (const v of counts.values()) top = Math.max(top, v);
      const flatShare = top / (d.length / 4);
      const generated = buckets.size <= 6 || flatShare > 0.5;
      img.src = generated ? initialBadge(name) : url;
    } catch (e) {
      img.src = initialBadge(name);
    }
  };
  probe.onerror = () => { img.src = initialBadge(name); };
  probe.src = url;
}

function show(which) {
  $('acc-loading').classList.toggle('acc-hidden', which !== 'loading');
  $('acc-signin').classList.toggle('acc-hidden', which !== 'signin');
  $('acc-panel').classList.toggle('acc-hidden', which !== 'panel');
}

$('acc-google').addEventListener('click', async () => {
  $('acc-signin-msg').textContent = 'بنجهّز صفحة جوجل…';
  const { error } = await sb.auth.signInWithOAuth({
    provider: AUTH_PROVIDER,
    options: { redirectTo: location.origin + location.pathname }
  });
  if (error) $('acc-signin-msg').textContent = 'الدخول مش متاح دلوقتي: ' + error.message;
});

$('acc-signout').addEventListener('click', async () => {
  await sb.auth.signOut();
  location.reload();
});

function pips(left, total) {
  if (!total || total > 12) return '';
  let out = '<div class="pips">';
  for (let i = 0; i < total; i++) out += `<span class="pip${i < left ? ' on' : ''}">${i < left ? '✓' : ''}</span>`;
  return out + '</div>';
}

function bar(label, used, total, unit) {
  const left = Math.max(0, total - used);
  const pct = total > 0 ? Math.max(0, Math.min(100, (used / total) * 100)) : 0;
  const marks = pips(left, total) || `<div class="meter${used === 0 ? ' is-empty' : ''}"><i style="width:${pct}%"></i></div>`;
  return `<div class="quota-row">
    <div class="quota-top"><span class="quota-label">${label}</span>
      <span class="quota-num">${fmt(left)}<small>من ${fmt(total)} ${unit}</small></span></div>
    ${marks}
  </div>`;
}

async function load() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { show('signin'); return; }

  const uid = session.user.id;
  const meta = session.user.user_metadata || {};
  $('acc-name').textContent = meta.full_name || meta.name || 'صاحب الحساب';
  $('acc-email').textContent = session.user.email || '';
  const av = meta.avatar_url || meta.picture || '';
  const name = meta.full_name || meta.name || session.user.email || 'ع';
  setAvatar(av, name);

  const [{ data: profile }, { data: subs }, { data: usage }, { data: plans }, { data: devices }] = await Promise.all([
    sb.from('profiles').select('*').eq('id', uid).maybeSingle(),
    sb.from('subscriptions').select('*').eq('user_id', uid).order('expires_at', { ascending: false }),
    sb.from('usage').select('*').eq('user_id', uid),
    sb.from('plans').select('*'),
    sb.from('devices').select('id', { count: 'exact' }).eq('user_id', uid)
  ]);

  const owner = !!profile?.is_owner;
  document.documentElement.dataset.owner = owner ? '1' : '';
  if (owner) {
    $('acc-plan-name').textContent = 'حساب المالك';
    $('acc-plan-price').textContent = 'مفتوح';
    $('acc-bars').innerHTML = '<p class="acc-owner-note">مفيش حدود على حسابك: الترجمات والحروف والأجهزة كلها مفتوحة، ومش بيتحسب عليك أي خطة.</p>';
    $('acc-expiry').textContent = 'حساب مستقل — مش تابع لأي خطة ومش بيتجدد';
    $('acc-banner').classList.add('acc-hidden');
    ['acc-cta-sub','acc-cta-receipt'].forEach(id => $(id) && $(id).classList.add('acc-hidden'));
    show('panel');
  }

  sb.rpc('account_flags').then(({ data }) => { if (data && data.is_admin) $('acc-dash').classList.remove('acc-hidden'); }).catch(() => {});

  const now = new Date();
  const active = (subs || []).find(s => s.status === 'active' && new Date(s.expires_at) > now);
  const planId = active ? active.plan_id : (profile?.plan_id || 'free');
  const plan = (plans || []).find(p => p.id === planId) || { id: 'free', name_ar: 'مجاني', quota_translations: 2, daily_cap: 2, chars_limit: 500, price_egp: 0, price_usd: 0 };

  $('acc-plan-name').textContent = plan.name_ar || plan.id;
  $('acc-plan-price').textContent = plan.price_egp > 0
    ? `${fmt(plan.price_egp)} ج.م · $${plan.price_usd}`
    : 'مجاني';

  const today = new Date().toISOString().slice(0, 10);
  const rows = usage || [];
  const usedTotal = rows.reduce((a, r) => a + (r.translations || 0), 0);
  const usedToday = rows.filter(r => r.day === today).reduce((a, r) => a + (r.translations || 0), 0);
  const charsToday = rows.filter(r => r.day === today).reduce((a, r) => a + (r.chars || 0), 0);

  if (!owner) $('acc-bars').innerHTML =
    bar('ترجمات النهاردة', usedToday, plan.daily_cap, 'ترجمة') +
    bar('إجمالي الترجمات في الخطة', usedTotal, plan.quota_translations, 'ترجمة') +
    bar('حروف النهاردة', charsToday, plan.chars_limit, 'حرف');

  $('acc-expiry').textContent = active
    ? `الاشتراك ساري لحد ${new Date(active.expires_at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' })} · أجهزة متصلة: ${devices?.length ?? 0} من ${plan.devices_limit}`
    : `مفيش اشتراك ساري · أجهزة متصلة: ${devices?.length ?? 0} من ${plan.devices_limit}`;

  let trialLeft = owner ? 99 : Math.max(0, 1 - (profile?.trial_used || 0));
  if (!owner) {
    const { data: ts } = await sb.rpc('trial_state', { p_surface: 'web' });
    if (ts) trialLeft = ts.subscribed ? 99 : Math.max(0, Number(ts.remaining) || 0);
  }
  const banner = $('acc-banner');
  if (owner) { banner.classList.add('acc-hidden'); }
  else if (!active && trialLeft === 0) {
    banner.textContent = 'خلصت الترجمات المجانية. اشترك علشان تكمّل من غير انقطاع.';
    banner.classList.remove('acc-hidden');
  } else if (!active) {
    banner.textContent = trialLeft === 1 ? 'فاضل لك ترجمة واحدة مجانية على الموقع.' : `فاضل لك ${trialLeft} ترجمات مجانية على الموقع.`;
    banner.classList.remove('acc-hidden');
  }

  show('panel');
}

load().catch((e) => {
  show('signin');
  $('acc-signin-msg').textContent = 'حصلت مشكلة في تحميل الحساب: ' + e.message;
});

// ربط جهاز: التطبيق بيعرض كود، والمستخدم بيكتبه هنا.
const linkForm = $('link-form');
if (linkForm) linkForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = ($('link-code').value || '').replace(/\D/g, '');
  const msg = $('link-msg');
  if (code.length !== 6) { msg.textContent = 'اكتب الست أرقام كاملة.'; return; }
  const btn = $('link-submit');
  btn.disabled = true;
  msg.textContent = 'بنربط…';
  const { data, error } = await sb.rpc('device_pair_claim', { p_code: code });
  btn.disabled = false;
  if (error) {
    msg.textContent = /bad_code/.test(error.message || '') ? 'الكود مش صح أو انتهت صلاحيته.' : ('مش عارف أربط: ' + error.message);
    return;
  }
  $('link-code').value = '';
  msg.textContent = 'تم الربط ✓' + (data && data.replaced ? ' (شلنا جهاز قديم: ' + data.replaced + ')' : '');
  load();
});
