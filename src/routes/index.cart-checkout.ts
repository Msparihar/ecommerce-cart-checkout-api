import type { FastifyInstance } from 'fastify';
import { cartRoutes } from './cart.js';
import { checkoutRoutes } from './checkout.js';
import type { CartService } from '../services/cart.service.js';
import type { CheckoutService } from '../services/checkout.service.js';
import type { IdempotencyStore } from '../store/idempotency.store.js';

export async function registerCartCheckoutRoutes(
  app: FastifyInstance,
  deps: {
    cartService: CartService;
    checkoutService: CheckoutService;
    idempotencyStore: IdempotencyStore;
  },
): Promise<void> {
  await app.register(cartRoutes({ cartService: deps.cartService }));
  await app.register(
    checkoutRoutes({
      checkoutService: deps.checkoutService,
      idempotencyStore: deps.idempotencyStore,
    }),
  );
}
