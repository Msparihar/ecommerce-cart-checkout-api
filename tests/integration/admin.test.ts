import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildTestApp, ADMIN_HEADERS, type TestContext } from '../helpers/build-test-app.js';

describe('Admin Routes (integration)', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await buildTestApp();
  });

  afterEach(async () => {
    await ctx.app.close();
  });

  // ─── Auth guard tests ───────────────────────────────────────────────────────

  const protectedRoutes = [
    { method: 'POST' as const, url: '/api/v1/admin/coupons' },
    { method: 'GET' as const, url: '/api/v1/admin/coupons' },
    { method: 'GET' as const, url: '/api/v1/admin/metrics' },
  ];

  for (const route of protectedRoutes) {
    it(`${route.method} ${route.url} without token → 401 UNAUTHORIZED`, async () => {
      const res = await ctx.app.inject({
        method: route.method,
        url: route.url,
        headers: { 'content-type': 'application/json' },
        payload: route.method === 'POST' ? { percentOff: 10 } : undefined,
      });

      expect(res.statusCode).toBe(401);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('UNAUTHORIZED');
    });

    it(`${route.method} ${route.url} with bad token → 401 UNAUTHORIZED`, async () => {
      const res = await ctx.app.inject({
        method: route.method,
        url: route.url,
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer wrong-token-here',
        },
        payload: route.method === 'POST' ? { percentOff: 10 } : undefined,
      });

      expect(res.statusCode).toBe(401);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('UNAUTHORIZED');
    });
  }

  // ─── POST /admin/coupons ────────────────────────────────────────────────────

  it('POST /admin/coupons with valid token → issues coupon', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/coupons',
      headers: { ...ADMIN_HEADERS, 'content-type': 'application/json' },
      payload: { percentOff: 25, expiresInDays: 14, issuedToUserId: 'bob' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{
      data: { code: string; source: string; percentOff: number; issuedToUserId: string };
    }>();
    expect(body.data.code).toBeTruthy();
    expect(body.data.source).toBe('admin');
    expect(body.data.percentOff).toBe(25);
    expect(body.data.issuedToUserId).toBe('bob');
  });

  it('POST /admin/coupons with percentOff out of range → 400 VALIDATION_ERROR', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/coupons',
      headers: { ...ADMIN_HEADERS, 'content-type': 'application/json' },
      payload: { percentOff: 0 },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('VALIDATION_ERROR');
  });

  // ─── GET /admin/coupons ─────────────────────────────────────────────────────

  it('GET /admin/coupons returns all coupons', async () => {
    // Pre-issue one coupon
    await ctx.couponService.issueAdminCoupon({ percentOff: 20 });

    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/coupons',
      headers: ADMIN_HEADERS,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { coupons: unknown[]; count: number } }>();
    expect(body.data.count).toBe(1);
    expect(body.data.coupons).toHaveLength(1);
  });

  it('GET /admin/coupons with status filter returns only matching', async () => {
    await ctx.couponService.issueAdminCoupon({ percentOff: 10 });
    const coupon = await ctx.couponService.issueAdminCoupon({ percentOff: 15 });
    // Mark the second as REDEEMED
    ctx.couponStore.save({ ...coupon, status: 'REDEEMED' });

    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/coupons?status=ACTIVE',
      headers: ADMIN_HEADERS,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { coupons: unknown[]; count: number } }>();
    expect(body.data.count).toBe(1);
  });

  it('GET /admin/coupons with source filter returns only matching', async () => {
    await ctx.couponService.issueAdminCoupon({ percentOff: 10 });
    await ctx.couponService.issueNthOrderCoupon('user-1', 'order-1');

    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/coupons?source=nth_order',
      headers: ADMIN_HEADERS,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ data: { coupons: unknown[]; count: number } }>();
    expect(body.data.count).toBe(1);
  });

  // ─── GET /admin/metrics ─────────────────────────────────────────────────────

  it('GET /admin/metrics with valid token returns expected shape', async () => {
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/metrics',
      headers: ADMIN_HEADERS,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{
      data: {
        totalOrders: number;
        totalItemsSold: number;
        totalRevenueINR: number;
        totalDiscountINR: number;
        couponsIssued: { admin: number; nth_order: number; total: number };
        couponsRedeemed: number;
        asOf: string;
      };
    }>();
    expect(body.data).toMatchObject({
      totalOrders: expect.any(Number),
      totalItemsSold: expect.any(Number),
      totalRevenueINR: expect.any(Number),
      couponsIssued: {
        admin: expect.any(Number),
        nth_order: expect.any(Number),
        total: expect.any(Number),
      },
      couponsRedeemed: expect.any(Number),
      asOf: expect.any(String),
    });
  });
});
