import { Router } from 'express';
import { validateAgentSettingsInput } from '../middleware/validate.js';
import {
  getAgentSettings,
  listAgentRuns,
  runAgentNow,
  updateAgentSettings,
} from '../services/agentRunner.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

router.get('/', asyncHandler(async (req, res) => {
  const runs = await listAgentRuns(req.supabase, req.user.id, { limit: req.query.limit });
  return ok(res, runs);
}));

router.get('/settings', asyncHandler(async (req, res) => {
  const settings = await getAgentSettings(req.supabase, req.user.id);
  return ok(res, settings);
}));

async function saveSettings(req, res) {
  const { ok: valid, errors, value } = validateAgentSettingsInput(req.body, { partial: true });
  if (!valid) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  }
  if (Object.keys(value).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'No valid fields were provided to update.');
  }
  const settings = await updateAgentSettings(req.supabase, req.user.id, value);
  return ok(res, settings);
}

router.patch('/settings', asyncHandler(saveSettings));
router.put('/settings', asyncHandler(saveSettings));

router.post('/run-now', asyncHandler(async (req, res) => {
  const settings = await getAgentSettings(req.supabase, req.user.id);
  const run = await runAgentNow(req.supabase, req.user.id, {
    settings,
    sourceHandlers: req.app?.locals?.agentSourceHandlers || {},
  });
  return ok(res, run, 200);
}));

export default router;
