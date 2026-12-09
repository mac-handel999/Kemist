-- Kemist migration 013: current HFR registry records.
-- Run once after 012_admin_facilities.sql. Safe to re-run.

alter table public.healthcare_registry add column if not exists record_key text;
alter table public.healthcare_registry add column if not exists hfr_id text;
alter table public.healthcare_registry add column if not exists facility_category text;
alter table public.healthcare_registry add column if not exists lga text;
alter table public.healthcare_registry add column if not exists ward text;
alter table public.healthcare_registry add column if not exists ownership text;
alter table public.healthcare_registry add column if not exists operational_status text;
alter table public.healthcare_registry add column if not exists registration_status text;
alter table public.healthcare_registry add column if not exists license_status text;
alter table public.healthcare_registry add column if not exists accreditation_status text;
alter table public.healthcare_registry add column if not exists lat double precision;
alter table public.healthcare_registry add column if not exists lng double precision;
alter table public.healthcare_registry add column if not exists services jsonb not null default '[]'::jsonb;
alter table public.healthcare_registry add column if not exists verification_source text;
alter table public.healthcare_registry add column if not exists fetched_at timestamptz;

update public.healthcare_registry
set record_key = coalesce(hfr_id, '2024:' || hcp_code)
where record_key is null;

alter table public.healthcare_registry alter column record_key set not null;
do $$
declare
  existing_primary_key text;
begin
  select constraint_name
    into existing_primary_key
  from information_schema.table_constraints
  where table_schema = 'public'
    and table_name = 'healthcare_registry'
    and constraint_type = 'PRIMARY KEY';

  if existing_primary_key is not null then
    execute format('alter table public.healthcare_registry drop constraint %I', existing_primary_key);
  end if;

  alter table public.healthcare_registry add constraint healthcare_registry_pkey primary key (record_key);
end;
$$;

alter table public.healthcare_registry alter column source_year drop not null;
create unique index if not exists healthcare_registry_hfr_id_idx
  on public.healthcare_registry (hfr_id) where hfr_id is not null;
create index if not exists healthcare_registry_category_idx
  on public.healthcare_registry (facility_category);
create index if not exists healthcare_registry_lga_idx
  on public.healthcare_registry (lga);
create index if not exists healthcare_registry_status_idx
  on public.healthcare_registry (operational_status, registration_status);
