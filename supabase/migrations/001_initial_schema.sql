-- ============================================================================
-- Rayaatta Leads — initial database schema
-- PostgreSQL / Supabase. Run in Supabase SQL Editor or via Supabase CLI.
-- Every table has Row Level Security enabled: users can only access rows
-- where owner_id = auth.uid() (profiles: id = auth.uid()).
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Utility: keep updated_at fresh
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles — one row per auth user
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  email text,
  created_at timestamptz not null default now()
);

-- Automatically create a profile when a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name, email)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    new.email
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- leads
-- ---------------------------------------------------------------------------
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null check (char_length(trim(business_name)) > 0),
  category text not null,
  area text not null,
  address text,
  phone text,
  email text,
  website_url text,
  social_url text,
  source_type text not null default 'manual'
    check (source_type in ('manual', 'csv', 'google_places')),
  source_url text,
  website_status text not null default 'not_verified'
    check (website_status in ('not_verified', 'no_website', 'exists', 'needs_improvement', 'unavailable')),
  verified_at timestamptz,
  opportunity_score integer not null default 0
    check (opportunity_score >= 0 and opportunity_score <= 100),
  score_reasons jsonb not null default '{}'::jsonb,
  stage text not null default 'New'
    check (stage in (
      'New', 'Researching', 'Ready to Contact', 'Contacted', 'Responded',
      'Interested', 'Proposal Sent', 'Won', 'Lost', 'Do Not Contact'
    )),
  notes text,
  do_not_contact boolean not null default false,
  website_assessment jsonb not null default '{}'::jsonb,
  assessment_notes text,
  proposal_amount numeric(12, 2) check (proposal_amount is null or proposal_amount >= 0),
  proposal_notes text,
  last_contact_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists leads_owner_id_idx on public.leads (owner_id);
create index if not exists leads_owner_stage_idx on public.leads (owner_id, stage);
create index if not exists leads_owner_created_idx on public.leads (owner_id, created_at desc);
create index if not exists leads_owner_score_idx on public.leads (owner_id, opportunity_score desc);
create index if not exists leads_owner_active_idx on public.leads (owner_id) where archived_at is null;

drop trigger if exists leads_set_updated_at on public.leads;
create trigger leads_set_updated_at
  before update on public.leads
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- lead_activities — contact history / notes / audit trail
-- ---------------------------------------------------------------------------
create table if not exists public.lead_activities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  activity_type text not null,
  channel text,
  description text not null,
  created_at timestamptz not null default now()
);

create index if not exists lead_activities_lead_idx on public.lead_activities (lead_id, created_at desc);
create index if not exists lead_activities_owner_idx on public.lead_activities (owner_id, created_at desc);

-- ---------------------------------------------------------------------------
-- follow_up_tasks
-- ---------------------------------------------------------------------------
create table if not exists public.follow_up_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  notes text,
  due_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'cancelled')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists follow_up_tasks_owner_due_idx on public.follow_up_tasks (owner_id, status, due_at);
create index if not exists follow_up_tasks_lead_idx on public.follow_up_tasks (lead_id);

drop trigger if exists follow_up_tasks_set_updated_at on public.follow_up_tasks;
create trigger follow_up_tasks_set_updated_at
  before update on public.follow_up_tasks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- google_place_refs — only the Place ID reference is stored
-- ---------------------------------------------------------------------------
create table if not exists public.google_place_refs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  place_id text not null,
  created_at timestamptz not null default now(),
  unique (owner_id, lead_id, place_id)
);

create index if not exists google_place_refs_owner_idx on public.google_place_refs (owner_id);
create index if not exists google_place_refs_lead_idx on public.google_place_refs (lead_id);

-- ---------------------------------------------------------------------------
-- import_batches — CSV import history
-- ---------------------------------------------------------------------------
create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  file_name text not null,
  source_description text,
  rows_imported integer not null default 0 check (rows_imported >= 0),
  rows_rejected integer not null default 0 check (rows_rejected >= 0),
  created_at timestamptz not null default now()
);

create index if not exists import_batches_owner_idx on public.import_batches (owner_id, created_at desc);

-- ---------------------------------------------------------------------------
-- icp_profiles — Ideal Customer Profile settings
-- ---------------------------------------------------------------------------
create table if not exists public.icp_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  profile_name text not null default 'Default ICP',
  industries text[] not null default '{}',
  locations text[] not null default '{}',
  target_conditions text[] not null default '{}',
  target_services text[] not null default '{}',
  target_business_types text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists icp_profiles_owner_idx on public.icp_profiles (owner_id);

drop trigger if exists icp_profiles_set_updated_at on public.icp_profiles;
create trigger icp_profiles_set_updated_at
  before update on public.icp_profiles
  for each row execute function public.set_updated_at();

-- ============================================================================
-- Row Level Security
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.leads enable row level security;
alter table public.lead_activities enable row level security;
alter table public.follow_up_tasks enable row level security;
alter table public.google_place_refs enable row level security;
alter table public.import_batches enable row level security;
alter table public.icp_profiles enable row level security;

-- profiles policies
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (id = auth.uid());
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (id = auth.uid());
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- Generic owner policies (applied table by table for clarity)
do $$
declare
  t text;
begin
  foreach t in array array[
    'leads', 'lead_activities', 'follow_up_tasks',
    'google_place_refs', 'import_batches', 'icp_profiles'
  ]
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
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;
