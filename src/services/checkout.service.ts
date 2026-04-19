import type { Order, Coupon } from '../types/domain.js';
import { type CartStore } from '../store/cart.store.js';
import { type OrderStore } from '../store/order.store.js';
import { type EventStore } from '../store/event.store.js';
import { AppError } from '../lib/errors.js';
import { newUlid } from '../lib/ids.js';
import { orderMutex } from '../lib/mutex.js';
import { config } from '../config.js';
import type { CouponService } from './coupon.service.js';

export interface CheckoutInput {
  userId: string;
  couponCode?: string;
}

export interface CheckoutResult {
  order: Order;
  couponIssued?: Coupon;
}

export class CheckoutService {
  constructor(
    private readonly cartStore: CartStore,
    private readonly orderStore: OrderStore,
    private readonly eventStore: EventStore,
    private readonly couponService: CouponService,
  ) {}

  async checkout(input: CheckoutInput): Promise<CheckoutResult> {
    const { userId, couponCode } = input;

    // Step 1: Load cart — fail early if empty or missing
    const cart = this.cartStore.get(userId);
    if (!cart || cart.items.length === 0) {
      throw AppError.cartEmpty();
    }

    // Step 2: Pre-validate coupon outside mutex (UX fast-fail only)
    let preValidatedCoupon: Coupon | undefined;
    if (couponCode) {
      preValidatedCoupon = await this.couponService.validateForCheckout(couponCode, userId);
    }

    // Step 3: Compute subtotal
    const subtotalINR = cart.items.reduce(
      (acc, item) => acc + item.unitPriceINR * item.quantity,
      0,
    );

    // Step 4: Compute discount (round to 2dp)
    const discountINR = preValidatedCoupon
      ? Math.round(subtotalINR * preValidatedCoupon.percentOff) / 100
      : 0;

    const totalINR = Math.round((subtotalINR - discountINR) * 100) / 100;

    // Step 5: Critical section
    const result = await orderMutex.runExclusive(async (): Promise<CheckoutResult> => {
      // Step 5a: Re-validate coupon inside mutex (TOCTOU guard)
      let validatedCoupon: Coupon | undefined;
      if (couponCode) {
        validatedCoupon = await this.couponService.validateForCheckout(couponCode, userId);
      }

      // Step 5b: Get next sequence
      const seq = this.orderStore.getNextSequence();

      // Step 5c: Build order
      const now = new Date().toISOString();
      const order: Order = {
        orderId: newUlid(),
        userId,
        items: [...cart.items],
        subtotalINR,
        discountINR,
        totalINR,
        couponCodeUsed: couponCode,
        idempotencyKey: undefined,
        createdAt: now,
        status: 'PAID' as const,
        orderSequence: seq,
      };

      // Step 5d: Persist order (increments counter)
      this.orderStore.commitOrder(order);

      // Step 5e: Emit ORDER_PLACED
      this.eventStore.append({
        eventId: newUlid(),
        type: 'ORDER_PLACED',
        occurredAt: now,
        payload: {
          orderId: order.orderId,
          userId,
          orderSequence: seq,
          itemsCount: cart.items.reduce((acc, i) => acc + i.quantity, 0),
          subtotalINR,
          discountINR,
          totalINR,
          couponCodeUsed: couponCode,
        },
      });

      // Step 5f: Redeem coupon if used (coupon service emits COUPON_REDEEMED)
      if (couponCode && validatedCoupon) {
        await this.couponService.redeem(couponCode, order.orderId, userId, discountINR);
      }

      // Step 5g: Issue nth-order coupon if applicable (service emits COUPON_ISSUED)
      let couponIssued: Coupon | undefined;
      if (seq % config.NTH_ORDER === 0) {
        couponIssued = await this.couponService.issueNthOrderCoupon(userId, order.orderId);
      }

      // Step 5h: Annotate order with issued coupon code (in-place; already persisted)
      if (couponIssued) {
        order.couponIssuedForThisOrder = couponIssued.code;
      }

      return { order, couponIssued };
    });

    // Step 6: Clear cart after mutex releases
    this.cartStore.clear(userId);

    // Step 7: Return
    return result;
  }
}
