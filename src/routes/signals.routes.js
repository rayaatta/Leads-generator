import { Router } from 'express';
import { throwDbError } from '../database/db-errors.js';
import {
  isUUID,
  validateLeadInput,
  validateSignalUpdateInput,
  cleanString,
} from '../middleware/validate.js';
import { SIGNAL_STATUSES, SIGNAL_STRENGTHS } from '../config/constants.js';
import { createLead } from '../services/leads/lead-service.js';
import { computeIntentScore } from '../sources/intent-rules.js';
import { scoreStoredSignal } from '../services/signals/signal-scoring.js';
import { DIRECTORY_SOURCE_TYPES } from '../sources/intent-rules.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

function requireId(req) {
  const { id } = req.params;
  if (!isUUID(id)) throw new ApiError(400, 'INVALID_ID', 'Invalid signal id.');
  return id;
}

async function findOwnedSignal(req, id) {
  const { data, error } = await req.supabase
    .from('lead_signals')
    .select('*')
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .maybeSingle();
  if (error) throwDbError(error, 'Could not load signal.');
  if (!data) throw new ApiError(404, 'SIGNAL_NOT_FOUND', 'Signal not found.');
  return data;
}

router.get('/', asyncHandler(async (req, res) => {
  let q = req.supabase
    .from('lead_signals')
    .select('*')
    .eq('owner_id', req.user.id);

  if (req.query.status) {
    if (!SIGNAL_STATUSES.includes(req.query.status)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid status filter.', { fields: { status: 'Invalid signal status.' } });
    }
    q = q.eq('status', req.query.status);
  }
  if (req.query.source_type) {
    q = q.eq('source_type', cleanString(req.query.source_type, 40));
  }
  if (req.query.signal_strength && !SIGNAL_STRENGTHS.includes(req.query.signal_strength)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid signal strength filter.', { fields: { signal_strength: 'Invalid signal strength.' } });
  }
  if (req.query.lead_id) {
    if (!isUUID(req.query.lead_id)) throw new ApiError(400, 'INVALID_ID', 'Invalid lead id.');
    q = q.eq('lead_id', req.query.lead_id);
  }
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 100));
  q = q.order('created_at', { ascending: false }).limit(limit);

  const { data, error } = await q;
  if (error) throwDbError(error, 'Could not load signals.');
  // Recompute the visible scores from current rules so existing inbox records
  // are corrected immediately after an upgrade, even if they were saved with
  // old discovery-time recency or website-presence scoring.
  let signals = (data || []).map((signal) => scoreStoredSignal(signal));
  if (req.query.signal_strength) {
    signals = signals.filter((signal) => signal.signal_strength === req.query.signal_strength);
  }
  return ok(res, signals);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const signal = await findOwnedSignal(req, id);
  return ok(res, scoreStoredSignal(signal));
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  await findOwnedSignal(req, id);
  const { ok: valid, errors, value } = validateSignalUpdateInput(req.body);
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  if (Object.keys(value).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'No valid fields were provided to update.');
  }
  value.updated_at = new Date().toISOString();
  const { data, error } = await req.supabase
    .from('lead_signals')
    .update(value)
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not update signal.');
  return ok(res, data);
}));

async function dismissSignal(req, res) {
  const id = requireId(req);
  await findOwnedSignal(req, id);
  const reason = cleanString(req.body?.reason ?? req.body?.dismiss_reason, 500) || null;
  const now = new Date().toISOString();
  const { data, error } = await req.supabase
    .from('lead_signals')
    .update({
      status: 'dismissed',
      dismiss_reason: reason,
      updated_at: now,
    })
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not dismiss signal.');
  return ok(res, data);
}

router.post('/:id/dismiss', asyncHandler(dismissSignal));
// Alias matching the "Not a Fit" UI action.
router.post('/:id/not-a-fit', asyncHandler(dismissSignal));

