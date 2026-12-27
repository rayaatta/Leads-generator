// Small HTTP helpers shared by routes and services.

export class ApiError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// Wraps an async Express handler so rejected promises reach the error handler.
export function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// Consistent success envelope: { data, ...extra }
export function ok(res, data, status = 200, extra = {}) {
  return res.status(status).json({ data, ...extra });
}
