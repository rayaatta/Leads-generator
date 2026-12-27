import { Router } from 'express';
import { throwDbError } from '../database/db-errors.js';
import { asyncHandler, ok } from '../utils/http.js';

const router = Router();

// Import history (batches created by POST /api/leads/import with mode=commit).
router.get('/', asyncHandler(async (req, res) => {
  const { data, error } = await req.supabase
    .from('import_batches')
    .select('*')
    .eq('owner_id', req.user.id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throwDbError(error, 'Could not load import history.');
  return ok(res, data || []);
}));

export default router;
