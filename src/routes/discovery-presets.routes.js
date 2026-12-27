import { Router } from 'express';
import { throwDbError } from '../database/db-errors.js';
import { isUUID, validatePresetInput } from '../middleware/validate.js';
import {
  BUILT_IN_PRESETS,
  QUALIFICATION_CRITERIA,
  QUALIFICATION_RULES,
  QUICK_PRESETS,
  buildDiscoveryQuery,
  getDiscoveryPresetPayload,
} from '../services/discovery/presets.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

function requireId(req) {
  const { id } = req.params;
  if (!isUUID(id)) throw new ApiError(400, 'INVALID_ID', 'Invalid preset id.');
  return id;
}

function decorate(row) {
  return {
    ...row,
    built_in: false,
    query: buildDiscoveryQuery(row.category, row.location),
  };
}

// Built-in presets (code) merged with the owner's custom presets (DB).
router.get('/', asyncHandler(async (req, res) => {
  const { data, error } = await req.supabase
    .from('discovery_presets')
    .select('*')
    .eq('owner_id', req.user.id)
    .order('updated_at', { ascending: false });
  if (error) throwDbError(error, 'Could not load discovery presets.');

  let presets = [...BUILT_IN_PRESETS, ...(data || []).map(decorate)];
  if (req.query.category) {
    const cat = String(req.query.category).trim().toLowerCase();
    presets = presets.filter((p) => String(p.category).toLowerCase() === cat);
  }
  if (req.query.location) {
    const loc = String(req.query.location).trim().toLowerCase();
    presets = presets.filter((p) => String(p.location).toLowerCase() === loc);
  }

  const payload = getDiscoveryPresetPayload();
  return ok(res, {
    presets,
    quick_presets: QUICK_PRESETS,
    neighbourhoods: payload.neighbourhoods,
    categories: payload.categories,
    qualification_criteria: QUALIFICATION_CRITERIA,
    qualification_rules: QUALIFICATION_RULES,
  });
}));

router.post('/', asyncHandler(async (req, res) => {
  const { ok: valid, errors, value } = validatePresetInput(req.body, { partial: false });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });

  const { data, error } = await req.supabase
    .from('discovery_presets')
    .insert({
      owner_id: req.user.id,
      name: value.name,
      category: value.category,
      location: value.location,
      keywords: value.keywords || [],
      qualification_rules: value.qualification_rules || {},
      is_active: value.is_active ?? true,
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new ApiError(409, 'PRESET_EXISTS', 'A preset with this name already exists.');
    throwDbError(error, 'Could not create discovery preset.');
  }
  return ok(res, decorate(data), 201);
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const { ok: valid, errors, value } = validatePresetInput(req.body, { partial: true });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  if (Object.keys(value).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'No valid fields were provided to update.');
  }

  const { data: existing, error: findError } = await req.supabase
    .from('discovery_presets')
    .select('id')
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .maybeSingle();
  if (findError) throwDbError(findError, 'Could not load discovery preset.');
  if (!existing) throw new ApiError(404, 'PRESET_NOT_FOUND', 'Discovery preset not found.');

  value.updated_at = new Date().toISOString();
  const { data, error } = await req.supabase
    .from('discovery_presets')
    .update(value)
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new ApiError(409, 'PRESET_EXISTS', 'A preset with this name already exists.');
    throwDbError(error, 'Could not update discovery preset.');
  }
  return ok(res, decorate(data));
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const id = requireId(req);
  const { data: existing, error: findError } = await req.supabase
    .from('discovery_presets')
    .select('id')
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .maybeSingle();
  if (findError) throwDbError(findError, 'Could not load discovery preset.');
  if (!existing) throw new ApiError(404, 'PRESET_NOT_FOUND', 'Discovery preset not found.');

  const { error } = await req.supabase
    .from('discovery_presets')
    .delete()
    .eq('id', id)
    .eq('owner_id', req.user.id);
  if (error) throwDbError(error, 'Could not delete discovery preset.');
  return ok(res, { id });
}));

export default router;
