import { describe, it, expect, beforeEach } from 'vitest';
import { EventStore } from '../../src/store/event.store.js';
import { MetricsService } from '../../src/services/metrics.service.js';
import type { Event } from '../../src/types/domain.js';
import { ulid } from 'ulid';

function makeOrderEvent(overrides: Partial<Event & { type: 'ORDER_PLACED' }> = {}): Event {
  return {
    eventId: ulid(),
    type: 'ORDER_PLACED',
    occurredAt: new Date().toISOString(),
    payload: {
      orderId: ulid(),
      userId: 'user-1',
      orderSequence: 1,
      itemsCount: 2,
      subtotalINR: 200,
      discountINR: 0,
      totalINR: 200,
    },
    ...overrides,
  } as Event;
}

describe('MetricsService', () => {
  let eventStore: EventStore;
  let metricsService: MetricsService;

  beforeEach(() => {
    eventStore = new EventStore();
    metricsService = new MetricsService(eventStore);
  });

  it('returns all-zero metrics for an empty event log', () => {
    const metrics = metricsService.getMetrics();

    expect(metrics.totalOrders).toBe(0);
    expect(metrics.totalItemsSold).toBe(0);
    expect(metrics.totalRevenueINR).toBe(0);
    expect(metrics.totalDiscountINR).toBe(0);
    expect(metrics.couponsIssued.admin).toBe(0);
    expect(metrics.couponsIssued.nth_order).toBe(0);
    expect(metrics.couponsIssued.total).toBe(0);
    expect(metrics.couponsRedeemed).toBe(0);
  });

  it('counts one ORDER_PLACED correctly', () => {
    eventStore.append({
      eventId: ulid(),
      type: 'ORDER_PLACED',
      occurredAt: new Date().toISOString(),
      payload: {
        orderId: ulid(),
        userId: 'user-1',
        orderSequence: 1,
        itemsCount: 3,
        subtotalINR: 300,
        discountINR: 30,
        totalINR: 270,
      },
    });

    const metrics = metricsService.getMetrics();
    expect(metrics.totalOrders).toBe(1);
    expect(metrics.totalItemsSold).toBe(3);
    expect(metrics.totalRevenueINR).toBe(270);
    expect(metrics.totalDiscountINR).toBe(30);
  });

  it('correctly splits coupon counts by source across mixed events', () => {
    // 2 orders
    eventStore.append({
      eventId: ulid(),
      type: 'ORDER_PLACED',
      occurredAt: new Date().toISOString(),
      payload: {
        orderId: 'order-1',
        userId: 'user-1',
        orderSequence: 1,
        itemsCount: 1,
        subtotalINR: 100,
        discountINR: 0,
        totalINR: 100,
      },
    });
    eventStore.append({
      eventId: ulid(),
      type: 'ORDER_PLACED',
      occurredAt: new Date().toISOString(),
      payload: {
        orderId: 'order-2',
        userId: 'user-2',
        orderSequence: 2,
        itemsCount: 2,
        subtotalINR: 200,
        discountINR: 20,
        totalINR: 180,
      },
    });

    // 1 admin coupon issued
    eventStore.append({
      eventId: ulid(),
      type: 'COUPON_ISSUED',
      occurredAt: new Date().toISOString(),
      payload: {
        code: 'ADMIN-CODE',
        source: 'admin',
        percentOff: 10,
        expiresAt: new Date().toISOString(),
      },
    });

    // 2 nth_order coupons issued
    eventStore.append({
      eventId: ulid(),
      type: 'COUPON_ISSUED',
      occurredAt: new Date().toISOString(),
      payload: {
        code: 'NTH-CODE-1',
        source: 'nth_order',
        percentOff: 10,
        issuedToUserId: 'user-1',
        expiresAt: new Date().toISOString(),
        triggeringOrderId: 'order-1',
      },
    });
    eventStore.append({
      eventId: ulid(),
      type: 'COUPON_ISSUED',
      occurredAt: new Date().toISOString(),
      payload: {
        code: 'NTH-CODE-2',
        source: 'nth_order',
        percentOff: 10,
        issuedToUserId: 'user-2',
        expiresAt: new Date().toISOString(),
        triggeringOrderId: 'order-2',
      },
    });

    // 1 redeemed
    eventStore.append({
      eventId: ulid(),
      type: 'COUPON_REDEEMED',
      occurredAt: new Date().toISOString(),
      payload: {
        code: 'ADMIN-CODE',
        orderId: 'order-2',
        userId: 'user-2',
        discountINR: 20,
      },
    });

    const metrics = metricsService.getMetrics();
    expect(metrics.totalOrders).toBe(2);
    expect(metrics.totalItemsSold).toBe(3);
    expect(metrics.totalRevenueINR).toBe(280);
    expect(metrics.totalDiscountINR).toBe(20);
    expect(metrics.couponsIssued.admin).toBe(1);
    expect(metrics.couponsIssued.nth_order).toBe(2);
    expect(metrics.couponsIssued.total).toBe(3);
    expect(metrics.couponsRedeemed).toBe(1);
  });
});
