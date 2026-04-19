import { z } from 'zod';
import type { Cart } from '../types/domain.js';
import { type CartStore } from '../store/cart.store.js';
import { AppError } from '../lib/errors.js';

const userIdRegex = /^[a-zA-Z0-9_-]{3,64}$/;
const productIdRegex = /^[a-zA-Z0-9_-]{1,64}$/;

export const AddItemSchema = z.object({
  userId: z.string().regex(userIdRegex, 'Invalid userId format'),
  productId: z.string().regex(productIdRegex, 'Invalid productId format'),
  name: z.string().min(1).max(200),
  unitPriceINR: z.number().min(0.01).max(10_000_000),
  quantity: z.number().int().min(1).max(1000),
});

export type AddItemInput = z.infer<typeof AddItemSchema>;

export class CartService {
  constructor(private readonly cartStore: CartStore) {}

  addItem(input: AddItemInput): Cart {
    const parsed = AddItemSchema.safeParse(input);
    if (!parsed.success) {
      throw AppError.validationError({ issues: parsed.error.flatten() });
    }

    const { userId, productId, name, unitPriceINR, quantity } = parsed.data;
    return this.cartStore.upsertItem(userId, { productId, name, unitPriceINR, quantity });
  }

  getCart(userId: string): Cart {
    const cart = this.cartStore.get(userId);
    if (!cart) {
      throw AppError.cartNotFound();
    }
    return cart;
  }

  removeItem(userId: string, productId: string): Cart {
    return this.cartStore.removeItem(userId, productId);
  }

  clearCart(userId: string): void {
    this.cartStore.clear(userId);
  }
}
