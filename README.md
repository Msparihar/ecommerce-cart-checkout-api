# ecommerce-cart-checkout-api

A TypeScript + Fastify ecommerce backend implementing cart, checkout, and a discount reward system that issues coupons every Nth order. In-memory storage, event-sourced metrics, mutex-protected concurrency, idempotent checkout, structured logging, rate limiting, and graceful shutdown.

---

## Quick Start

```bash
bun install
cp .env.example .env
bun run dev
```

Verify the server is up:

```bash
curl http://localhost:3000/health
```

---

## Prerequisites

- **Bun 1.1+** — recommended. Install: https://bun.sh
- **Node 20+ fallback** — if Bun is unavailable, replace `bun` with `npm` in all commands. The scripts in `package.json` are compatible with both runtimes. TypeScript compilation still uses `tsc`.

---

## Environment Variables

Copy `.env.example` to `.env` and adjust as needed. All variables are validated at startup via Zod — the server fails fast on bad config.

| Variable | Description | Default |
|---|---|---|
| `PORT` | TCP port the server listens on | `3000` |
| `NODE_ENV` | Runtime environment (`development` / `production`) | `development` |
| `LOG_LEVEL` | Pino log level (`trace`, `debug`, `info`, `warn`, `error`) | `info` |
| `ADMIN_TOKEN` | Static bearer token for `/admin/*` routes | `change-me-super-secret-admin-token` |
| `NTH_ORDER` | Issue a coupon every Nth successful order | `3` |
| `COUPON_PERCENT` | Percent discount on system-issued coupons | `10` |
| `COUPON_TTL_DAYS` | Days until a system-issued coupon expires | `7` |
| `RATE_LIMIT_GLOBAL_MAX` | Max requests per window per IP (all routes) | `100` |
| `RATE_LIMIT_CHECKOUT_MAX` | Max requests per window per IP on `/checkout` and `/admin/*` | `20` |
| `RATE_LIMIT_WINDOW` | Rolling window for rate limits | `1 minute` |
| `IDEMPOTENCY_TTL_HOURS` | How long idempotency keys are cached | `24` |

---

## Available Scripts

| Script | Command | What it does |
|---|---|---|
| `dev` | `bun run dev` | Start with file-watching hot reload |
| `start` | `bun run start` | Start without watching (production-like) |
| `build` | `bun run build` | Compile TypeScript to `dist/` |
| `test` | `bun run test` | Run all tests once |
| `test:watch` | `bun run test:watch` | Run tests in watch mode |
| `test:coverage` | `bun run test:coverage` | Run tests with V8 coverage report |
| `typecheck` | `bun run typecheck` | Type-check without emitting (`tsc --noEmit`) |
| `lint` | `bun run lint` | ESLint on `src/` and `tests/` |

---

## API Overview

All routes (except `/health`) are prefixed with `/api/v1`. Responses follow a consistent envelope:

- Success: `{ "data": <payload>, "error": null }`
- Failure: `{ "data": null, "error": { "code": "<ErrorCode>", "message": "..." } }`

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | None | Liveness probe |
| `POST` | `/api/v1/cart/items` | None | Add item to cart (merges if productId exists) |
| `GET` | `/api/v1/cart/:userId` | None | Get a user's cart |
| `DELETE` | `/api/v1/cart/:userId/items/:productId` | None | Remove a single line item |
| `DELETE` | `/api/v1/cart/:userId` | None | Clear the entire cart |
| `POST` | `/api/v1/checkout` | None | Convert cart to order, optionally apply coupon |
| `POST` | `/api/v1/admin/coupons` | Bearer token | Manually issue a discount coupon |
| `GET` | `/api/v1/admin/coupons` | Bearer token | List coupons (filterable by status/source) |
| `GET` | `/api/v1/admin/metrics` | Bearer token | Aggregate metrics derived from event log |

See `postman_collection.json` for full request/response examples.

---

## Sample Requests

**Add an item to a cart:**

```bash
curl -X POST http://localhost:3000/api/v1/cart/items \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "alice",
    "productId": "p-apple",
    "name": "Apple",
    "unitPriceINR": 120,
    "quantity": 2
  }'
```

**Checkout (no coupon):**

```bash
curl -X POST http://localhost:3000/api/v1/checkout \
  -H "Content-Type: application/json" \
  -d '{ "userId": "alice" }'
```

**Checkout with a coupon and idempotency key:**

```bash
curl -X POST http://localhost:3000/api/v1/checkout \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: order-attempt-001" \
  -d '{ "userId": "alice", "couponCode": "SAVE-AB3X7K" }'
```

**Admin: view metrics:**

