import { Router } from 'express';
import { getDefaultStore } from '../database/json-store.js';
import { asyncHandler, ok } from '../utils/http.js';

const router = Router();

// Safe, secret-free overview of the local JSON data file for Settings.
router.get('/', asyncHandler(async (req, res) => {
  const store = req.store || getDefaultStore();
  const status = await store.getStatus();
  return ok(res, status);
}));

export default router;
