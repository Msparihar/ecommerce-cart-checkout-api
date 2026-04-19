import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type CheckoutService } from '../services/checkout.service.js';
import { type IdempotencyStore } from '../store/idempotency.store.js';
import { AppError } from '../lib/errors.js';
import { config } from '../config.js';

const CheckoutBodySchema = z.object({
  userId: z.string().regex(/^[a-zA-Z0-9_-]{3,64}$/, 'Invalid userId format'),
  couponCode: z.string().optional(),
});

export function checkoutRoutes(deps: {
  checkoutService: CheckoutService;
  idempotencyStore: IdempotencyStore;
}) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const { checkoutService, idempotencyStore } = deps;

    app.post(
      '/api/v1/checkout',
      {
        config: {
          rateLimit: {
            max: config.RATE_LIMIT_CHECKOUT_MAX,
            timeWindow: config.RATE_LIMIT_WINDOW,
          },
        },
      },
      async (req, reply) => {
        const parsed = CheckoutBodySchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.validationError({ issues: parsed.error.flatten() });
        }

        const { userId, couponCode } = parsed.data;
        const idempotencyKey = (req.headers['idempotency-key'] as string | undefined) ?? undefined;

        const bodyHash = idempotencyKey
          ? crypto.createHash('sha256').update(JSON.stringify(req.body)).digest('hex')
          : undefined;

        if (idempotencyKey && bodyHash) {
          const cached = idempotencyStore.get(userId, idempotencyKey);
          if (cached) {
            if (cached.storedBodyHash === bodyHash) {
              return reply.ok(cached.response);
            }
            throw AppError.idempotencyConflict({ reason: 'body mismatch' });
          }
        }

        const result = await checkoutService.checkout({ userId, couponCode });

        if (idempotencyKey && bodyHash) {
          const ttlMs = config.IDEMPOTENCY_TTL_HOURS * 3600 * 1000;
          idempotencyStore.set(userId, idempotencyKey, result, bodyHash, ttlMs);
        }

        return reply.ok(result);
      },
    );
  };
}