```bash
curl http://localhost:3000/api/v1/admin/metrics \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

**Admin: issue a coupon manually:**

```bash
curl -X POST http://localhost:3000/api/v1/admin/coupons \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -d '{ "percentOff": 15, "expiresInDays": 14, "issuedToUserId": "alice" }'
```

---

## Architecture at a Glance

```
HTTP Request
    │
    ├─ @fastify/helmet        (security headers)
    ├─ @fastify/rate-limit    (global + per-route bucket, in-memory)
    ├─ requestIdHook          (x-request-id propagation)
    │
    ├─ routes/                (Zod schema validation at boundary)
    │     ├─ cart.ts
    │     ├─ checkout.ts      ──► CheckoutService
    │     ├─ admin.coupons.ts ──► CouponService
    │     └─ admin.metrics.ts ──► MetricsService
    │
    ├─ services/
    │     ├─ CartService      ──► CartStore (Map<userId, Cart>)
    │     ├─ CheckoutService  ──► orderMutex ──► OrderStore + EventStore + CouponService
    │     ├─ CouponService    ──► CouponStore + EventStore
    │     └─ MetricsService   ──► EventStore (read-only, fold over events[])
    │
    └─ stores/                (plain Map-backed in-memory state)
          ├─ cart.store.ts
          ├─ order.store.ts   (global sequence counter lives here)
          ├─ coupon.store.ts
          ├─ event.store.ts   (append-only; sole source for metrics)
          └─ idempotency.store.ts
```

The mutex (`lib/mutex.ts`) wraps the entire order-write critical section: counter increment, order persist, coupon redemption, and event emission all happen atomically under the lock.

---

## Project Structure

```
ecommerce-cart-checkout-api/
├── src/
│   ├── index.ts                    # Boot, DI wiring, graceful shutdown
│   ├── app.ts                      # Fastify factory (logger, helmet, rate-limit, error handler)
│   ├── config.ts                   # Env loader — Zod-validated, fails fast
│   ├── routes/
│   │   ├── cart.ts
│   │   ├── checkout.ts
│   │   ├── admin.coupons.ts
│   │   ├── admin.metrics.ts
│   │   └── health.ts
│   ├── services/
│   │   ├── cart.service.ts
│   │   ├── checkout.service.ts     # Critical section + TOCTOU guard
│   │   ├── coupon.service.ts
│   │   └── metrics.service.ts      # Fold over events[]
│   ├── store/
│   │   ├── cart.store.ts
│   │   ├── order.store.ts          # Global sequence counter
│   │   ├── coupon.store.ts
│   │   ├── event.store.ts          # Append-only event log
│   │   └── idempotency.store.ts
│   ├── lib/
│   │   ├── errors.ts               # AppError + static factories per error code
│   │   ├── logger.ts               # Pino with redaction list
│   │   ├── mutex.ts                # Singleton order mutex (async-mutex)
│   │   └── ids.ts                  # newUlid(), newCouponCode()
│   ├── middleware/
│   │   ├── admin-auth.ts           # timingSafeEqual bearer check
│   │   ├── error-handler.ts        # AppError → typed JSON response
│   │   └── request-id.ts           # x-request-id propagation
│   └── types/
│       └── domain.ts               # Cart, Order, Coupon, Event (discriminated union)
├── tests/
│   ├── unit/
│   │   ├── cart.service.test.ts
│   │   ├── coupon.service.test.ts
│   │   └── metrics.service.test.ts
│   ├── integration/
│   │   ├── checkout-flow.test.ts
│   │   ├── idempotency.test.ts
│   │   └── admin.test.ts
│   └── concurrency/
│       └── nth-order.test.ts
├── docs/
│   └── prd/
│       └── v0.1.0.md
├── postman_collection.json
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── .env.example
├── DECISIONS.md
└── README.md
```

---

## Testing

```bash
bun run test            # all suites once
bun run test:coverage   # with line coverage (target: >80% on services)
```

**What the concurrency test proves** (`tests/concurrency/nth-order.test.ts`): fires 100 `Promise.all` parallel checkouts with `NTH_ORDER=3` and asserts exactly 33 coupons were issued, order sequences 1–100 are unique and contiguous, and no sequence number was duplicated or skipped. This proves the mutex correctly serializes counter increments under full concurrency.

**What the double-spend test proves** (`tests/integration/checkout-flow.test.ts`): two concurrent checkouts submit the same coupon code simultaneously. Exactly one succeeds with a discount applied; the other fails with `COUPON_REDEEMED`. This is the TOCTOU guard in action — the second request wins the pre-validate race but loses the re-validate inside the mutex.

---

## Design Decisions

Every non-obvious choice — stack selection, storage model, concurrency strategy, coupon scoping, idempotency design — is documented with full context in [`DECISIONS.md`](./DECISIONS.md). The PRD that drove the implementation lives at [`docs/prd/v0.1.0.md`](./docs/prd/v0.1.0.md).

---

## Assumptions and Limitations

- **In-memory only.** All state is lost on process restart. This is acceptable for a v0 take-home. Migration path: each `store/*.ts` exposes a stable interface — swap the `Map`-backed implementation for Redis or Postgres without touching services or routes.
- **No real auth.** `userId` is caller-provided with no verification. Admin auth is a static bearer token compared with `timingSafeEqual`. Upgrade path: JWT + a proper identity service.
- **No payment gateway.** Checkout marks orders as `PAID` synthetically. Real payment integration would wrap the critical section in a two-phase commit or use a saga pattern.
- **Single process.** The in-memory mutex works correctly only within a single Node/Bun process. Horizontal scaling requires a distributed lock (e.g., Redlock) and a shared store.
- **INR only.** No multi-currency support. Prices are stored as plain numbers; currency semantics are enforced by convention.

---

## License

MIT
