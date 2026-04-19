import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildTestApp, type TestContext } from '../helpers/build-test-app.js';

describe('Checkout Flow (integration)', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await buildTestApp();
  });

  afterEach(async () => {
    await ctx.app.close();
  });

  async function addItem(
    userId: string,
    productId = 'prod-1',
    unitPriceINR = 100,
    quantity = 1,
  ) {
    return ctx.app.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: { 'content-type': 'application/json' },
      payload: { userId, productId, name: 'Test Product', unitPriceINR, quantity },
    });
  }

  async function checkout(userId: string, couponCode?: string) {
    return ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout',
      headers: { 'content-type': 'application/json' },
      payload: { userId, ...(couponCode ? { couponCode } : {}) },
    });
  }

  it('full happy path: add item → checkout → returns order, clears cart', async () => {
    await addItem('user-happy');

    const res = await checkout('user-happy');
    expect(res.statusCode).toBe(200);

    const body = res.json<{ data: { order: Record<string, unknown>; couponIssued?: unknown } }>();
    expect(body.data.order).toBeDefined();
    expect(body.data.order['status']).toBe('PAID');
    expect(body.data.order['userId']).toBe('user-happy');

    // Cart should be cleared
    const cartRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/cart/user-happy',
    });
    expect(cartRes.statusCode).toBe(400);
    const cartBody = cartRes.json<{ error: { code: string } }>();
    expect(cartBody.error.code).toBe('CART_NOT_FOUND');
  });

  it('checkout with empty / missing cart → 400 CART_EMPTY', async () => {
    const res = await checkout('ghost-user');
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('CART_EMPTY');
  });

  it('checkout with invalid coupon code → 400 COUPON_INVALID', async () => {
    await addItem('user-bad-coupon');

    const res = await checkout('user-bad-coupon', 'DOES-NOT-EXIST');
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('COUPON_INVALID');
  });

  it('checkout with expired coupon → 400 COUPON_EXPIRED', async () => {
    await addItem('user-expired');

    // Create a coupon and mutate its expiry to the past
    const coupon = await ctx.couponService.issueAdminCoupon({ percentOff: 10 });
    ctx.couponStore.save({
      ...coupon,
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });

    const res = await checkout('user-expired', coupon.code);
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('COUPON_EXPIRED');
  });

  it('checkout with coupon issued to another user → 400 COUPON_NOT_OWNED', async () => {
    await addItem('user-wrong');

    const coupon = await ctx.couponService.issueAdminCoupon({
      percentOff: 10,
      issuedToUserId: 'alice',
    });

    const res = await checkout('user-wrong', coupon.code);
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('COUPON_NOT_OWNED');
  });

  it('3rd order triggers nth-order coupon (NTH_ORDER=3)', async () => {
    // Orders 1 and 2 — no coupon expected
    for (let i = 1; i <= 2; i++) {
      await addItem(`user-nth-${i}`);
      const res = await checkout(`user-nth-${i}`);
      const body = res.json<{ data: { couponIssued?: unknown } }>();
      expect(body.data.couponIssued).toBeUndefined();
    }

    // Order 3 — coupon expected
    await addItem('user-nth-3');
    const res = await checkout('user-nth-3');
    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { couponIssued?: Record<string, unknown> } }>();
    expect(body.data.couponIssued).toBeDefined();
    expect(body.data.couponIssued!['source']).toBe('nth_order');
    expect(body.data.couponIssued!['issuedToUserId']).toBe('user-nth-3');
  });

  it('checkout with valid coupon applies discount', async () => {
    await addItem('user-discount', 'prod-1', 200, 1); // subtotal = 200

    const coupon = await ctx.couponService.issueAdminCoupon({ percentOff: 10 });
    const res = await checkout('user-discount', coupon.code);

    expect(res.statusCode).toBe(200);
    const body = res.json<{
      data: { order: { subtotalINR: number; discountINR: number; totalINR: number } };
    }>();
    expect(body.data.order.subtotalINR).toBe(200);
    expect(body.data.order.discountINR).toBe(20);
    expect(body.data.order.totalINR).toBe(180);
  });
});
