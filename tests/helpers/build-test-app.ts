import type { FastifyInstance } from 'fastify';
import { createApp } from '../../src/app.js';
import { CartStore } from '../../src/store/cart.store.js';
import { OrderStore } from '../../src/store/order.store.js';
import { CouponStore } from '../../src/store/coupon.store.js';
import { EventStore } from '../../src/store/event.store.js';
import { IdempotencyStore } from '../../src/store/idempotency.store.js';
import { CartService } from '../../src/services/cart.service.js';
import { CouponService } from '../../src/services/coupon.service.js';
import { CheckoutService } from '../../src/services/checkout.service.js';
import { MetricsService } from '../../src/services/metrics.service.js';
import { healthRoutes } from '../../src/routes/health.js';
import { registerCartCheckoutRoutes } from '../../src/routes/index.cart-checkout.js';
import { adminCouponsRoutes } from '../../src/routes/admin.coupons.js';
import { adminMetricsRoutes } from '../../src/routes/admin.metrics.js';

export interface TestContext {
  app: FastifyInstance;
  cartStore: CartStore;
  orderStore: OrderStore;
  couponStore: CouponStore;
  eventStore: EventStore;
  idempotencyStore: IdempotencyStore;
  cartService: CartService;
  couponService: CouponService;
  checkoutService: CheckoutService;
  metricsService: MetricsService;
}

export async function buildTestApp(): Promise<TestContext> {
  const cartStore = new CartStore();
  const orderStore = new OrderStore();
  const couponStore = new CouponStore();
  const eventStore = new EventStore();
  const idempotencyStore = new IdempotencyStore();

  const cartService = new CartService(cartStore);
  const couponService = new CouponService(couponStore, eventStore);
  const checkoutService = new CheckoutService(cartStore, orderStore, eventStore, couponService);
  const metricsService = new MetricsService(eventStore);

  const app = await createApp();

  await app.register(healthRoutes);
  await registerCartCheckoutRoutes(app, { cartService, checkoutService, idempotencyStore });
  await app.register(adminCouponsRoutes({ couponService, couponStore }));
  await app.register(adminMetricsRoutes({ metricsService }));

  await app.ready();

  return {
    app,
    cartStore,
    orderStore,
    couponStore,
    eventStore,
    idempotencyStore,
    cartService,
    couponService,
    checkoutService,
    metricsService,
  };
}

export const ADMIN_TOKEN = 'test-admin-token-long-enough-16plus';
export const ADMIN_HEADERS = { authorization: `Bearer ${ADMIN_TOKEN}` };
