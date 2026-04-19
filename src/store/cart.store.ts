import type { Cart, CartItem } from '../types/domain.js';
import { AppError } from '../lib/errors.js';

const MAX_LINE_ITEMS = 100;

export class CartStore {
  private readonly store = new Map<string, Cart>();

  get(userId: string): Cart | undefined {
    return this.store.get(userId);
  }

  upsertItem(userId: string, item: CartItem): Cart {
    const now = new Date().toISOString();
    let cart = this.store.get(userId);

    if (!cart) {
      cart = { userId, items: [], updatedAt: now };
    }

    const existingIdx = cart.items.findIndex((i) => i.productId === item.productId);

    if (existingIdx !== -1) {
      // Increment quantity on existing line item
      const existing = cart.items[existingIdx]!;
      cart.items[existingIdx] = {
        ...existing,
        quantity: existing.quantity + item.quantity,
      };
    } else {
      // New line item — enforce max
      if (cart.items.length >= MAX_LINE_ITEMS) {
        throw AppError.validationError({
          reason: `Cart may not exceed ${MAX_LINE_ITEMS} line items`,
        });
      }
      cart.items = [...cart.items, item];
    }

    cart.updatedAt = now;
    this.store.set(userId, cart);
    return cart;
  }

  removeItem(userId: string, productId: string): Cart {
    const cart = this.store.get(userId);
    if (!cart) {
      throw AppError.cartNotFound();
    }

    // If product isn't in cart, return unchanged
    const idx = cart.items.findIndex((i) => i.productId === productId);
    if (idx !== -1) {
      cart.items = cart.items.filter((i) => i.productId !== productId);
      cart.updatedAt = new Date().toISOString();
      this.store.set(userId, cart);
    }

    return cart;
  }

  clear(userId: string): void {
    this.store.delete(userId);
  }

  __reset(): void {
    this.store.clear();
  }
}
