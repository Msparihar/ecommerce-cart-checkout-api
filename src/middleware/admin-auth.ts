import type { FastifyRequest, FastifyReply, HookHandlerDoneFunction } from 'fastify';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';

/**
 * preHandler hook for admin routes.
 * Compares "Authorization: Bearer <token>" to ADMIN_TOKEN using timingSafeEqual
 * to prevent timing-based token enumeration attacks.
 */
export function adminAuthHook(
  request: FastifyRequest,
  _reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  const authHeader = request.headers['authorization'];

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    done(AppError.unauthorized());
    return;
  }

  const token = authHeader.slice('Bearer '.length);

  try {
    const tokenBuf = Buffer.from(token);
    const expectedBuf = Buffer.from(config.ADMIN_TOKEN);

    // timingSafeEqual requires same-length buffers; mismatched length → reject
    if (tokenBuf.length !== expectedBuf.length) {
      done(AppError.unauthorized());
      return;
    }

    const isValid = crypto.timingSafeEqual(tokenBuf, expectedBuf);
    if (!isValid) {
      done(AppError.unauthorized());
      return;
    }
  } catch {
    done(AppError.unauthorized());
    return;
  }

  done();
}
