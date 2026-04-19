import { type EventStore } from '../store/event.store.js';

export interface Metrics {
  totalOrders: number;
  totalItemsSold: number;
  totalRevenueINR: number;
  totalDiscountINR: number;
  couponsIssued: {
    admin: number;
    nth_order: number;
    total: number;
  };
  couponsRedeemed: number;
  asOf: string;
}

export class MetricsService {
  constructor(private readonly eventStore: EventStore) {}

  getMetrics(): Metrics {
    let totalOrders = 0;
    let totalItemsSold = 0;
    let totalRevenueINR = 0;
    let totalDiscountINR = 0;
    let couponsIssuedAdmin = 0;
    let couponsIssuedNthOrder = 0;
    let couponsRedeemed = 0;

    // Single pass over the event log — O(N), no extra allocations
    for (const e of this.eventStore.all()) {
      switch (e.type) {
        case 'ORDER_PLACED':
          totalOrders += 1;
          totalItemsSold += e.payload.itemsCount;
          totalRevenueINR += e.payload.totalINR;
          totalDiscountINR += e.payload.discountINR;
          break;

        case 'COUPON_ISSUED':
          if (e.payload.source === 'admin') {
            couponsIssuedAdmin += 1;
          } else {
            couponsIssuedNthOrder += 1;
          }
          break;

        case 'COUPON_REDEEMED':
          couponsRedeemed += 1;
          break;

        default: {
          // Exhaustiveness guard — TypeScript narrows `e` to `never` here
          const _exhaustive: never = e;
          void _exhaustive;
        }
      }
    }

    return {
      totalOrders,
      totalItemsSold,
      totalRevenueINR: Math.round(totalRevenueINR * 100) / 100,
      totalDiscountINR: Math.round(totalDiscountINR * 100) / 100,
      couponsIssued: {
        admin: couponsIssuedAdmin,
        nth_order: couponsIssuedNthOrder,
        total: couponsIssuedAdmin + couponsIssuedNthOrder,
      },
      couponsRedeemed,
      asOf: new Date().toISOString(),
    };
  }
}
