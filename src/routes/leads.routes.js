import { Router } from 'express';
import { validateLeadInput, isUUID, cleanString } from '../middleware/validate.js';
import {
  archiveLead,
  createLead,
  deleteLead,
  getLeadDetail,
  getLeadOrThrow,
  getLatestIcp,
  listLeads,
  recomputeQualification,
  recomputeSalesIntelligence,
  recomputeScore,
  restoreLead,
  runAndSaveWebsiteAudit,
  suppressLead,
  updateLead,
} from '../services/leads/lead-service.js';
import { analyzeImport, commitImport } from '../services/imports/csv-service.js';
import { generateOutreachDraft } from '../services/outreach/draft-service.js';
import { throwDbError } from '../database/db-errors.js';
import { QUALIFICATION_STATUSES } from '../services/leads/qualification-service.js';
import { LEAD_OUTCOMES, recordLeadOutcome } from '../services/leads/feedback-service.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

function requireId(req) {
  const { id } = req.params;
  if (!isUUID(id)) throw new ApiError(400, 'INVALID_ID', 'Invalid lead id.');
  return id;
}

router.get('/', asyncHandler(async (req, res) => {
  const result = await listLeads(req.supabase, req.user.id, req.query);
  return ok(res, result.data, 200, { pagination: result.pagination });
}));

router.post('/', asyncHandler(async (req, res) => {
  const { ok: valid, errors, value } = validateLeadInput(req.body, { partial: false });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });

  const result = await createLead(req.supabase, req.user.id, value);
  return ok(res, result.lead, 201, {
    duplicate_warnings: result.duplicate_warnings,
  });
}));

// CSV import — preview (default) or commit when mode === 'commit'.
router.post('/import', asyncHandler(async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const csvText = body.csv_text;
  if (typeof csvText !== 'string' || !csvText.trim()) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'CSV content is required.', { fields: { csv_text: 'CSV content is required.' } });
  }
  const meta = {
    csv_text: csvText,
    file_name: cleanString(body.file_name, 200) || 'import.csv',
    source_description: cleanString(body.source_description, 500),
  };
  if (body.mode === 'commit') {
    const result = await commitImport(req.supabase, req.user.id, meta);
    return ok(res, result, 201);
  }
  const preview = await analyzeImport(req.supabase, req.user.id, meta);
  return ok(res, preview, 200);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const detail = await getLeadDetail(req.supabase, req.user.id, id);
  return ok(res, detail);
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const { ok: valid, errors, value } = validateLeadInput(req.body, { partial: true });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  const { place_id: _placeId, confirm_duplicate: _confirm, ...updates } = value;
  if (Object.keys(updates).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'No valid fields were provided to update.');
  }
  const lead = await updateLead(req.supabase, req.user.id, id, value);
  return ok(res, lead);
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const result = await deleteLead(req.supabase, req.user.id, id);
  return ok(res, result);
}));

router.post('/:id/archive', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const lead = await archiveLead(req.supabase, req.user.id, id);
  return ok(res, lead);
}));

router.post('/:id/restore', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const lead = await restoreLead(req.supabase, req.user.id, id);
  return ok(res, lead);
}));

router.post('/:id/score', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const result = await recomputeScore(req.supabase, req.user.id, id);
  return ok(res, result);
}));

router.post('/:id/qualify', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const status = req.body?.qualification_status;
  if (status !== undefined && !QUALIFICATION_STATUSES.includes(status)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid qualification status.', { fields: { qualification_status: 'Invalid qualification status.' } });
  }
  const result = await recomputeQualification(req.supabase, req.user.id, id, status || null);
  return ok(res, result);
}));

router.post('/:id/website-audit', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const result = await runAndSaveWebsiteAudit(req.supabase, req.user.id, id);
  return ok(res, result);
}));

router.post('/:id/intelligence/recalculate', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const result = await recomputeSalesIntelligence(req.supabase, req.user.id, id);
  return ok(res, result);
}));

router.post('/:id/feedback', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const outcome = cleanString(body.outcome, 40);
  const channel = cleanString(body.channel, 30);
  const reason = cleanString(body.reason, 500);
  const notes = cleanString(body.notes, 2000);
  const allowedChannels = ['whatsapp', 'email', 'phone', 'meeting', 'referral', 'other'];
  const fields = {};
  if (!LEAD_OUTCOMES.includes(outcome)) fields.outcome = 'Choose a valid sales outcome.';
  if (channel && !allowedChannels.includes(channel)) fields.channel = 'Choose a valid contact channel.';
  if (Object.keys(fields).length) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields });
  }
  const result = await recordLeadOutcome(req.supabase, req.user.id, id, { outcome, channel: channel || null, reason: reason || null, notes: notes || null });
  return ok(res, result, 201);
}));

router.post('/:id/suppress', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const reason = cleanString(req.body?.reason, 500);
  const lead = await suppressLead(req.supabase, req.user.id, id, reason);
  return ok(res, lead);
}));

// AI / template outreach drafts — generated server-side, never auto-sent.
router.post('/:id/outreach-draft', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const lead = await getLeadOrThrow(req.supabase, req.user.id, id);
  if (lead.do_not_contact || lead.stage === 'Do Not Contact') {
    throw new ApiError(403, 'DO_NOT_CONTACT', 'Outreach is blocked because this lead is marked Do Not Contact.');
  }
  const icp = await getLatestIcp(req.supabase, req.user.id);
  const result = await generateOutreachDraft({ lead, icp });

  // Persist the latest draft in activity history so it is available on reload.
  const { error } = await req.supabase.from('lead_activities').insert({
    owner_id: req.user.id,
    lead_id: id,
    activity_type: 'outreach_draft',
    channel: result.provider,
    description: JSON.stringify({
      provider: result.provider,
      model: result.model,
      fallback_reason: result.fallback_reason,
      portfolio: result.portfolio,
      drafts: result.drafts,
    }),
  });
  if (error) throwDbError(error, 'Draft generated but could not be saved to activity history.');

  return ok(res, result);
}));

export default router;
