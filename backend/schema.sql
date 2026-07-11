create extension if not exists pgcrypto;

create table if not exists public.solutions (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null,
  level_id text not null,
  kind text not null check (kind in ('first', 'best')),
  descriptor jsonb not null,
  tiles integer not null check (tiles >= 0),
  buildings integer not null check (buildings >= 0),
  rate integer not null check (rate >= 0),
  state_hash text not null,
  created_at timestamptz not null default now(),
  unique (device_id, level_id, kind)
);

create index if not exists solutions_histogram_idx on public.solutions (level_id, kind, tiles, buildings, rate);
alter table public.solutions enable row level security;

-- Submission is deliberately edge-function-only. Clients may read anonymized
-- histogram buckets, but never raw device identifiers or descriptors.
create or replace view public.level_histograms with (security_invoker = true) as
select level_id, kind, metric, bucket, count(*)::integer as count
from (
  select level_id, kind, 'tiles'::text metric, width_bucket(tiles, 0, 80, 20) bucket from public.solutions
  union all
  select level_id, kind, 'buildings', width_bucket(buildings, 0, 30, 15) from public.solutions
  union all
  select level_id, kind, 'rate', width_bucket(rate, 0, 80, 20) from public.solutions
) samples
group by level_id, kind, metric, bucket;

grant select on public.level_histograms to anon, authenticated;

-- V2 mechanism submissions are isolated from the legacy throughput table so
-- existing rows remain queryable without mixing incompatible score meanings.
create table if not exists public.mechanism_solutions (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null,
  level_id text not null,
  kind text not null check (kind in ('first', 'best')),
  descriptor_version integer not null check (descriptor_version = 2),
  descriptor jsonb not null,
  part_count integer not null check (part_count >= 0),
  footprint integer not null check (footprint >= 0),
  completion_ticks integer not null check (completion_ticks >= 0),
  fuel_consumed integer not null check (fuel_consumed >= 0),
  jam_ticks integer not null check (jam_ticks >= 0),
  state_hash text not null,
  created_at timestamptz not null default now(),
  unique (device_id, level_id, kind)
);

create index if not exists mechanism_histogram_idx on public.mechanism_solutions (level_id, kind, part_count, footprint, completion_ticks);
alter table public.mechanism_solutions enable row level security;

create or replace view public.mechanism_histograms with (security_invoker = true) as
select level_id, kind, metric, bucket, count(*)::integer as count
from (
  select level_id, kind, 'parts'::text metric, width_bucket(part_count, 0, 40, 20) bucket from public.mechanism_solutions
  union all select level_id, kind, 'footprint', width_bucket(footprint, 0, 80, 20) from public.mechanism_solutions
  union all select level_id, kind, 'time', width_bucket(completion_ticks, 0, 3000, 20) from public.mechanism_solutions
  union all select level_id, kind, 'fuel', width_bucket(fuel_consumed, 0, 30, 15) from public.mechanism_solutions
  union all select level_id, kind, 'jams', width_bucket(jam_ticks, 0, 1000, 20) from public.mechanism_solutions
) samples group by level_id, kind, metric, bucket;

grant select on public.mechanism_histograms to anon, authenticated;
