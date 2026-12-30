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

function looksLikeDefault(url) {
  // صور جوجل الافتراضية خلفية لون واحد وحرف أبيض — بنقيس تباين البكسات.
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 32; c.height = 32;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 32, 32);
        const d = ctx.getImageData(0, 0, 32, 32).data;
        const lum = [];
        for (let i = 0; i < d.length; i += 4) lum.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
        const sd = Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / lum.length);
        resolve(sd < 26);
      } catch (e) {
        // الصورة مش مسموح نقرا بكسلاتها (CORS) — بنرجّع شارة العلامة بدل ما نخمّن.
        resolve(true);
      }
    };
    img.onerror = () => resolve(true);
    img.src = url;
  });
}

async function setAvatar(url, name) {
  const img = $('acc-avatar');
  img.classList.remove('acc-hidden');
  if (!url) { img.src = initialBadge(name); return; }
  const isDefault = await looksLikeDefault(url);
  img.src = isDefault ? initialBadge(name) : url;
  img.onerror = () => { img.onerror = null; img.src = initialBadge(name); };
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

function bar(label, used, total, unit) {
  const left = Math.max(0, total - used);
  const pct = total > 0 ? Math.max(0, Math.min(100, (left / total) * 100)) : 0;
  return `<div class="acc-bar-row">
    <div class="acc-bar-top"><span>${label}</span><span>فاضل ${fmt(left)} من ${fmt(total)} ${unit}</span></div>
    <div class="acc-bar"><i style="width:${pct}%"></i></div>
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

  $('acc-bars').innerHTML =
    bar('ترجمات النهاردة', usedToday, plan.daily_cap, 'ترجمة') +
    bar('إجمالي الترجمات في الخطة', usedTotal, plan.quota_translations, 'ترجمة') +
    bar('حروف النهاردة', charsToday, plan.chars_limit, 'حرف');

  $('acc-expiry').textContent = active
    ? `الاشتراك ساري لحد ${new Date(active.expires_at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' })} · أجهزة متصلة: ${devices?.length ?? 0} من ${plan.devices_limit}`
    : `مفيش اشتراك ساري · أجهزة متصلة: ${devices?.length ?? 0} من ${plan.devices_limit}`;

  const trialLeft = Math.max(0, 2 - (profile?.trial_used || 0));
  const banner = $('acc-banner');
  if (!active && trialLeft === 0) {
    banner.textContent = 'خلصت الترجمتين المجانيتين. اشترك علشان تكمّل من غير انقطاع.';
    banner.classList.remove('acc-hidden');
  } else if (!active) {
    banner.textContent = trialLeft === 1 ? 'فاضل لك ترجمة واحدة مجانية.' : 'فاضل لك ترجمتان مجانيتان.';
    banner.classList.remove('acc-hidden');
  }

  show('panel');
}

load().catch((e) => {
  show('signin');
  $('acc-signin-msg').textContent = 'حصلت مشكلة في تحميل الحساب: ' + e.message;
});
