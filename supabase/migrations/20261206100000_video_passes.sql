-- 맞이록: per-event "영상 이용권" (Google Play one-time product, consumed after server verification).
-- One active pass per event. The raw purchase token is never stored, only its SHA-256.
-- event_id intentionally has no FK: the entitlement must survive an event row being re-registered.

create table if not exists public.video_passes (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.hosts(id) on delete cascade,
  event_id text not null,
  product_id text not null,
  purchase_token_hash text not null unique,
  order_id text,
  test_purchase boolean not null default false,
  consumed boolean not null default false,
  status text not null default 'active' check (status in ('active', 'refunded')),
  purchased_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists video_passes_one_active_per_event_idx
  on public.video_passes (event_id)
  where status = 'active';

create index if not exists video_passes_host_idx on public.video_passes (host_id);

alter table public.video_passes enable row level security;

-- No policies for anon/authenticated: only Edge Functions (service role) can read or write.
revoke all on table public.video_passes from anon, authenticated;
