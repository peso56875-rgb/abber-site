-- عبّر · subscription backend schema (Supabase / Postgres)
-- Free-tier only. No paid add-ons: RLS, triggers and functions all run on the free plan.
-- Run once in the SQL editor of a fresh project. Idempotent enough to re-run.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- settings
create table if not exists public.settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);

insert into public.settings (key, value) values
  ('price_monthly_egp', '430'::jsonb),
  ('price_annual_egp',  '4300'::jsonb),
  ('price_usd',         '8'::jsonb),
  ('fx_egp_per_usd',    '53.88'::jsonb),
  ('review_window_hours', '12'::jsonb),
  ('trial_limit_counts', '"cloud"'::jsonb),   -- "cloud" = only cloud translations; "all" = every translation
  ('trial_limit',        '2'::jsonb),
  ('grace_days',         '3'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- plans
create table if not exists public.plans (
  id                  text primary key,          -- free | monthly | annual
  name_ar             text not null,
  months              int  not null default 1,
  price_egp           int  not null default 0,
  price_usd           numeric(8,2) not null default 0,
  quota_translations  int  not null,             -- per period; -1 = unlimited
  daily_cap           int  not null,
  chars_limit         int  not null,
  devices_limit       int  not null,
  sort                int  not null default 0,
  is_active           boolean not null default true
);

insert into public.plans (id, name_ar, months, price_egp, price_usd, quota_translations, daily_cap, chars_limit, devices_limit, sort) values
  ('free',    'مجاني', 0, 0,    0,    2,   2,   500,  1, 1),
  ('monthly', 'برو شهري', 1, 430,  8,  300,  60, 3000, 3, 2),
  ('annual',  'برو سنوي', 12, 4300, 80, 3600, 60, 3000, 3, 3)
on conflict (id) do nothing;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text,
  full_name    text,
  avatar_url   text,
  trial_used   int  not null default 0,
  plan_id      text not null default 'free' references public.plans(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------- devices
create table if not exists public.devices (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  platform      text not null check (platform in ('web','android','windows','linux')),
  fingerprint   text not null,
  label         text,
  last_seen_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (user_id, fingerprint)
);

-- ---------------------------------------------------------------- subscriptions
create table if not exists public.subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  plan_id     text not null references public.plans(id),
  status      text not null default 'active' check (status in ('active','expired','canceled')),
  started_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  payment_id  uuid,
  created_at  timestamptz not null default now()
);
create index if not exists subscriptions_user_idx on public.subscriptions (user_id, expires_at desc);

-- ---------------------------------------------------------------- payments
create table if not exists public.payments (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles(id) on delete cascade,
  reference_code text not null unique,
  plan_id        text not null references public.plans(id),
  amount_egp     int  not null,
  wallet         text not null check (wallet in ('etisalat','orange')),
  sender_number  text,
  transfer_ref   text,
  receipt_path   text,
  receipt_hash   text,
  status         text not null default 'pending' check (status in ('pending','approved','rejected','expired')),
  reject_reason  text,
  reviewed_at    timestamptz,
  reviewed_by    uuid,
  created_at     timestamptz not null default now()
);
create unique index if not exists payments_one_open_idx
  on public.payments (user_id) where status = 'pending';
create unique index if not exists payments_receipt_once_idx
  on public.payments (receipt_hash) where receipt_hash is not null;
create index if not exists payments_status_idx on public.payments (status, created_at desc);

-- ---------------------------------------------------------------- usage
create table if not exists public.usage (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  day           date not null default (now() at time zone 'Africa/Cairo')::date,
  translations  int not null default 0,
  chars         int not null default 0,
  updated_at    timestamptz not null default now(),
  unique (user_id, day)
);

-- ---------------------------------------------------------------- admins + audit
create table if not exists public.admins (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  role     text not null default 'admin',
  added_at timestamptz not null default now()
);

create table if not exists public.audit (
  id          bigserial primary key,
  actor       uuid,
  action      text not null,
  target      text,
  meta        jsonb,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- profile bootstrap
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
          new.raw_user_meta_data->>'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- RLS
alter table public.profiles      enable row level security;
alter table public.devices       enable row level security;
alter table public.subscriptions enable row level security;
alter table public.payments      enable row level security;
alter table public.usage         enable row level security;
alter table public.plans         enable row level security;
alter table public.settings      enable row level security;
alter table public.admins        enable row level security;
alter table public.audit         enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;

-- plans + settings are readable by anyone (the site shows prices before sign-in)
drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans for select using (true);
drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select using (true);

drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles for select using (auth.uid() = id or public.is_admin());
drop policy if exists profiles_self_upd on public.profiles;
create policy profiles_self_upd on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists devices_self on public.devices;
create policy devices_self on public.devices for select using (auth.uid() = user_id or public.is_admin());
drop policy if exists devices_self_ins on public.devices;
create policy devices_self_ins on public.devices for insert with check (auth.uid() = user_id);

drop policy if exists subs_self on public.subscriptions;
create policy subs_self on public.subscriptions for select using (auth.uid() = user_id or public.is_admin());

drop policy if exists payments_self on public.payments;
create policy payments_self on public.payments for select using (auth.uid() = user_id or public.is_admin());
drop policy if exists payments_self_ins on public.payments;
create policy payments_self_ins on public.payments for insert with check (auth.uid() = user_id);

drop policy if exists usage_self on public.usage;
create policy usage_self on public.usage for select using (auth.uid() = user_id or public.is_admin());

drop policy if exists admins_self on public.admins;
create policy admins_self on public.admins for select using (auth.uid() = user_id);
drop policy if exists audit_admin on public.audit;
create policy audit_admin on public.audit for select using (public.is_admin());

-- no client writes to plans, settings, subscriptions, usage, audit: those go through
-- edge functions using the service role key, so the browser can never grant itself Pro.
