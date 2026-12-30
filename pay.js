import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://qcuwewlgadtfssqpaqxw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_SPgffKCgUlyj8AIQ3DM36w_bSg21BLl';
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

const $ = (id) => document.getElementById(id);
const PRICES = { monthly: 430, annual: 4300 };
let plan = 'annual';
let file = null;
let session = null;

function pick(p) {
  plan = p;
  document.querySelectorAll('.pay-plan').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.plan === p)));
  $('pay-amount').textContent = PRICES[p].toLocaleString('en-US');
  const lb = document.getElementById('pay-plan-label');
  if (lb) lb.textContent = p === 'annual' ? 'سنوي' : 'شهري';
}
document.querySelectorAll('.pay-plan').forEach(b => b.addEventListener('click', () => pick(b.dataset.plan)));
pick('annual');

document.querySelectorAll('.pay-copy').forEach(b => b.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'اتنسخ'; setTimeout(() => b.textContent = 'انسخ', 1500); } catch (e) {}
}));

function paintPlan() {
  const label = document.getElementById('pay-plan-label');
  if (label) label.textContent = plan === 'annual' ? 'سنوي' : 'شهري';
}
paintPlan();

const drop = $('pay-drop'), input = $('pay-file'), preview = $('pay-preview');
drop.addEventListener('click', () => input.click());
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') input.click(); });
['dragenter','dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('drag'); }));
['dragleave','drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('drag'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files?.[0]; if (f) setFile(f); });
input.addEventListener('change', () => { const f = input.files?.[0]; if (f) setFile(f); });

function setFile(f) {
  if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { $('pay-msg').textContent = 'الملف لازم يكون صورة PNG أو JPG.'; return; }
  if (f.size > 5 * 1024 * 1024) { $('pay-msg').textContent = 'الصورة أكبر من ٥ ميجا، صغّرها وارفعها تاني.'; return; }
  file = f;
  preview.src = URL.createObjectURL(f);
  preview.classList.remove('pay-hidden');
  $('pay-msg').textContent = '';
}

async function sha256(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function refresh() {
  const { data } = await sb.auth.getSession();
  session = data.session;
  $('pay-signin').classList.toggle('pay-hidden', !!session);
  $('pay-form').classList.toggle('pay-hidden', !session);
  if (!session) return;
  const { data: flags } = await sb.rpc('account_flags');
  if (flags && flags.is_owner) {
    $('pay-form').classList.add('pay-hidden');
    const host = document.querySelector('main') || document.body;
    if (!document.getElementById('owner-note')) {
      const n = document.createElement('div');
      n.id = 'owner-note';
      n.style.cssText = 'margin:22px auto;max-width:560px;padding:18px 20px;border:1px solid var(--line,#e6e6e6);border-radius:16px;font-size:15px;line-height:1.8;text-align:center';
      n.textContent = 'حسابك مستقل ومفتوح — مش محتاج اشتراك ولا تجديد.';
      host.prepend(n);
    }
    return;
  }
  const { data: rows } = await sb.from('payments').select('*').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(5);
  $('pay-history').innerHTML = (rows || []).map(r => {
    const st = r.status === 'approved' ? 'ok' : r.status === 'rejected' ? 'bad' : 'wait';
    const label = r.status === 'approved' ? 'مقبول' : r.status === 'rejected' ? ('مرفوض' + (r.reject_reason ? ': ' + r.reject_reason : '')) : 'تحت المراجعة';
    const when = new Date(r.created_at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
    return `<div class="pay-row"><span>${r.plan_id === 'annual' ? 'سنوي' : 'شهري'} · ${new Intl.NumberFormat('ar-EG').format(r.amount_egp)} ج.م</span><span class="pay-status ${st}" style="margin:0;padding:4px 10px;font-size:.85rem">${label}</span><span>${when}</span></div>`;
  }).join('');
}

$('pay-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!session) return;
  if (!file) { $('pay-msg').textContent = 'ارفع صورة التحويل الأول.'; return; }
  const btn = $('pay-submit');
  btn.disabled = true; btn.textContent = 'بنرفع…';
  try {
    const buf = await file.arrayBuffer();
    const hash = await sha256(buf);
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${session.user.id}/${Date.now()}-${hash.slice(0, 12)}.${ext}`;
    const up = await sb.storage.from('receipts').upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw up.error;

    const amount = PRICES[plan];
    const ins = await sb.from('payments').insert({
      user_id: session.user.id,
      plan_id: plan,
      amount_egp: amount,
      wallet: $('pay-wallet').value,
      sender_number: $('pay-sender').value.trim(),
      receipt_path: path,
      receipt_hash: hash,
      status: 'pending'
    }).select().maybeSingle();
    if (ins.error) throw ins.error;

    $('pay-msg').textContent = 'وصلنا الإيصال. هنراجعه ونفعّل الاشتراك، والمراجعة لحد ١٢ ساعة.';
    btn.textContent = 'تم الإرسال ✓';
    $('pay-form').reset();
    preview.classList.add('pay-hidden');
    file = null;
    await refresh();
  } catch (err) {
    const dup = /duplicate|unique/i.test(err.message || '');
    $('pay-msg').textContent = dup ? 'الإيصال ده اترفع قبل كده، متبعتوش مرتين.' : ('مش عارف أرفع الإيصال: ' + (err.message || 'خطأ غير معروف'));
    btn.disabled = false; btn.textContent = 'ابعت الإيصال للمراجعة';
    return;
  }
  btn.disabled = false;
});

refresh();
sb.auth.onAuthStateChange(() => refresh());
