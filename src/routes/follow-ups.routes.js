import { Router } from 'express';
import { throwDbError } from '../database/db-errors.js';
import { getLeadOrThrow } from '../services/leads/lead-service.js';
import { isUUID, validateFollowUpInput } from '../middleware/validate.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

function nairobiDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(d);
}

function todayNairobi() {
  return nairobiDate(new Date().toISOString());
}

function bucketFor(task, today) {
  if (task.status === 'completed') return 'completed';
  if (task.status === 'cancelled') return 'cancelled';
  const d = nairobiDate(task.due_at);
  if (d < today) return 'overdue';
  if (d === today) return 'due_today';
  return 'upcoming';
}

router.get('/', asyncHandler(async (req, res) => {
  const ownerId = req.user.id;
  let query = req.supabase
    .from('follow_up_tasks')
    .select('*')
    .eq('owner_id', ownerId)
    .order('due_at', { ascending: true });
  if (req.query.lead_id) {
    if (!isUUID(req.query.lead_id)) throw new ApiError(400, 'INVALID_ID', 'Invalid lead id.');
    query = query.eq('lead_id', req.query.lead_id);
  }
  const { data: tasks, error } = await query;
  if (error) throwDbError(error, 'Could not load follow-ups.');

  const today = todayNairobi();
  const withBuckets = (tasks || []).map((t) => ({ ...t, bucket: bucketFor(t, today) }));

  if (req.query.summary === '1' || req.query.summary === 'true') {
    const counts = { overdue: 0, due_today: 0, upcoming: 0, completed: 0, cancelled: 0 };
    for (const t of withBuckets) counts[t.bucket] += 1;
    return ok(res, {
      counts: { ...counts, open: counts.overdue + counts.due_today + counts.upcoming },
    });
  }

  const { data: leads, error: leadError } = await req.supabase
    .from('leads')
    .select('id, business_name, stage, do_not_contact, phone, email, archived_at')
    .eq('owner_id', ownerId);
  if (leadError) throwDbError(leadError, 'Could not load leads for follow-ups.');
  const leadMap = new Map((leads || []).map((l) => [l.id, l]));

  const enriched = withBuckets.map((t) => {
    const lead = leadMap.get(t.lead_id);
    return {
      ...t,
      lead_name: lead?.business_name || 'Unknown lead',
      lead_stage: lead?.stage || null,
      lead_do_not_contact: Boolean(lead?.do_not_contact),
      lead_archived: Boolean(lead?.archived_at),
    };
  });

  const groups = {
    overdue: enriched.filter((t) => t.bucket === 'overdue'),
    due_today: enriched.filter((t) => t.bucket === 'due_today'),
    upcoming: enriched.filter((t) => t.bucket === 'upcoming'),
    completed: enriched.filter((t) => t.bucket === 'completed')
      .sort((a, b) => new Date(b.completed_at || b.due_at) - new Date(a.completed_at || a.due_at)),
    cancelled: enriched.filter((t) => t.bucket === 'cancelled'),
  };
  const counts = {
    overdue: groups.overdue.length,
    due_today: groups.due_today.length,
    upcoming: groups.upcoming.length,
    completed: groups.completed.length,
    cancelled: groups.cancelled.length,
    open: groups.overdue.length + groups.due_today.length + groups.upcoming.length,
  };

  return ok(res, enriched, 200, { groups, counts });
}));

router.post('/', asyncHandler(async (req, res) => {
  const { ok: valid, errors, value } = validateFollowUpInput(req.body, { partial: false });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });

  const lead = await getLeadOrThrow(req.supabase, req.user.id, value.lead_id);
  if (lead.do_not_contact || lead.stage === 'Do Not Contact') {
    throw new ApiError(409, 'DO_NOT_CONTACT', 'This lead is marked Do Not Contact. Follow-ups cannot be scheduled for it.');
  }

  const { data, error } = await req.supabase
    .from('follow_up_tasks')
    .insert({
      owner_id: req.user.id,
      lead_id: value.lead_id,
      title: value.title,
      notes: value.notes ?? null,
      due_at: value.due_at,
      status: 'pending',
    })
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not create follow-up.');
  return ok(res, { ...data, bucket: bucketFor(data, todayNairobi()) }, 201);
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!isUUID(id)) throw new ApiError(400, 'INVALID_ID', 'Invalid follow-up id.');
  const { ok: valid, errors, value } = validateFollowUpInput(req.body, { partial: true });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  if (Object.keys(value).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'No valid fields were provided to update.');
  }

  const { data: existing, error: findError } = await req.supabase
    .from('follow_up_tasks')
    .select('*')
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .maybeSingle();
  if (findError) throwDbError(findError, 'Could not load follow-up.');
  if (!existing) throw new ApiError(404, 'FOLLOW_UP_NOT_FOUND', 'Follow-up not found.');

  const updates = { ...value };
  if (value.status === 'completed') updates.completed_at = new Date().toISOString();
  else if (value.status === 'pending') updates.completed_at = null;

  const { data, error } = await req.supabase
    .from('follow_up_tasks')
    .update(updates)
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not update follow-up.');

  // Record meaningful changes on the lead timeline.
  if (value.status === 'completed') {
    await req.supabase.from('lead_activities').insert({
      owner_id: req.user.id,
      lead_id: existing.lead_id,
      activity_type: 'follow_up_completed',
      channel: null,
      description: `Follow-up completed: ${existing.title}`,
    });
  } else if (value.due_at && value.due_at !== existing.due_at) {
    await req.supabase.from('lead_activities').insert({
      owner_id: req.user.id,
      lead_id: existing.lead_id,
      activity_type: 'follow_up_rescheduled',
      channel: null,
      description: `Follow-up rescheduled: ${existing.title}`,
    });
  }

  return ok(res, { ...data, bucket: bucketFor(data, todayNairobi()) });
}));

export default router;
