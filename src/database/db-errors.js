import { ApiError } from '../utils/http.js';

// Convert a storage-layer error into a safe ApiError. Keeps raw file/storage
// internals out of browser responses while preserving useful status codes.
export function throwDbError(error, fallbackMessage = 'Storage request failed.') {
  if (!error) return;
  const code = error.code || 'DB_ERROR';
  const message = error.message || fallbackMessage;
  if (code === '23505') {
    throw new ApiError(409, 'CONFLICT', 'A record with the same unique value already exists.', { db: message });
  }
  if (code === '23503') {
    throw new ApiError(400, 'INVALID_REFERENCE', 'Referenced record does not exist or is not accessible.');
  }
  if (code === '23514' || code === '22P02') {
    throw new ApiError(400, 'INVALID_INPUT', 'One or more values are invalid.');
  }
  if (code === 'PGRST116') {
    throw new ApiError(404, 'NOT_FOUND', 'Record not found.');
  }
  throw new ApiError(500, 'DATABASE_ERROR', fallbackMessage);
}
