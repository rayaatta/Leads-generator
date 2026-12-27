import { Router } from 'express';
import { getFeedbackSummary } from '../services/leads/feedback-service.js';
import { buildProspectingPlaybook } from '../services/leads/service-playbook.js';
import { asyncHandler, ok } from '../utils/http.js';

const router = Router();

router.get('/feedback-summary', asyncHandler(async (req, res) => {
  const summary = await getFeedbackSummary(req.supabase, req.user.id);
  return ok(res, { ...summary, service_playbook: buildProspectingPlaybook() });
}));

export default router;
