import { Router } from 'express';
import { CONTACT_ACTIVITY_TYPES } from '../config/constants.js';
import { throwDbError } from '../database/db-errors.js';
import { getLeadOrThrow } from '../services/leads/lead-service.js';
import { isUUID, validateActivityInput } from '../middleware/validate.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

// Mounted at /api/leads/:id/activities
const router = Router({ mergeParams: true });

function requireIds(req) {
  if (!isUUID(req.params.id)) throw new ApiError(400, 'INVALID_ID', 'Invalid lead id.');
  return req.params.id;
}

router.get('/', asyncHandler(async (req, res) => {
  const leadId = requireIds(req);
  await getLeadOrThrow(req.supabase, req.user.id, leadId);
  const { data, error } = await req.supabase
    .from('lead_activities')
    .select('*')
    .eq('owner_id', req.user.id)
    .eq('lead_id', leadId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throwDbError(error, 'Could not load activities.');
  return ok(res, data || []);
}));

router.post('/', asyncHandler(async (req, res) => {
  const leadId = requireIds(req);
  const lead = await getLeadOrThrow(req.supabase, req.user.id, leadId);
  const { ok: valid, errors, value } = validateActivityInput(req.body);
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });

  const isContact = CONTACT_ACTIVITY_TYPES.includes(value.activity_type);
  const now = new Date().toISOString();

  const { data, error } = await req.supabase
    .from('lead_activities')
    .insert({
      owner_id: req.user.id,
      lead_id: leadId,
      activity_type: value.activity_type,
      channel: value.channel || value.activity_type,
      description: value.description,
    })
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not save activity.');

  // Update lead metadata: last contact date for real contact activities,
  // and optional explicit stage change from the UI. Never auto-sends anything.
  const leadUpdates = {};
  if (isContact) leadUpdates.last_contact_at = now;
  if (value.stage && value.stage !== lead.stage) {
    leadUpdates.stage = value.stage;
    if (value.stage === 'Do Not Contact') leadUpdates.do_not_contact = true;
    await req.supabase.from('lead_activities').insert({
      owner_id: req.user.id,
      lead_id: leadId,
      activity_type: 'stage_change',
      channel: null,
      description: `Stage changed from "${lead.stage}" to "${value.stage}".`,
    });
  }
  if (Object.keys(leadUpdates).length > 0) {
    leadUpdates.updated_at = now;
    await req.supabase.from('leads').update(leadUpdates)
      .eq('id', leadId).eq('owner_id', req.user.id);
  }

  return ok(res, data, 201);
}));

export default router;