router.post('/:id/add-to-crm', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const signal = await findOwnedSignal(req, id);
  if (signal.lead_id) {
    throw new ApiError(409, 'SIGNAL_ALREADY_ADDED', 'This signal has already been added to the CRM.', {
      lead_id: signal.lead_id,
    });
  }

  const { ok: valid, errors, value } = validateLeadInput(req.body || {}, { partial: true });
  if (!valid) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  }

  const hints = signal.contact_hints && typeof signal.contact_hints === 'object' ? signal.contact_hints : {};
  const fallbackTitle = String(signal.title || '').trim();
  let businessName = value.business_name
    || (fallbackTitle.length >= 2 ? fallbackTitle : '')
    || (signal.source_name && String(signal.source_name).length >= 2 ? String(signal.source_name) : '')
    || 'Captured lead';
  if (businessName.length < 2) businessName = 'Captured lead';

  const intentText = [signal.title, signal.snippet, value.intent_signal]
    .filter(Boolean).join('\n');
  const sourceType = value.source_type || signal.source_type || 'quick_capture';
  const signalDate = value.signal_date ?? (DIRECTORY_SOURCE_TYPES.has(sourceType) ? null : signal.signal_date ?? null);
  const intentScore = computeIntentScore({
    text: intentText,
    signal_date: signalDate,
    signal_date_is_observed: !DIRECTORY_SOURCE_TYPES.has(sourceType),
    contact_hints: hints,
    phone: value.phone ?? signal.phone_normalized ?? signal.phone ?? null,
    email: value.email ?? signal.email ?? null,
    website_url: value.website_url ?? signal.website_url ?? null,
    website_status: value.website_status ?? signal.website_status ?? null,
    source_type: sourceType,
  }).score;

  const leadInput = {
    ...value,
    business_name: businessName,
    category: value.category || 'Uncategorized',
    area: value.area || 'Kampala',
    phone: value.phone ?? (Array.isArray(hints.phones) ? hints.phones[0] : null) ?? null,
    phone_normalized: value.phone_normalized ?? signal.phone_normalized ?? null,
    email: value.email ?? (Array.isArray(hints.emails) ? hints.emails[0] : null) ?? null,
    website_url: value.website_url ?? signal.website_url ?? null,
    website_status: value.website_status ?? signal.website_status ?? undefined,
    website_audit: signal.website_audit || null,
    website_audit_at: signal.website_audit?.checked_at || null,
    source_metadata: {
      ...(value.source_metadata || {}),
      ...(signal.website_lookup?.website_url ? { website_lookup_url: signal.website_lookup.website_url } : {}),
      ...(signal.website_lookup?.status ? { website_lookup_status: signal.website_lookup.status } : {}),
      ...(signal.website_lookup?.confidence ? { website_lookup_confidence: signal.website_lookup.confidence } : {}),
      ...(signal.website_lookup?.checked_at ? { website_lookup_checked_at: signal.website_lookup.checked_at } : {}),
    },
    address: value.address ?? signal.address ?? null,
    category_group: value.category_group ?? signal.category_group ?? null,
    area: value.area ?? signal.area ?? null,
    has_whatsapp: value.has_whatsapp ?? signal.has_whatsapp ?? false,
    last_review_date: value.last_review_date ?? signal.last_review_date ?? null,
    license_status: value.license_status ?? signal.license_status ?? null,
    source_type: sourceType,
    source_url: value.source_url ?? signal.source_url ?? null,
    intent_signal: intentText || null,
    signal_date: signalDate,
    intent_score: intentScore,
    not_a_fit_reason: value.not_a_fit_reason ?? null,
  };

  const result = await createLead(req.supabase, req.user.id, leadInput);
  const now = new Date().toISOString();
  const { data: updatedSignal, error: updateError } = await req.supabase
    .from('lead_signals')
    .update({ status: 'saved', lead_id: result.lead.id, updated_at: now })
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .select('*')
    .single();
  if (updateError) throwDbError(updateError, 'Lead was created but the signal could not be marked as saved.');

  return ok(res, { signal: updatedSignal, lead: result.lead }, 201, {
    duplicate_warnings: result.duplicate_warnings,
  });
}));

export default router;
