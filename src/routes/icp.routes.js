import { Router } from 'express';
import { throwDbError } from '../database/db-errors.js';
import { isUUID, validateIcpInput } from '../middleware/validate.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

router.get('/', asyncHandler(async (req, res) => {
  const { data, error } = await req.supabase
    .from('icp_profiles')
    .select('*')
    .eq('owner_id', req.user.id)
    .order('updated_at', { ascending: false });
  if (error) throwDbError(error, 'Could not load ICP profiles.');
  return ok(res, data || []);
}));

router.post('/', asyncHandler(async (req, res) => {
  const { ok: valid, errors, value } = validateIcpInput(req.body, { partial: false });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  const { data, error } = await req.supabase
    .from('icp_profiles')
    .insert({
      owner_id: req.user.id,
      profile_name: value.profile_name,
      industries: value.industries || [],
      locations: value.locations || [],
      target_conditions: value.target_conditions || [],
      target_services: value.target_services || [],
      target_business_types: value.target_business_types || [],
    })
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not create ICP profile.');
  return ok(res, data, 201);
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!isUUID(id)) throw new ApiError(400, 'INVALID_ID', 'Invalid ICP profile id.');
  const { ok: valid, errors, value } = validateIcpInput(req.body, { partial: true });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  if (Object.keys(value).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'No valid fields were provided to update.');
  }
  value.updated_at = new Date().toISOString();

  const { data: existing, error: findError } = await req.supabase
    .from('icp_profiles')
    .select('id')
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .maybeSingle();
  if (findError) throwDbError(findError, 'Could not load ICP profile.');
  if (!existing) throw new ApiError(404, 'ICP_NOT_FOUND', 'ICP profile not found.');

  const { data, error } = await req.supabase
    .from('icp_profiles')
    .update(value)
    .eq('id', id)
    .eq('owner_id', req.user.id)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not update ICP profile.');
  return ok(res, data);
}));

export default router;
