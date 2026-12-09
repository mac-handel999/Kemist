-- Structured locations, 2024 healthcare registry, and bounded admin aggregates.
-- Run once in the Supabase SQL Editor. Safe to re-run.

alter table public.facilities add column if not exists city text;
alter table public.facilities add column if not exists state text;
create index if not exists facilities_state_city_idx on public.facilities (state, city);

create table if not exists public.healthcare_registry (
  record_key text primary key,
  hcp_code text not null,
  name text not null,
  address text,
  state text,
  lga text,
  service_level text,
  source_year integer not null default 2024,
  imported_at timestamptz not null default now()
);
alter table public.healthcare_registry add column if not exists lga text;
create index if not exists healthcare_registry_state_idx on public.healthcare_registry (state);
create index if not exists healthcare_registry_state_lga_idx on public.healthcare_registry (state, lga);
create index if not exists healthcare_registry_name_idx on public.healthcare_registry (lower(name));
alter table public.healthcare_registry enable row level security;

create or replace function public.admin_facility_stats()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with by_type as (
    select type as value, count(*)::bigint as count
    from public.facilities group by type
  ), by_state as (
    select coalesce(nullif(trim(state), ''), 'Unknown') as value, count(*)::bigint as count
    from public.facilities group by 1
  ), by_location as (
    select
      coalesce(nullif(trim(city), ''), 'Unknown city') as city,
      coalesce(nullif(trim(state), ''), 'Unknown state') as state,
      count(*)::bigint as count
    from public.facilities
    group by 1, 2
  )
  select jsonb_build_object(
    'total', (select count(*) from public.facilities),
    'byType', coalesce((select jsonb_agg(jsonb_build_object('value', value, 'count', count) order by count desc) from by_type), '[]'::jsonb),
    'byState', coalesce((select jsonb_agg(jsonb_build_object('value', value, 'count', count) order by count desc) from by_state), '[]'::jsonb),
    'byLocation', coalesce((select jsonb_agg(jsonb_build_object('city', city, 'state', state, 'count', count) order by count desc) from by_location), '[]'::jsonb)
  );
$$;

create or replace function public.admin_medicine_stats()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with nafdac_status as (
    select coalesce(nullif(trim(status), ''), 'Unknown') as value, count(*)::bigint as count
    from public.drugs group by 1
  ), nafdac_manufacturers as (
    select coalesce(nullif(trim(manufacturer), ''), 'Unknown') as value, count(*)::bigint as count
    from public.drugs group by 1 order by count desc limit 20
  ), clinical_sources as (
    select coalesce(nullif(trim(source), ''), 'Unknown') as value, count(*)::bigint as count
    from public.clinical_info group by 1
  )
  select jsonb_build_object(
    'nafdac', jsonb_build_object(
      'total', (select count(*) from public.drugs),
      'byStatus', coalesce((select jsonb_agg(jsonb_build_object('value', value, 'count', count) order by count desc) from nafdac_status), '[]'::jsonb),
      'byManufacturer', coalesce((select jsonb_agg(jsonb_build_object('value', value, 'count', count) order by count desc) from nafdac_manufacturers), '[]'::jsonb)
    ),
    'clinical', jsonb_build_object(
      'totalIngredients', (select count(*) from public.clinical_info),
      'usFdaLabels', (select count(*) from public.clinical_info where source = 'openFDA' and jurisdiction = 'United States'),
      'bySource', coalesce((select jsonb_agg(jsonb_build_object('value', value, 'count', count) order by count desc) from clinical_sources), '[]'::jsonb)
    ),
    'images', jsonb_build_object(
      'totalDrugs', (select count(*) from public.drugs),
      'withImages', (select count(*) from public.drugs where image_url is not null),
      'coveragePercent', case when (select count(*) from public.drugs) = 0 then 0
        else round((select count(*) from public.drugs where image_url is not null)::numeric * 100 / (select count(*) from public.drugs))::integer end
    )
  );
$$;

revoke all on function public.admin_facility_stats() from public, anon, authenticated;
revoke all on function public.admin_medicine_stats() from public, anon, authenticated;
grant execute on function public.admin_facility_stats() to service_role;
grant execute on function public.admin_medicine_stats() to service_role;
