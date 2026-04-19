import type { FastifyInstance } from 'fastify';
import { type CartService, AddItemSchema } from '../services/cart.service.js';
import { AppError } from '../lib/errors.js';

const userIdRegex = /^[a-zA-Z0-9_-]{3,64}$/;
const productIdRegex = /^[a-zA-Z0-9_-]{1,64}$/;

export function cartRoutes(deps: { cartService: CartService }) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const { cartService } = deps;

    app.post('/api/v1/cart/items', async (req, reply) => {
      const parsed = AddItemSchema.safeParse(req.body);
      if (!parsed.success) {
        throw AppError.validationError({ issues: parsed.error.flatten() });
      }
      const cart = cartService.addItem(parsed.data);
      return reply.ok(cart);
    });

    app.get<{ Params: { userId: string } }>('/api/v1/cart/:userId', async (req, reply) => {
      const { userId } = req.params;
      if (!userIdRegex.test(userId)) {
        throw AppError.validationError({ reason: 'Invalid userId format' });
      }
      const cart = cartService.getCart(userId);
      return reply.ok(cart);
    });

    app.delete<{ Params: { userId: string; productId: string } }>(
      '/api/v1/cart/:userId/items/:productId',
      async (req, reply) => {
        const { userId, productId } = req.params;
        if (!userIdRegex.test(userId)) {
          throw AppError.validationError({ reason: 'Invalid userId format' });
        }
        if (!productIdRegex.test(productId)) {
          throw AppError.validationError({ reason: 'Invalid productId format' });
        }
        const cart = cartService.removeItem(userId, productId);
        return reply.ok(cart);
      },
    );

    app.delete<{ Params: { userId: string } }>('/api/v1/cart/:userId', async (req, reply) => {
      const { userId } = req.params;
      if (!userIdRegex.test(userId)) {
        throw AppError.validationError({ reason: 'Invalid userId format' });
      }
      cartService.clearCart(userId);
      return reply.ok({ cleared: true });
    });
  };
}
