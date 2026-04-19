import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildTestApp, type TestContext } from '../helpers/build-test-app.js';

describe('Concurrency: coupon double-spend prevention', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await buildTestApp();
  });

  afterEach(async () => {
    await ctx.app.close();
  });

  async function addItem(userId: string) {
    return ctx.app.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: { 'content-type': 'application/json' },
      payload: {
        userId,
        productId: 'prod-1',
        name: 'Widget',
        unitPriceINR: 100,
        quantity: 1,
      },
    });
  }

  async function checkout(userId: string, couponCode: string) {
    return ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout',
      headers: { 'content-type': 'application/json' },
      payload: { userId, couponCode },
    });
  }

  it('parallel checkouts with same global coupon: exactly 1 success, 1 COUPON_REDEEMED', async () => {
    // Issue a global coupon (no issuedToUserId so both users can attempt it)
    const coupon = await ctx.couponService.issueAdminCoupon({ percentOff: 10 });

    // Give both users carts
    await addItem('alice');
    await addItem('bob');

    // Fire both checkouts in parallel with the same coupon
    const [resAlice, resBob] = await Promise.all([
      checkout('alice', coupon.code),
      checkout('bob', coupon.code),
    ]);

    const statuses = [resAlice.statusCode, resBob.statusCode];
    const bodies = [
      resAlice.json<{ error?: { code: string } }>(),
      resBob.json<{ error?: { code: string } }>(),
    ];

    const successCount = statuses.filter((s) => s === 200).length;
    const failCount = statuses.filter((s) => s === 400).length;

    expect(successCount).toBe(1);
    expect(failCount).toBe(1);

    // The failure must be COUPON_REDEEMED
    const failedBody = bodies.find((b) => b.error !== undefined && b.error !== null);
    expect(failedBody?.error?.code).toBe('COUPON_REDEEMED');

    // The coupon in the store should now be REDEEMED
    const storedCoupon = ctx.couponStore.get(coupon.code)!;
    expect(storedCoupon.status).toBe('REDEEMED');

    // Only 1 order committed
    expect(ctx.orderStore.getAllOrders()).toHaveLength(1);
  });

  it('parallel checkouts by same user with owned coupon: 1 success (2nd fails CART_EMPTY or COUPON_REDEEMED)', async () => {
    // Coupon issued to alice specifically
    const coupon = await ctx.couponService.issueAdminCoupon({
      percentOff: 15,
      issuedToUserId: 'alice',
    });

    // Only one cart for alice
    await addItem('alice');

    // Two parallel checkouts by alice with the same coupon
    const [res1, res2] = await Promise.all([
      checkout('alice', coupon.code),
      checkout('alice', coupon.code),
    ]);

    const statuses = [res1.statusCode, res2.statusCode];
    const successCount = statuses.filter((s) => s === 200).length;
    const failCount = statuses.filter((s) => s === 400).length;

    expect(successCount).toBe(1);
    expect(failCount).toBe(1);

    // The failure should be either COUPON_REDEEMED or CART_EMPTY
    const bodies = [
      res1.json<{ error?: { code: string } }>(),
      res2.json<{ error?: { code: string } }>(),
    ];
    const failedBody = bodies.find((b) => b.error !== undefined && b.error !== null);
    expect(['COUPON_REDEEMED', 'CART_EMPTY']).toContain(failedBody?.error?.code);

    // Only 1 order
    expect(ctx.orderStore.getAllOrders()).toHaveLength(1);
  });
});
