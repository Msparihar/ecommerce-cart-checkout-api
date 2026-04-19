import type { ErrorCode } from '../types/domain.js';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, statusCode: number, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    // Restore prototype chain (required for instanceof checks with transpiled ES classes)
    Object.setPrototypeOf(this, new.target.prototype);
  }

  // ─── Static factories ───────────────────────────────────────────────────────

  static cartEmpty(): AppError {
    return new AppError('CART_EMPTY', 'Cart is empty', 400);
  }

  static cartNotFound(userId?: string): AppError {
    return new AppError(
      'CART_NOT_FOUND',
      userId ? `Cart not found for user: ${userId}` : 'Cart not found',
      400,
    );
  }

  static couponInvalid(details?: unknown): AppError {
    return new AppError('COUPON_INVALID', 'Coupon is invalid or does not exist', 400, details);
  }

  static couponExpired(): AppError {
    return new AppError('COUPON_EXPIRED', 'Coupon has expired', 400);
  }

  static couponRedeemed(): AppError {
    return new AppError('COUPON_REDEEMED', 'Coupon has already been redeemed', 400);
  }

  static couponNotOwned(): AppError {
    return new AppError(
      'COUPON_NOT_OWNED',
      'This coupon was issued to a different user',
      400,
    );
  }

  static idempotencyConflict(details?: unknown): AppError {
    return new AppError(
      'IDEMPOTENCY_CONFLICT',
      'A conflicting request was made with the same Idempotency-Key',
      409,
      details,
    );
  }

  static validationError(details?: unknown): AppError {
    return new AppError('VALIDATION_ERROR', 'Request validation failed', 400, details);
  }

  static unauthorized(): AppError {
    return new AppError('UNAUTHORIZED', 'Missing or invalid authorization token', 401);
  }

  static rateLimited(): AppError {
    return new AppError('RATE_LIMITED', 'Too many requests, please slow down', 429);
  }

  static internal(message = 'Internal server error'): AppError {
    return new AppError('INTERNAL', message, 500);
  }
}
