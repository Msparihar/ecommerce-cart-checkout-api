import type { Coupon } from '../types/domain.js';
import { type CouponStore } from '../store/coupon.store.js';
import { type EventStore } from '../store/event.store.js';
import { AppError } from '../lib/errors.js';
import { newUlid, newCouponCode } from '../lib/ids.js';
import { config } from '../config.js';

export class CouponService {
  constructor(
    private readonly couponStore: CouponStore,
    private readonly eventStore: EventStore,
  ) {}

  /**
   * Validates a coupon for use at checkout.
   * Pre-validate (outside mutex) and re-validate (inside mutex) both call this.
   * Throws typed AppErrors for each failure mode.
   */
  async validateForCheckout(code: string, userId: string): Promise<Coupon> {
    const coupon = this.couponStore.get(code);

    if (!coupon) {
      throw AppError.couponInvalid();
    }

    // Check expiry — mutate and persist if now expired
    if (new Date(coupon.expiresAt) <= new Date()) {
      const expired: Coupon = { ...coupon, status: 'EXPIRED' };
      this.couponStore.save(expired);
      throw AppError.couponExpired();
    }

    // Covers both REDEEMED and EXPIRED status (latter already set above for concurrent reads)
    if (coupon.status !== 'ACTIVE') {
      if (coupon.status === 'EXPIRED') {
        throw AppError.couponExpired();
      }
      throw AppError.couponRedeemed();
    }

    // Ownership check — only enforced when coupon is user-scoped
    if (coupon.issuedToUserId !== undefined && coupon.issuedToUserId !== userId) {
      throw AppError.couponNotOwned();
    }

    return coupon;
  }

  /**
   * Marks a coupon as redeemed and emits a COUPON_REDEEMED event.
   * Called inside the checkout mutex after the order is committed.
   */
  async redeem(
    code: string,
    orderId: string,
    userId: string,
    discountINR: number,
  ): Promise<void> {
    const coupon = this.couponStore.get(code);
    if (!coupon) {
      // Should never happen — called after validateForCheckout inside mutex
      throw AppError.couponInvalid();
    }

    const redeemed: Coupon = {
      ...coupon,
      status: 'REDEEMED',
      redeemedByOrderId: orderId,
      redeemedAt: new Date().toISOString(),
    };
    this.couponStore.save(redeemed);

    this.eventStore.append({
      eventId: newUlid(),
      type: 'COUPON_REDEEMED',
      occurredAt: new Date().toISOString(),
      payload: { code, orderId, userId, discountINR },
    });
  }

  /**
   * Issues a system-generated coupon for the nth-order trigger.
   * Called inside the checkout mutex.
   */
  async issueNthOrderCoupon(userId: string, triggeringOrderId: string): Promise<Coupon> {
    const now = new Date();
    const expiresAt = new Date(now);
    expiresAt.setDate(expiresAt.getDate() + config.COUPON_TTL_DAYS);

    const coupon: Coupon = {
      code: newCouponCode(),
      source: 'nth_order',
      percentOff: config.COUPON_PERCENT,
      issuedToUserId: userId,
      issuedAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      status: 'ACTIVE',
    };

    this.couponStore.save(coupon);

    this.eventStore.append({
      eventId: newUlid(),
      type: 'COUPON_ISSUED',
      occurredAt: now.toISOString(),
      payload: {
        code: coupon.code,
        source: 'nth_order',
        percentOff: coupon.percentOff,
        issuedToUserId: userId,
        expiresAt: coupon.expiresAt,
        triggeringOrderId,
      },
    });

    return coupon;
  }

  /**
   * Issues an admin-created coupon with configurable percentOff and optional TTL/user-scope.
   */
  async issueAdminCoupon(input: {
    percentOff: number;
    expiresInDays?: number;
    issuedToUserId?: string;
  }): Promise<Coupon> {
    const { percentOff, expiresInDays, issuedToUserId } = input;

    if (percentOff < 1 || percentOff > 100) {
      throw AppError.validationError({ field: 'percentOff', reason: 'Must be between 1 and 100' });
    }

    const now = new Date();
    const ttlDays = expiresInDays ?? config.COUPON_TTL_DAYS;
    const expiresAt = new Date(now);
    expiresAt.setDate(expiresAt.getDate() + ttlDays);

    const coupon: Coupon = {
      code: newCouponCode(),
      source: 'admin',
      percentOff,
      issuedToUserId,
      issuedAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      status: 'ACTIVE',
    };

    this.couponStore.save(coupon);

    this.eventStore.append({
      eventId: newUlid(),
      type: 'COUPON_ISSUED',
      occurredAt: now.toISOString(),
      payload: {
        code: coupon.code,
        source: 'admin',
        percentOff,
        issuedToUserId,
        expiresAt: coupon.expiresAt,
        // no triggeringOrderId for admin coupons
      },
    });

    return coupon;
  }
}
