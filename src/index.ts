import { config } from './config.js';
import { createApp } from './app.js';
import { logger } from './lib/logger.js';

import { healthRoutes } from './routes/health.js';
import { registerCartCheckoutRoutes } from './routes/index.cart-checkout.js';
import { adminCouponsRoutes } from './routes/admin.coupons.js';
import { adminMetricsRoutes } from './routes/admin.metrics.js';

import { CartStore } from './store/cart.store.js';
import { OrderStore } from './store/order.store.js';
import { CouponStore } from './store/coupon.store.js';
import { EventStore } from './store/event.store.js';
import { IdempotencyStore } from './store/idempotency.store.js';
import { CartService } from './services/cart.service.js';
import { CouponService } from './services/coupon.service.js';
import { CheckoutService } from './services/checkout.service.js';
import { MetricsService } from './services/metrics.service.js';

async function boot(): Promise<void> {
  // Single source of truth for in-memory state — one instance of each store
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

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutdown signal received, draining connections');
    const hardDeadline = setTimeout(() => {
      logger.error('Graceful shutdown timed out after 10s, forcing exit');
      process.exit(1);
    }, 10_000);
    hardDeadline.unref();

    try {
      await app.close();
      logger.info('Server closed cleanly');
      clearTimeout(hardDeadline);
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during graceful shutdown');
      clearTimeout(hardDeadline);
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  logger.info({ port: config.PORT, env: config.NODE_ENV }, 'Server started');
}

boot().catch((err) => {
  logger.error({ err }, 'Fatal error during boot');
  process.exit(1);
});
