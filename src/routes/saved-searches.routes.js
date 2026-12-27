import { Router } from 'express';
import { throwDbError } from '../database/db-errors.js';
import { isUUID, validateSavedSearchInput } from '../middleware/validate.js';
import { findBuiltInPreset } from '../services/discovery/presets.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

function requireId(req) {
  const { id } = req.params;
  if (!isUUID(id)) throw new ApiError(400, 'INVALID_ID', 'Invalid saved search id.');
  return id;
}

async function findOwned(req, id) {
  const { data, error } = await req.supabase
    .from('saved_discovery_searches')
    .select('*')
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .maybeSingle();
  if (error) throwDbError(error, 'Could not load saved discovery search.');
  if (!data) throw new ApiError(404, 'SAVED_SEARCH_NOT_FOUND', 'Saved discovery search not found.');
  return data;
}

router.get('/', asyncHandler(async (req, res) => {
  const { data, error } = await req.supabase
    .from('saved_discovery_searches')
    .select('*')
    .eq('owner_id', req.user.id)
    .order('updated_at', { ascending: false });
  if (error) throwDbError(error, 'Could not load saved discovery searches.');
  return ok(res, data || []);
}));

router.post('/', asyncHandler(async (req, res) => {
  const { ok: valid, errors, value } = validateSavedSearchInput(req.body, { partial: false });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });

  let query = value.query;
  if (!query && value.preset_id) {
    const preset = findBuiltInPreset(value.preset_id);
    if (!preset) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Unknown preset id.', { fields: { preset_id: 'Unknown preset id.' } });
    }
    query = preset.query;
  }

  const { data, error } = await req.supabase
    .from('saved_discovery_searches')
    .insert({
      owner_id: req.user.id,
      name: value.name,
      preset_id: value.preset_id ?? null,
      category: value.category,
      location: value.location,
      query,
      filters: value.filters || {},
      is_pinned: value.is_pinned ?? false,
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new ApiError(409, 'SAVED_SEARCH_EXISTS', 'A saved search with this name already exists.');
    throwDbError(error, 'Could not save discovery search.');
  }
  return ok(res, data, 201);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const search = await findOwned(req, id);
  return ok(res, search);
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  await findOwned(req, id);
  const { ok: valid, errors, value } = validateSavedSearchInput(req.body, { partial: true });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  if (Object.keys(value).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'No valid fields were provided to update.');
  }
  value.updated_at = new Date().toISOString();

  const { data, error } = await req.supabase
    .from('saved_discovery_searches')
    .update(value)
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new ApiError(409, 'SAVED_SEARCH_EXISTS', 'A saved search with this name already exists.');
    throwDbError(error, 'Could not update saved discovery search.');
  }
  return ok(res, data);
}));

// Record that a saved search was run (counters only; results are never stored).
router.post('/:id/run', asyncHandler(async (req, res) => {
  const id = requireId(req);
  await findOwned(req, id);
  const raw = req.body?.result_count;
  let resultCount = null;
  if (raw !== undefined && raw !== null) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 10000) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'result_count must be a non-negative integer.', { fields: { result_count: 'Enter a valid count.' } });
    }
    resultCount = n;
  }
  const now = new Date().toISOString();
  const { data, error } = await req.supabase
    .from('saved_discovery_searches')
    .update({ last_run_at: now, last_result_count: resultCount, updated_at: now })
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not record saved search run.');
  return ok(res, data);
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  await findOwned(req, id);
  const { error } = await req.supabase
    .from('saved_discovery_searches')
    .delete()
    .eq('id', id)
    .eq('owner_id', req.user.id);
  if (error) throwDbError(error, 'Could not delete saved discovery search.');
  return ok(res, { id });
}));

export default router;
