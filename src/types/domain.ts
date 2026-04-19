// ─── Shared primitives ───────────────────────────────────────────────────────

export type ISO8601 = string;

// ─── Cart ────────────────────────────────────────────────────────────────────

export interface CartItem {
  productId: string; // regex /^[a-zA-Z0-9_-]{1,64}$/
  name: string; // length 1..200
  unitPriceINR: number; // min 0.01, max 10_000_000
  quantity: number; // min 1, max 1000
}

export interface Cart {
  userId: string; // regex /^[a-zA-Z0-9_-]{3,64}$/
  items: CartItem[]; // max 100 line items
  updatedAt: ISO8601;
}

// ─── Order ───────────────────────────────────────────────────────────────────

export interface Order {
  orderId: string; // ulid
  userId: string;
  items: CartItem[];
  subtotalINR: number;
  discountINR: number;
  totalINR: number;
  couponCodeUsed?: string;
  couponIssuedForThisOrder?: string; // set if this was the nth order
  idempotencyKey?: string;
  createdAt: ISO8601;
  status: 'PAID';
  orderSequence: number; // global counter (1, 2, 3...)
}

// ─── Coupon ──────────────────────────────────────────────────────────────────

export type CouponSource = 'admin' | 'nth_order';
export type CouponStatus = 'ACTIVE' | 'REDEEMED' | 'EXPIRED';

export interface Coupon {
  code: string; // e.g., "SAVE-7F3K2M"
  source: CouponSource;
  percentOff: number; // 1..100
  issuedToUserId?: string; // set when source=nth_order (or admin-scoped)
  issuedAt: ISO8601;
  expiresAt: ISO8601; // default +7 days
  status: CouponStatus;
  redeemedByOrderId?: string;
  redeemedAt?: ISO8601;
}

// ─── Event (discriminated union, append-only log) ────────────────────────────

export type Event =
  | {
      eventId: string;
      type: 'ORDER_PLACED';
      occurredAt: ISO8601;
      payload: {
        orderId: string;
        userId: string;
        orderSequence: number;
        itemsCount: number; // sum of quantities
        subtotalINR: number;
        discountINR: number;
        totalINR: number;
        couponCodeUsed?: string;
      };
    }
  | {
      eventId: string;
      type: 'COUPON_ISSUED';
      occurredAt: ISO8601;
      payload: {
        code: string;
        source: CouponSource;
        percentOff: number;
        issuedToUserId?: string;
        expiresAt: ISO8601;
        triggeringOrderId?: string; // set when source=nth_order
      };
    }
  | {
      eventId: string;
      type: 'COUPON_REDEEMED';
      occurredAt: ISO8601;
      payload: {
        code: string;
        orderId: string;
        userId: string;
        discountINR: number;
      };
    };

// ─── Error codes (PRD §6, decision 13) ───────────────────────────────────────

export type ErrorCode =
  | 'CART_EMPTY'
  | 'CART_NOT_FOUND'
  | 'COUPON_INVALID'
  | 'COUPON_EXPIRED'
  | 'COUPON_REDEEMED'
  | 'COUPON_NOT_OWNED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'INTERNAL';
