import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAuthHook } from '../middleware/admin-auth.js';
import { type CouponService } from '../services/coupon.service.js';
import { type CouponStore } from '../store/coupon.store.js';

const IssueCouponBodySchema = z.object({
  percentOff: z.number().int().min(1).max(100),
  expiresInDays: z.number().int().min(1).max(365).optional(),
  issuedToUserId: z.string().optional(),
});

const ListCouponsQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'REDEEMED', 'EXPIRED']).optional(),
  source: z.enum(['admin', 'nth_order']).optional(),
});

export interface AdminCouponsDeps {
  couponService: CouponService;
  couponStore: CouponStore;
}

export function adminCouponsRoutes(deps: AdminCouponsDeps) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    // Apply admin auth to every route registered in this plugin
    app.addHook('preHandler', adminAuthHook);

    // POST /api/v1/admin/coupons — manually issue a coupon
    app.post('/api/v1/admin/coupons', async (request, reply) => {
      const parsed = IssueCouponBodySchema.safeParse(request.body);
      if (!parsed.success) {
        const { AppError } = await import('../lib/errors.js');
        throw AppError.validationError({ issues: parsed.error.flatten() });
      }

      const coupon = await deps.couponService.issueAdminCoupon(parsed.data);
      return reply.ok(coupon);
    });

    // GET /api/v1/admin/coupons — list coupons with optional filters
    app.get('/api/v1/admin/coupons', async (request, reply) => {
      const parsed = ListCouponsQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        const { AppError } = await import('../lib/errors.js');
        throw AppError.validationError({ issues: parsed.error.flatten() });
      }

      const coupons = deps.couponStore.list(parsed.data);
      return reply.ok({ coupons, count: coupons.length });
    });
  };
}
