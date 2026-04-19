import type { FastifyInstance } from 'fastify';
import { CouponStore } from '../store/coupon.store.js';
import { CouponService } from '../services/coupon.service.js';
import { MetricsService } from '../services/metrics.service.js';
import { EventStore } from '../store/event.store.js';
import { adminCouponsRoutes } from './admin.coupons.js';
import { adminMetricsRoutes } from './admin.metrics.js';

/**
 * Registers all admin route plugins onto the Fastify instance.
 *
 * Accepts optional pre-built instances for test injection.
 * When called from app.ts/index.ts without arguments, creates singleton instances.
 */
export function registerAdminRoutes(
  app: FastifyInstance,
  deps?: {
    couponStore?: CouponStore;
    eventStore?: EventStore;
  },
): void {
  const couponStore = deps?.couponStore ?? new CouponStore();
  const eventStore = deps?.eventStore ?? new EventStore();
  const couponService = new CouponService(couponStore, eventStore);
  const metricsService = new MetricsService(eventStore);

  app.register(adminCouponsRoutes({ couponService, couponStore }));
  app.register(adminMetricsRoutes({ metricsService }));
}
