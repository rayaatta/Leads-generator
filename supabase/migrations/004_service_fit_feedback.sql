-- Rayaatta internal-service fit feedback. Kept for future PostgreSQL migration;
-- the active application uses its local JSON store and does not execute SQL.
alter table public.lead_feedback
  add column if not exists suggested_service text,
  add column if not exists service_segment text;

create index if not exists lead_feedback_owner_service_idx
  on public.lead_feedback (owner_id, suggested_service, outcome);
