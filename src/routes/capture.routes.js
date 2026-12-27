import { Router } from 'express';
import { validateCaptureInput } from '../middleware/validate.js';
import { captureSignal } from '../services/signals/capture-service.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

// Quick-Capture: paste a URL (public metadata fetch) or raw text (social post,
// WhatsApp message, listing excerpt) and create a signal in the inbox.
router.post('/', asyncHandler(async (req, res) => {
  const { ok: valid, errors, value } = validateCaptureInput(req.body);
  if (!valid) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });
  }
  const result = await captureSignal(req.supabase, req.user.id, value);
  return ok(res, result.signal, 201, {
    candidate: result.candidate,
    fetch: result.fetch,
  });
}));

export default router;
