import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildTestApp, type TestContext } from '../helpers/build-test-app.js';

describe('Idempotency (integration)', () => {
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

  async function doCheckout(
    userId: string,
    idempotencyKey?: string,
    couponCode?: string,
  ) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (idempotencyKey) {
      headers['idempotency-key'] = idempotencyKey;
    }
    return ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout',
      headers,
      payload: { userId, ...(couponCode ? { couponCode } : {}) },
    });
  }

  it('same userId + same Idempotency-Key + same body → second call returns cached, no duplicate order', async () => {
    await addItem('user-idem');

    const res1 = await doCheckout('user-idem', 'key-abc');
    expect(res1.statusCode).toBe(200);
    const body1 = res1.json<{ data: { order: { orderId: string } } }>();
    const orderId1 = body1.data.order.orderId;

    // Cart is cleared; second call should use cache (no cart needed)
    const res2 = await doCheckout('user-idem', 'key-abc');
    expect(res2.statusCode).toBe(200);
    const body2 = res2.json<{ data: { order: { orderId: string } } }>();
    const orderId2 = body2.data.order.orderId;

    expect(orderId2).toBe(orderId1);
    expect(ctx.orderStore.getAllOrders()).toHaveLength(1);
  });

  it('same userId + same Idempotency-Key + DIFFERENT body → 409 IDEMPOTENCY_CONFLICT', async () => {
    await addItem('user-conflict');

    // First checkout
    const res1 = await doCheckout('user-conflict', 'key-conflict');
    expect(res1.statusCode).toBe(200);

    // Re-add item so cart exists for second attempt
    await addItem('user-conflict');

    // Second checkout with same key but different body (couponCode added)
    const res2 = ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'key-conflict',
      },
      payload: { userId: 'user-conflict', couponCode: 'DIFFERENT' },
    });
    const result = await res2;
    expect(result.statusCode).toBe(409);
    expect(result.json<{ error: { code: string } }>().error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('different userId + same Idempotency-Key → both succeed independently', async () => {
    await addItem('user-alpha');
    await addItem('user-beta');

    const [res1, res2] = await Promise.all([
      doCheckout('user-alpha', 'shared-key'),
      doCheckout('user-beta', 'shared-key'),
    ]);

    expect(res1.statusCode).toBe(200);
    expect(res2.statusCode).toBe(200);

    const id1 = res1.json<{ data: { order: { orderId: string } } }>().data.order.orderId;
    const id2 = res2.json<{ data: { order: { orderId: string } } }>().data.order.orderId;
    expect(id1).not.toBe(id2);
    expect(ctx.orderStore.getAllOrders()).toHaveLength(2);
  });

  it('no Idempotency-Key header → normal flow, no caching', async () => {
    // Two separate users without idempotency keys
    await addItem('user-no-key-1');
    const res1 = await doCheckout('user-no-key-1');
    expect(res1.statusCode).toBe(200);

    await addItem('user-no-key-2');
    const res2 = await doCheckout('user-no-key-2');
    expect(res2.statusCode).toBe(200);

    // Both orders exist independently
    expect(ctx.orderStore.getAllOrders()).toHaveLength(2);
    // No entries in idempotency store
    const id1 = res1.json<{ data: { order: { orderId: string } } }>().data.order.orderId;
    const id2 = res2.json<{ data: { order: { orderId: string } } }>().data.order.orderId;
    expect(id1).not.toBe(id2);
  });
});
