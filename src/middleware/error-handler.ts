import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

interface ErrorResponse {
  data: null;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/**
 * Registers Fastify's global error handler.
 * - AppError → typed JSON with correct HTTP status
 * - ZodError → wrapped as VALIDATION_ERROR (400)
 * - Everything else → 500, stack trace never leaked to client
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler(
    (err: Error, request: FastifyRequest, reply: FastifyReply): void => {
      // ZodError (thrown from route schema validation or service code)
      if (err instanceof ZodError) {
        const appErr = AppError.validationError(err.flatten());
        const body: ErrorResponse = {
          data: null,
          error: {
            code: appErr.code,
            message: appErr.message,
            details: appErr.details,
          },
        };
        reply.status(400).send(body);
        return;
      }

      // Known domain error
      if (err instanceof AppError) {
        const body: ErrorResponse = {
          data: null,
          error: {
            code: err.code,
            message: err.message,
            ...(err.details !== undefined ? { details: err.details } : {}),
          },
        };
        reply.status(err.statusCode).send(body);
        return;
      }

      // Unknown / unexpected error — log with full details, never expose stack to client
      logger.error(
        { err, requestId: request.id, method: request.method, url: request.url },
        'Unhandled error',
      );

      const body: ErrorResponse = {
        data: null,
        error: {
          code: 'INTERNAL',
          message: 'Internal server error',
        },
      };
      reply.status(500).send(body);
    },
  );
}
