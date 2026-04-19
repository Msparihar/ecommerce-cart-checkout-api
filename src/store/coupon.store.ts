import type { Coupon, CouponSource, CouponStatus } from '../types/domain.js';

export interface CouponListFilter {
  status?: CouponStatus;
  source?: CouponSource;
}

export class CouponStore {
  private readonly store = new Map<string, Coupon>();

  save(coupon: Coupon): void {
    this.store.set(coupon.code, coupon);
  }

  get(code: string): Coupon | undefined {
    return this.store.get(code);
  }

  list(filter?: CouponListFilter): Coupon[] {
    const all = Array.from(this.store.values());
    if (!filter) return all;

    return all.filter((c) => {
      if (filter.status !== undefined && c.status !== filter.status) return false;
      if (filter.source !== undefined && c.source !== filter.source) return false;
      return true;
    });
  }

  __reset(): void {
    this.store.clear();
  }
}
