import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildTestApp, type TestContext } from '../helpers/build-test-app.js';

describe('Concurrency: nth-order coupon distribution', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await buildTestApp();
  });

  afterEach(async () => {
    await ctx.app.close();
  });

  it('exactly floor(100/3)=33 responses have couponIssued, unique sequences 1..100', async () => {
    const N = 100;
    const NTH = 3; // from setup.ts env

    // Seed 100 distinct users with items
    for (let i = 1; i <= N; i++) {
      await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/cart/items',
        headers: { 'content-type': 'application/json' },
        payload: {
          userId: `conc-user-${i}`,
          productId: 'prod-1',
          name: 'Widget',
          unitPriceINR: 100,
          quantity: 1,
        },
      });
    }

    // Fire 100 checkouts in parallel
    const requests = Array.from({ length: N }, (_, idx) =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/checkout',
        headers: { 'content-type': 'application/json' },
        payload: { userId: `conc-user-${idx + 1}` },
      }),
    );

    const responses = await Promise.all(requests);

    // All must succeed
    for (const res of responses) {
      expect(res.statusCode).toBe(200);
    }

    const bodies = responses.map((r) =>
      r.json<{
        data: {
          order: { orderSequence: number };
          couponIssued?: { code: string; source: string };
        };
      }>(),
    );

    // Collect sequences and coupon codes
    const sequences = bodies.map((b) => b.data.order.orderSequence);
    const couponsIssued = bodies
      .filter((b) => b.data.couponIssued !== undefined)
      .map((b) => b.data.couponIssued!);

    // Sequences should be a permutation of 1..100
    const sortedSeqs = [...sequences].sort((a, b) => a - b);
    const expected = Array.from({ length: N }, (_, i) => i + 1);
    expect(sortedSeqs).toEqual(expected);

    // Exactly floor(100/3) = 33 coupons
    expect(couponsIssued).toHaveLength(Math.floor(N / NTH));

    // All nth_order source
    for (const c of couponsIssued) {
      expect(c.source).toBe('nth_order');
    }

    // No duplicate coupon codes
    const codes = couponsIssued.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);

    // Metrics confirm
    const metricsRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/metrics',
      headers: { authorization: 'Bearer test-admin-token-long-enough-16plus' },
    });
    const metrics = metricsRes.json<{
      data: { couponsIssued: { nth_order: number }; totalOrders: number };
    }>();
    expect(metrics.data.totalOrders).toBe(N);
    expect(metrics.data.couponsIssued.nth_order).toBe(Math.floor(N / NTH));
  });
});
