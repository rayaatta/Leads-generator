-- Rayaatta Leads — sales intelligence, verified decision-maker data & outcome learning.
-- Run after migrations 001 and 002. Existing lead scores remain unchanged.

alter table public.leads
  add column if not exists sales_intelligence jsonb not null default '{}'::jsonb,
  add column if not exists website_audit jsonb,
  add column if not exists website_audit_at timestamptz,
  add column if not exists contact_verified_at timestamptz,
  add column if not exists decision_maker_name text,
  add column if not exists decision_maker_title text,
  add column if not exists decision_maker_source_url text,
  add column if not exists decision_maker_verified_at timestamptz;

alter table public.leads
  drop constraint if exists leads_sales_intelligence_object_check;
alter table public.leads
  add constraint leads_sales_intelligence_object_check
    check (jsonb_typeof(sales_intelligence) = 'object');

create index if not exists leads_owner_sales_priority_idx
  on public.leads (owner_id, ((sales_intelligence ->> 'overall_score')::integer) desc)
  where archived_at is null;

create table if not exists public.lead_feedback (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  outcome text not null check (outcome in (
    'positive_reply', 'meeting_booked', 'proposal_requested', 'won',
    'not_interested', 'no_response', 'bad_contact', 'not_fit'
  )),
  outcome_label text not null,
  channel text,
  reason text,
  notes text,
  category text,
  area text,
  source_type text not null default 'manual',
  suggested_service text,
  service_segment text,
  created_at timestamptz not null default now()
);

create index if not exists lead_feedback_owner_created_idx
  on public.lead_feedback (owner_id, created_at desc);
create index if not exists lead_feedback_owner_category_idx
  on public.lead_feedback (owner_id, category, outcome);
create index if not exists lead_feedback_owner_source_idx
  on public.lead_feedback (owner_id, source_type, outcome);

alter table public.lead_feedback enable row level security;
drop policy if exists lead_feedback_select_own on public.lead_feedback;
create policy lead_feedback_select_own on public.lead_feedback
  for select using (owner_id = auth.uid());
drop policy if exists lead_feedback_insert_own on public.lead_feedback;
create policy lead_feedback_insert_own on public.lead_feedback
  for insert with check (owner_id = auth.uid());
drop policy if exists lead_feedback_update_own on public.lead_feedback;
create policy lead_feedback_update_own on public.lead_feedback
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists lead_feedback_delete_own on public.lead_feedback;
create policy lead_feedback_delete_own on public.lead_feedback
  for delete using (owner_id = auth.uid());

grant select, insert, update, delete on public.lead_feedback to authenticated;
revoke all on public.lead_feedback from anon;
