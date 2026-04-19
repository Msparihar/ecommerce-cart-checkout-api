import { describe, it, expect, beforeEach } from 'vitest';
import { CartStore } from '../../src/store/cart.store.js';
import { CartService } from '../../src/services/cart.service.js';

describe('CartService', () => {
  let cartStore: CartStore;
  let cartService: CartService;

  beforeEach(() => {
    cartStore = new CartStore();
    cartService = new CartService(cartStore);
  });

  describe('addItem', () => {
    it('creates a new cart with one item', () => {
      const cart = cartService.addItem({
        userId: 'user-1',
        productId: 'prod-1',
        name: 'Widget',
        unitPriceINR: 100,
        quantity: 1,
      });

      expect(cart.userId).toBe('user-1');
      expect(cart.items).toHaveLength(1);
      expect(cart.items[0]!.productId).toBe('prod-1');
    });

    it('increments quantity when same productId is added again', () => {
      cartService.addItem({
        userId: 'user-1',
        productId: 'prod-1',
        name: 'Widget',
        unitPriceINR: 100,
        quantity: 2,
      });

      const cart = cartService.addItem({
        userId: 'user-1',
        productId: 'prod-1',
        name: 'Widget',
        unitPriceINR: 100,
        quantity: 3,
      });

      expect(cart.items).toHaveLength(1);
      expect(cart.items[0]!.quantity).toBe(5);
    });

    it('appends a new line item for a different productId', () => {
      cartService.addItem({
        userId: 'user-1',
        productId: 'prod-1',
        name: 'Widget A',
        unitPriceINR: 100,
        quantity: 1,
      });

      const cart = cartService.addItem({
        userId: 'user-1',
        productId: 'prod-2',
        name: 'Widget B',
        unitPriceINR: 200,
        quantity: 1,
      });

      expect(cart.items).toHaveLength(2);
    });

    it('enforces max 100 line items — 101st throws VALIDATION_ERROR', () => {
      // Add 100 distinct products
      for (let i = 1; i <= 100; i++) {
        cartService.addItem({
          userId: 'user-max',
          productId: `prod-${i}`,
          name: `Product ${i}`,
          unitPriceINR: 10,
          quantity: 1,
        });
      }

      // 101st distinct product should throw
      expect(() =>
        cartService.addItem({
          userId: 'user-max',
          productId: 'prod-101',
          name: 'One Too Many',
          unitPriceINR: 10,
          quantity: 1,
        }),
      ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    });

    it('rejects invalid userId (too short)', () => {
      expect(() =>
        cartService.addItem({
          userId: 'ab', // min 3 chars
          productId: 'prod-1',
          name: 'Widget',
          unitPriceINR: 100,
          quantity: 1,
        }),
      ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    });

    it('rejects negative unitPriceINR', () => {
      expect(() =>
        cartService.addItem({
          userId: 'user-1',
          productId: 'prod-1',
          name: 'Widget',
          unitPriceINR: -1,
          quantity: 1,
        }),
      ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    });

    it('rejects zero quantity', () => {
      expect(() =>
        cartService.addItem({
          userId: 'user-1',
          productId: 'prod-1',
          name: 'Widget',
          unitPriceINR: 100,
          quantity: 0,
        }),
      ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    });

    it('rejects empty product name', () => {
      expect(() =>
        cartService.addItem({
          userId: 'user-1',
          productId: 'prod-1',
          name: '',
          unitPriceINR: 100,
          quantity: 1,
        }),
      ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    });
  });

  describe('getCart', () => {
    it('returns the cart for an existing user', () => {
      cartService.addItem({
        userId: 'user-1',
        productId: 'prod-1',
        name: 'Widget',
        unitPriceINR: 100,
        quantity: 1,
      });

      const cart = cartService.getCart('user-1');
      expect(cart.userId).toBe('user-1');
    });

    it('throws CART_NOT_FOUND for missing user', () => {
      expect(() => cartService.getCart('nobody')).toThrowError(
        expect.objectContaining({ code: 'CART_NOT_FOUND' }),
      );
    });
  });

  describe('removeItem', () => {
    it('removes the specified product from cart', () => {
      cartService.addItem({
        userId: 'user-1',
        productId: 'prod-1',
        name: 'Widget',
        unitPriceINR: 100,
        quantity: 1,
      });
      cartService.addItem({
        userId: 'user-1',
        productId: 'prod-2',
        name: 'Gadget',
        unitPriceINR: 200,
        quantity: 1,
      });

      const cart = cartService.removeItem('user-1', 'prod-1');
      expect(cart.items).toHaveLength(1);
      expect(cart.items[0]!.productId).toBe('prod-2');
    });

    it('is a no-op when productId does not exist in cart', () => {
      cartService.addItem({
        userId: 'user-1',
        productId: 'prod-1',
        name: 'Widget',
        unitPriceINR: 100,
        quantity: 1,
      });

      const cart = cartService.removeItem('user-1', 'nonexistent');
      expect(cart.items).toHaveLength(1);
    });
  });

  describe('clearCart', () => {
    it('removes the cart entirely', () => {
      cartService.addItem({
        userId: 'user-1',
        productId: 'prod-1',
        name: 'Widget',
        unitPriceINR: 100,
        quantity: 1,
      });

      cartService.clearCart('user-1');

      expect(() => cartService.getCart('user-1')).toThrowError(
        expect.objectContaining({ code: 'CART_NOT_FOUND' }),
      );
    });
  });
});
