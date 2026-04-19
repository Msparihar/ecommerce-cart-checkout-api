import { describe, it, expect, beforeEach } from 'vitest';
import { CouponStore } from '../../src/store/coupon.store.js';
import { EventStore } from '../../src/store/event.store.js';
import { CouponService } from '../../src/services/coupon.service.js';

describe('CouponService', () => {
  let couponStore: CouponStore;
  let eventStore: EventStore;
  let couponService: CouponService;

  beforeEach(() => {
    couponStore = new CouponStore();
    eventStore = new EventStore();
    couponService = new CouponService(couponStore, eventStore);
  });

  describe('issueNthOrderCoupon', () => {
    it('generates a coupon with ACTIVE status and nth_order source', async () => {
      const coupon = await couponService.issueNthOrderCoupon('user-1', 'order-abc');

      expect(coupon.status).toBe('ACTIVE');
      expect(coupon.source).toBe('nth_order');
      expect(coupon.issuedToUserId).toBe('user-1');
      expect(coupon.code).toBeTruthy();
    });

    it('persists the coupon in the store', async () => {
      const coupon = await couponService.issueNthOrderCoupon('user-1', 'order-abc');
      const stored = couponStore.get(coupon.code);

      expect(stored).toBeDefined();
      expect(stored!.code).toBe(coupon.code);
    });

    it('emits a COUPON_ISSUED event with nth_order source', async () => {
      await couponService.issueNthOrderCoupon('user-1', 'order-abc');

      const events = eventStore.all();
      expect(events).toHaveLength(1);
      expect(events[0]!.type).toBe('COUPON_ISSUED');
      if (events[0]!.type === 'COUPON_ISSUED') {
        expect(events[0]!.payload.source).toBe('nth_order');
        expect(events[0]!.payload.issuedToUserId).toBe('user-1');
        expect(events[0]!.payload.triggeringOrderId).toBe('order-abc');
      }
    });
  });

  describe('issueAdminCoupon', () => {
    it('throws validation error for percentOff = 0', async () => {
      await expect(couponService.issueAdminCoupon({ percentOff: 0 })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    });

    it('throws validation error for percentOff = 101', async () => {
      await expect(couponService.issueAdminCoupon({ percentOff: 101 })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    });

    it('succeeds for percentOff = 50', async () => {
      const coupon = await couponService.issueAdminCoupon({ percentOff: 50 });

      expect(coupon.percentOff).toBe(50);
      expect(coupon.source).toBe('admin');
      expect(coupon.status).toBe('ACTIVE');
    });

    it('emits a COUPON_ISSUED event with admin source', async () => {
      await couponService.issueAdminCoupon({ percentOff: 20 });

      const events = eventStore.all();
      expect(events).toHaveLength(1);
      if (events[0]!.type === 'COUPON_ISSUED') {
        expect(events[0]!.payload.source).toBe('admin');
      }
    });

    it('sets issuedToUserId when provided', async () => {
      const coupon = await couponService.issueAdminCoupon({
        percentOff: 15,
        issuedToUserId: 'alice',
      });

      expect(coupon.issuedToUserId).toBe('alice');
    });
  });

  describe('validateForCheckout', () => {
    it('throws COUPON_INVALID when coupon does not exist', async () => {
      await expect(
        couponService.validateForCheckout('NONEXISTENT', 'user-1'),
      ).rejects.toMatchObject({ code: 'COUPON_INVALID' });
    });

    it('throws COUPON_EXPIRED and mutates status when coupon is past expiresAt', async () => {
      const coupon = await couponService.issueAdminCoupon({ percentOff: 10 });

      // Mutate to expired via store
      couponStore.save({ ...coupon, expiresAt: new Date(Date.now() - 1000).toISOString() });

      await expect(
        couponService.validateForCheckout(coupon.code, 'user-1'),
      ).rejects.toMatchObject({ code: 'COUPON_EXPIRED' });

      // Coupon status should have been mutated to EXPIRED
      expect(couponStore.get(coupon.code)!.status).toBe('EXPIRED');
    });

    it('throws COUPON_REDEEMED for already-redeemed coupon', async () => {
      const coupon = await couponService.issueAdminCoupon({ percentOff: 10 });
      couponStore.save({ ...coupon, status: 'REDEEMED' });

      await expect(
        couponService.validateForCheckout(coupon.code, 'user-1'),
      ).rejects.toMatchObject({ code: 'COUPON_REDEEMED' });
    });

    it('throws COUPON_NOT_OWNED when coupon belongs to a different user', async () => {
      const coupon = await couponService.issueAdminCoupon({
        percentOff: 10,
        issuedToUserId: 'alice',
      });

      await expect(
        couponService.validateForCheckout(coupon.code, 'bob'),
      ).rejects.toMatchObject({ code: 'COUPON_NOT_OWNED' });
    });

    it('returns the coupon for a valid, owned coupon', async () => {
      const issued = await couponService.issueAdminCoupon({
        percentOff: 25,
        issuedToUserId: 'alice',
      });

      const result = await couponService.validateForCheckout(issued.code, 'alice');
      expect(result.code).toBe(issued.code);
    });

    it('returns coupon when issuedToUserId is undefined (global coupon)', async () => {
      const issued = await couponService.issueAdminCoupon({ percentOff: 25 });

      const result = await couponService.validateForCheckout(issued.code, 'anyone');
      expect(result.code).toBe(issued.code);
    });
  });

  describe('redeem', () => {
    it('sets status to REDEEMED and emits COUPON_REDEEMED event', async () => {
      const coupon = await couponService.issueAdminCoupon({ percentOff: 10 });
      eventStore.__reset(); // clear COUPON_ISSUED event

      await couponService.redeem(coupon.code, 'order-123', 'user-1', 100);

      const stored = couponStore.get(coupon.code)!;
      expect(stored.status).toBe('REDEEMED');
      expect(stored.redeemedByOrderId).toBe('order-123');

      const events = eventStore.all();
      expect(events).toHaveLength(1);
      expect(events[0]!.type).toBe('COUPON_REDEEMED');
    });
  });
});
