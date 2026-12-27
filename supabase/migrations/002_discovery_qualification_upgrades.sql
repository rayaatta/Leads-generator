-- ============================================================================
-- Rayaatta Leads — migration 002: discovery & qualification upgrades
-- PostgreSQL / Supabase. Run AFTER 001_initial_schema.sql.
-- Adds:
--   * lead source metadata + qualification metadata columns
--   * discovery_presets (owner-scoped custom presets; built-ins live in code)
--   * saved_discovery_searches (owner-scoped saved searches)
-- Keeps RLS enabled with owner-only policies on every new table.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- leads — source & qualification metadata
-- ---------------------------------------------------------------------------
alter table public.leads
  add column if not exists source_preset_id text,
  add column if not exists source_query text,
  add column if not exists source_metadata jsonb not null default '{}'::jsonb,
  add column if not exists qualification_status text not null default 'unreviewed'
    check (qualification_status in (
      'unreviewed', 'likely_needs_website', 'needs_review', 'unlikely'
    )),
  add column if not exists qualification_score integer not null default 0
    check (qualification_score >= 0 and qualification_score <= 100),
  add column if not exists qualification_reasons jsonb not null default '{}'::jsonb,
  add column if not exists qualification_updated_at timestamptz;

-- Existing rows keep defaults; only non-Google source metadata should be stored.
alter table public.leads
  drop constraint if exists leads_source_metadata_object_check;
alter table public.leads
  add constraint leads_source_metadata_object_check
    check (jsonb_typeof(source_metadata) = 'object');
alter table public.leads
  drop constraint if exists leads_qualification_reasons_object_check;
alter table public.leads
  add constraint leads_qualification_reasons_object_check
    check (jsonb_typeof(qualification_reasons) = 'object');

create index if not exists leads_owner_qualification_idx
  on public.leads (owner_id, qualification_status, qualification_score desc);
create index if not exists leads_owner_source_preset_idx
  on public.leads (owner_id, source_preset_id) where source_preset_id is not null;

-- ---------------------------------------------------------------------------
-- discovery_presets — user-created reusable search presets
-- Built-in presets are shipped as code (src/services/discovery/presets.js)
-- and are not duplicated here. Rows in this table are custom presets only.
-- ---------------------------------------------------------------------------
create table if not exists public.discovery_presets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  category text not null check (char_length(trim(category)) > 0),
  location text not null check (char_length(trim(location)) > 0),
  keywords text[] not null default '{}',
  qualification_rules jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, name)
);

create index if not exists discovery_presets_owner_idx
  on public.discovery_presets (owner_id, updated_at desc);

drop trigger if exists discovery_presets_set_updated_at on public.discovery_presets;
create trigger discovery_presets_set_updated_at
  before update on public.discovery_presets
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- saved_discovery_searches — owner-scoped saved discovery searches
-- Only the search definition and run counters are stored; Google Places
-- results are never persisted here.
-- ---------------------------------------------------------------------------
create table if not exists public.saved_discovery_searches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  preset_id text,
  category text not null check (char_length(trim(category)) > 0),
  location text not null check (char_length(trim(location)) > 0),
  query text not null check (char_length(trim(query)) > 0),
  filters jsonb not null default '{}'::jsonb,
  is_pinned boolean not null default false,
  last_run_at timestamptz,
  last_result_count integer check (last_result_count is null or last_result_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, name)
);

create index if not exists saved_discovery_searches_owner_idx
  on public.saved_discovery_searches (owner_id, updated_at desc);
create index if not exists saved_discovery_searches_owner_pinned_idx
  on public.saved_discovery_searches (owner_id, is_pinned, updated_at desc);

alter table public.saved_discovery_searches
  drop constraint if exists saved_discovery_searches_filters_object_check;
alter table public.saved_discovery_searches
  add constraint saved_discovery_searches_filters_object_check
    check (jsonb_typeof(filters) = 'object');

drop trigger if exists saved_discovery_searches_set_updated_at on public.saved_discovery_searches;
create trigger saved_discovery_searches_set_updated_at
  before update on public.saved_discovery_searches
  for each row execute function public.set_updated_at();

-- ============================================================================
-- Row Level Security — owner-only policies, same pattern as 001
-- ============================================================================
alter table public.discovery_presets enable row level security;
alter table public.saved_discovery_searches enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['discovery_presets', 'saved_discovery_searches']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format(
      'create policy %I on public.%I for select using (owner_id = auth.uid())',
      t || '_select_own', t
    );
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format(
      'create policy %I on public.%I for insert with check (owner_id = auth.uid())',
      t || '_insert_own', t
    );
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format(
      'create policy %I on public.%I for update using (owner_id = auth.uid()) with check (owner_id = auth.uid())',
      t || '_update_own', t
    );
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format(
      'create policy %I on public.%I for delete using (owner_id = auth.uid())',
      t || '_delete_own', t
    );
  end loop;
end $$;

-- Privileges: authenticated users only (anon has no table access).
grant select, insert, update, delete on public.discovery_presets to authenticated;
grant select, insert, update, delete on public.saved_discovery_searches to authenticated;
revoke all on public.discovery_presets from anon;
revoke all on public.saved_discovery_searches from anon;
