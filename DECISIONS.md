# DECISIONS.md — Ecommerce Cart Checkout API

**Version:** 0.1.0
**Scope:** Take-home assignment for a senior backend engineering role.

---

## Preamble

This API manages three surfaces: a shopping cart, a checkout flow with coupon application, and an admin layer for manual coupon issuance and metrics reporting. The central business rule — issue a discount coupon every Nth successful order — is deceptively simple but creates a real concurrency problem: under parallel load, multiple requests can race to become the Nth order, causing over-issuance or double-spend. Every structural decision in this codebase flows from that constraint.

The decisions below reflect a deliberate scope: ship a clean, well-reasoned v0.1.0 in roughly one day of focused work, not a system designed for 10K QPS or a multi-region deployment. In-memory storage is explicitly allowed. What is not allowed is sloppy thinking. Where a production upgrade path is obvious, it is called out. Where a choice was genuinely close, the runner-up is documented. The goal is to demonstrate how we reason about tradeoffs, not to over-engineer past the actual requirements.

---

## Decision 1: Stack — Bun + Fastify + TypeScript + Zod + Vitest

**Context:** The assignment does not mandate a runtime or framework. The primary concern is demonstrating clear thinking and correct concurrency behavior, not picking a flashy stack. That said, tooling choices affect how fast we can iterate and how clearly the code reads.

**Options considered:**
- **Option A: Node + Express + TypeScript** — the most common choice; large ecosystem; no surprises. Downside: Express has no built-in schema validation, no built-in Pino support, and slower cold-start test cycles.
- **Option B: Bun + Fastify + TypeScript + Zod + Vitest** — Bun provides near-instant TypeScript execution without a transpile step; Fastify ships with Pino built-in and a schema-driven route model; Vitest tests start in under a second. Downside: Bun is newer and less universally installed.
- **Option C: Hono + Bun** — trendy, lightweight. Downside: Hono's plugin ecosystem for rate-limiting, helmet, and OpenAPI validation is less mature than Fastify's; it would require more from-scratch glue.

**Choice:** Option B. Fastify's plugin model and built-in Pino integration reduce boilerplate without hiding what is happening. Zod gives us composable, runtime-safe schema validation that doubles as documentation. Vitest's fast startup makes the concurrency tests — which involve hundreds of parallel promises — practical to run on every save.

**Tradeoffs accepted:** Evaluators without Bun installed need one extra install step. The README documents a Node 20+ fallback (`npm run` scripts work with both runtimes).

---

## Decision 2: In-Memory Storage

**Context:** The assignment explicitly states no database is required. The question is whether to use in-memory primitives (`Map`) directly or introduce an abstraction layer.

**Options considered:**
- **Option A: Raw module-level Maps** — simplest possible approach; no ceremony. Downside: business logic leaks into routes; hard to test in isolation; impossible to swap without touching every caller.
- **Option B: Store classes with a stable interface, Map-backed implementation** — each entity (`Cart`, `Order`, `Coupon`, `Event`, `IdempotencyKey`) gets its own `*Store` class with a clear method surface. Downside: a few more files.
- **Option C: SQLite in-process (e.g., via `bun:sqlite`)** — persistent, queryable, familiar SQL. Downside: adds a real dependency, requires schema migrations, and is out of scope for a stateless take-home.

**Choice:** Option B. Each `store/*.ts` file is a thin class wrapping a `Map`. Services depend on these classes by constructor injection, which makes unit tests trivial — pass a fresh store instance, no global state to clean up. The interface boundary means a Redis or Postgres implementation is a drop-in replacement.

**Tradeoffs accepted:** State is lost on restart. This is documented in the README and is an accepted limitation for v0.

**Migration path:** Replace the `Map`-backed class with a Redis adapter (using `ioredis`) or a Drizzle/Prisma adapter. The service layer does not change.

---

## Decision 3: Event-Sourced Metrics

**Context:** The metrics endpoint needs to report total orders, revenue, discounts, and coupon issuance counts. The naive approach is to maintain running counters that increment on each event. The problem with counters is auditability: if a bug over-counts, you cannot replay history to correct it.

**Options considered:**
- **Option A: Mutable counters** — e.g., `totalOrders++` on each checkout. Fast reads (O(1)). Downside: no audit trail; impossible to backfill or correct after a bug; not representative of how production systems handle analytics.
- **Option B: Append-only event log, metrics derived by fold** — every domain event (`ORDER_PLACED`, `COUPON_ISSUED`, `COUPON_REDEEMED`) is appended to an immutable array. The metrics endpoint folds over that array to compute aggregates. Downside: O(N) read time grows with order volume.
- **Option C: CQRS with a separate read model** — maintain both an event log and a pre-computed projection. Consistent O(1) reads. Downside: projection sync logic adds complexity; overkill for take-home scale.

**Choice:** Option B. The event log is the single source of truth. Every number in the metrics response traces back to a discrete event — there are no black-box counters. This is the correct senior-level signal: understanding that derived state is safer than mutated state.

**Tradeoffs accepted:** Metrics reads are O(N) in the number of events. At take-home scale this is irrelevant. At production scale, a cache or snapshot after every N events resolves it.

**Migration path:** Add a `metricsSnapshot` that the MetricsService updates on every event append. The fold becomes an O(1) lookup plus a tail scan of events since the last snapshot.

---

## Decision 4: Typed Discriminated-Union Event Payloads

**Context:** Events are the foundation of the metrics system. The shape of each event's `payload` determines what the `MetricsService` can safely access at compile time.

**Options considered:**
- **Option A: `payload: Record<string, unknown>`** — flexible, no extra types to maintain. Downside: every caller must cast or narrow; a field rename or typo is a runtime error, not a compile-time error.
- **Option B: Discriminated union on `type`** — `ORDER_PLACED | COUPON_ISSUED | COUPON_REDEEMED`, each with a concrete payload interface. TypeScript narrows automatically on `event.type`. Downside: a few more lines in `domain.ts`.

**Choice:** Option B. The `MetricsService` iterates the event log and switches on `event.type`. With a discriminated union, TypeScript guarantees that accessing `event.payload.orderSequence` inside a `case 'ORDER_PLACED'` branch is safe. Without it, that access is a cast and a silent bug waiting to happen.

**Tradeoffs accepted:** Every new event type requires a new union member and payload interface. This is the correct constraint — it forces an intentional decision about what data gets persisted.

---

## Decision 5: Mutex-Protected Critical Section

**Context:** The Nth-order coupon rule is a read-modify-write on a global counter. Under concurrent load, without coordination, multiple requests can read the same counter value, both conclude they are the Nth order, and both issue coupons — over-issuing by a factor proportional to concurrency.

**Options considered:**
- **Option A: No protection** — simplest code. Fails the concurrency requirement immediately.
- **Option B: `async-mutex` singleton** — a single `Mutex` instance wraps the counter read, order write, coupon issuance, and event emission. Requests queue behind the lock. Downside: reduces checkout throughput to one at a time per process. Acceptable because checkout is I/O-bound and the critical section is microseconds of in-memory work.
- **Option C: Atomic CAS with optimistic retry** — compare-and-swap on the counter; retry if another write landed first. More throughput on high-concurrency workloads. Downside: significantly more complex; requires retry logic in the service layer; overkill for in-memory operations.
- **Option D: Database-level transaction with `SELECT FOR UPDATE`** — correct for a persistent store. Not applicable with in-memory storage.

**Choice:** Option B. The mutex guarantees exactly-once nth-order coupon issuance and linearizes all writes. The critical section is fast (no I/O, all in-memory), so serialization cost is negligible. The implementation is straightforward and verifiable.

**Tradeoffs accepted:** A single process can serve only one checkout at a time through the critical section. This does not matter at take-home scale. For production horizontal scaling, replace with a distributed lock (Redlock on Redis) and move state to a shared store.

---

## Decision 6: Coupon Source Taxonomy

**Context:** Coupons can originate from two places: an admin manually issuing one via `POST /admin/coupons`, or the system automatically issuing one on the Nth order. Metrics need to distinguish between them. Without a `source` field, the admin endpoint and the automatic trigger are indistinguishable in the data.

**Options considered:**
- **Option A: No source field** — coupons are just coupons. Simpler model. Downside: metrics cannot answer "how many coupons were system-issued vs. manually issued?", which is a basic operational question.
- **Option B: `source: 'admin' | 'nth_order'`** — a literal union field on every coupon. Metrics split by source. Downside: one more field per coupon.

**Choice:** Option B. The metrics endpoint returns `couponsIssued: { admin: N, nth_order: N, total: N }`. Without the `source` field, this breakdown is impossible. The cost is one additional string per coupon record.

**Tradeoffs accepted:** The taxonomy is binary. If a third source (e.g., promotional campaign, referral bonus) is added later, the union expands — a minor, compile-time-visible change.

---

## Decision 7: User-Scoped Nth-Order Coupons

**Context:** When the system issues a coupon on the Nth order, who can use it? A global coupon means any user could redeem a reward earned by a different user's purchase history.

**Options considered:**
- **Option A: Global coupons** — any user can redeem any active coupon. Simpler checkout logic; no ownership check. Downside: the reward is not personal; nothing stops user B from redeeming a coupon earned by user A's third order.
- **Option B: User-scoped coupons** — `issuedToUserId` is set to the triggering user when `source = 'nth_order'`. Checkout validates that `coupon.issuedToUserId === userId` if the field is set. Admin coupons can optionally be scoped too (via the `issuedToUserId` body field). Downside: one more validation branch in `CouponService.validateForCheckout`.

**Choice:** Option B. A reward system that lets any user claim another user's coupon is broken by design. The ownership check is two lines of code. The `COUPON_NOT_OWNED` error code makes the rejection explicit and debuggable on the client side.

**Tradeoffs accepted:** Admin-issued coupons without `issuedToUserId` are globally redeemable. This is intentional — admins issuing a store-wide promo should not need to target a specific user.

---

## Decision 8: API Versioning Under `/api/v1/`

**Context:** Versioning a REST API at the path level is a well-understood pattern with a clear upgrade story. The question is when to add it.

**Options considered:**
- **Option A: No versioning** — routes at `/cart/items`, `/checkout`, etc. Saves a few characters. Downside: adding a breaking change later requires either a flag day or indefinitely maintaining the old behavior behind the same path.
- **Option B: Path-prefix versioning** — all routes under `/api/v1/`. Next breaking version goes to `/api/v2/`. Old clients continue to work against `/api/v1/` while being migrated. Downside: slightly longer paths; requires a routing decision at day one.
- **Option C: Header versioning** — `Accept: application/vnd.api.v1+json`. More flexible, but harder to test and harder to explain in a Postman collection.

**Choice:** Option B. Path versioning is visible, cacheable, and trivially testable. Starting with `/api/v1/` from day one costs nothing and avoids a future migration. The health endpoint lives at `/health` (no version) because it is infrastructure, not business API.

**Tradeoffs accepted:** URL paths are slightly longer. Admin routes follow the same prefix (`/api/v1/admin/...`), which is conventional.

---

## Decision 9: Idempotency via Composite Key and 24-Hour TTL

**Context:** Mobile clients and retry logic in distributed systems can send the same checkout request more than once. Without idempotency, retries create duplicate orders.

**Options considered:**
- **Option A: No idempotency** — simplest. Broken for any retry-capable client.
- **Option B: Idempotency-Key header, user-scoped composite key** — the client sends an `Idempotency-Key: <string>` header. The server stores the response keyed by `(userId, idempotencyKey)` for 24 hours. On duplicate submission with the same key AND the same body hash, return the stored response. If the body differs, return `IDEMPOTENCY_CONFLICT` (409). Downside: body hash comparison adds a SHA-256 on each submission.
- **Option C: Global idempotency key without user scoping** — simpler key lookup but allows cross-user key collisions (user A submitting key `"retry-1"` and user B submitting key `"retry-1"` would collide). Not acceptable.

**Choice:** Option B. The composite `(userId, idempotencyKey)` key prevents cross-user collisions. The 24-hour TTL is long enough to cover typical mobile retry windows (minutes to hours) and short enough to bound memory growth in the idempotency store. Body hash validation prevents a subtle bug where the same key is reused with a different request body (e.g., a different coupon code) — that scenario returns a 409 rather than silently returning a stale response.

**Tradeoffs accepted:** Idempotency is opt-in. Clients that do not send the header get no protection. This is standard behavior — making it mandatory would break any client that doesn't implement the header, including simple curl tests.

---

## Decision 10: Admin Auth via Static Bearer Token with `timingSafeEqual`

**Context:** Admin endpoints must be protected. The options range from no auth to full JWT with a proper identity provider.

**Options considered:**
- **Option A: No auth** — routes are open. Completely inappropriate even for a take-home.
- **Option B: Static bearer token from `.env`, compared with `timingSafeEqual`** — simple, requires no external service. The token is never stored in code; it lives in `.env`. `timingSafeEqual` prevents timing-based enumeration attacks (where an attacker infers the token length or prefix from response timing). Downside: a single shared token for all admins; no revocation per principal; not production-ready.
- **Option C: JWT with a signing key** — supports per-user claims, expiration, rotation. Downside: requires issuing tokens, managing keys, handling expiry — a substantial addition with no corresponding assignment requirement.

**Choice:** Option B. The assignment does not require multi-admin support or token rotation. A static bearer token with constant-time comparison is secure for its scope. The README and DECISIONS.md both call this out explicitly as a v0 design with a documented upgrade path.

**Tradeoffs accepted:** Anyone with the token has full admin access. There is no per-principal audit trail. Rotation requires redeploying with a new env var.

**Migration path:** Replace the `adminAuthHook` with a JWT verification middleware. The hook interface does not change — only the implementation swaps.

---

## Decision 11: Cart Merge Semantics

**Context:** `POST /cart/items` receives a `productId` and a quantity. If the product already exists in the cart, there are two behaviors: create a second line item (duplicate), or increment the quantity of the existing one.

**Options considered:**
- **Option A: Allow duplicate line items** — simpler logic; one code path. Downside: a client that calls add-to-cart twice ends up with two line items for the same product at checkout, which is confusing and likely wrong from the user's perspective.
- **Option B: Merge by productId** — if the product already exists, `item.quantity += newQuantity`. The cart max of 100 line items applies to distinct products. Downside: clients cannot easily distinguish "I want two separate lots of apples with different shipping dates" — but that level of granularity is out of scope.

**Choice:** Option B. Merge semantics are friendlier and more forgiving of client-side bugs (e.g., a network retry that re-sends an add-to-cart). The PRD explicitly specifies this behavior. The 100 line-item cap applies to distinct products, which is the meaningful limit.

**Tradeoffs accepted:** There is no way to add the same product twice to end up with two separate line items. For this use case, that is a feature, not a bug.

---

## Decision 12: Coupon Code Format — `SAVE-XXXXXX`

**Context:** Coupon codes need to be unique, human-readable enough to type (for customer support scenarios), and hard to guess.

**Options considered:**
- **Option A: Plain ULID** — collision-free, sortable, 26 characters. Downside: no recognizable prefix; too long and opaque for a coupon code that a human might read or type.
- **Option B: `SAVE-XXXXXX` where XXXXXX is 6 crypto-random Crockford base32 characters** — the `SAVE-` prefix makes the code's purpose immediately recognizable in logs and support tickets. Crockford's base32 excludes ambiguous characters (`I`, `L`, `O`, `U`) that are hard to distinguish visually. 6 characters from a 32-character alphabet = 32^6 ≈ 1 billion codes, providing ~30 bits of entropy. Downside: theoretical collision probability is non-zero, but negligible for expected coupon volume.
- **Option C: UUID** — familiar, but 36 characters with hyphens; no recognizable prefix; not human-friendly.

**Choice:** Option B. The `SAVE-` prefix makes coupons self-documenting. Crockford base32 avoids the visual ambiguity of `0`/`O` and `1`/`I`. Thirty bits of entropy is more than sufficient for a take-home scenario. ULIDs are used everywhere else (order IDs, event IDs) precisely because they are sortable and timestamp-prefixed — coupon codes have different constraints.

**Tradeoffs accepted:** On collision (probability ~1 in 10^9 per draw), `newCouponCode()` must be called again. The current implementation does not retry on collision — this is acceptable at take-home scale and documented as a known gap.

---

## Decision 13: Error Taxonomy with Enumerated Codes

**Context:** Error responses need to be machine-actionable by API clients. A client that switches on `error.message` strings breaks whenever a message is reworded. A client that switches on HTTP status codes alone cannot distinguish "coupon expired" from "coupon already used" — both are 400.

**Options considered:**
- **Option A: HTTP status only** — 400/401/404/409/429/500. Simple. Downside: insufficient granularity for client-side error handling.
- **Option B: Enumerated `error.code` in the response body** — every failure path has a named code: `CART_EMPTY`, `CART_NOT_FOUND`, `COUPON_INVALID`, `COUPON_EXPIRED`, `COUPON_REDEEMED`, `COUPON_NOT_OWNED`, `IDEMPOTENCY_CONFLICT`, `VALIDATION_ERROR`, `UNAUTHORIZED`, `RATE_LIMITED`, `INTERNAL`. Clients switch on `error.code`; the human-readable `message` is for display only. Downside: more codes to maintain; each new failure path requires a code.

**Choice:** Option B. The error code set is defined as a TypeScript union in `domain.ts` — adding a code requires updating the type, which means the compiler enforces completeness. The `AppError` class has a static factory per code, so every throw site is consistent. This is the pattern that makes API integrations stable over time.

**Tradeoffs accepted:** Eleven distinct codes is more to document than five HTTP statuses. The cost pays for itself the first time a client needs to show a specific "this coupon was already redeemed" message rather than a generic "request failed."

---

## Decision 14: Structured Logging with Pino and Redaction

**Context:** Log output needs to be parseable in production (JSON for log aggregators like Datadog or CloudWatch) and readable in development (formatted, colorized). Sensitive request fields must never appear in logs.

**Options considered:**
- **Option A: `console.log`** — zero setup. Breaks log aggregation; no structured fields; no redaction.
- **Option B: Pino** — Fastify's built-in logger, fastest serialization among Node.js loggers (asynchronous write, no sync I/O on hot path). Supports per-environment transports (`pino-pretty` in dev, raw JSON in production). Redaction via a path list. Downside: `pino-pretty` is a dev dependency only; production JSON is not human-readable without tooling.
- **Option C: Winston** — more familiar to many Node.js developers. Downside: not Fastify-native; slower serialization; more configuration required for the same features.

**Choice:** Option B. Pino is the Fastify ecosystem's native choice and the most performant. Every request gets a `requestId` (from `x-request-id` header or generated ULID) bound to the child logger — correlation is automatic. The redaction list (`req.headers.authorization`, `req.headers["idempotency-key"]`, `*.password`, `*.token`) ensures that secrets never land in log output regardless of what a handler logs.

**Tradeoffs accepted:** Production logs are machine-readable JSON. Running `bun run dev` with `pino-pretty` is required for human-readable output locally. This is a standard trade-off, not a limitation.

---

## Decision 15: Rate Limiting — Tiered, In-Memory

**Context:** Without rate limiting, checkout and admin endpoints are open to abuse. The question is where to limit and at what threshold.

**Options considered:**
- **Option A: No rate limiting** — easiest. Inappropriate for any externally-accessible API.
- **Option B: Global limit only** — 100 req/min/IP on everything. Protects against volumetric abuse. Downside: a client could spend all 100 requests hammering checkout, which is the most expensive endpoint.
- **Option C: Tiered limits** — global 100 req/min/IP baseline; stricter 20 req/min/IP on `POST /checkout` and `/admin/*`; health endpoint exempt. Implemented via `@fastify/rate-limit` per-route config override. Downside: slightly more configuration.

**Choice:** Option C. The checkout endpoint performs the most work (mutex acquisition, coupon validation, order persistence, event emission). Giving it a tighter limit protects system throughput. Admin endpoints are low-traffic by nature — the tighter limit there prevents enumeration of coupons or metrics. Health is exempt because probes must be unthrottled.

**Tradeoffs accepted:** The in-memory rate-limit bucket is process-local — horizontal scaling means each process has an independent counter. A client sending 19 req/min to three replicas sends 57 req/min effectively. For production, move to a Redis-backed rate limiter with a shared counter across instances.

---

## Decision 16: Graceful Shutdown

**Context:** A server that exits immediately on `SIGTERM` can drop in-flight requests, leave the order counter in an inconsistent state (if the mutex is held), or fail to emit the final events.

**Options considered:**
- **Option A: `process.exit(0)` on signal** — simplest. Drops any in-flight requests immediately.
- **Option B: Fastify's `app.close()` with a hard deadline** — `app.close()` stops accepting new connections and waits for in-flight handlers to complete. A 10-second `setTimeout` forces `process.exit(1)` if close does not complete in time. Downside: slightly more code; a hung handler blocks shutdown until the deadline.

**Choice:** Option B. `app.close()` is two lines of code in `index.ts`. The 10-second deadline prevents a hung mutex holder from blocking a deploy indefinitely. SIGTERM and SIGINT are both handled, which covers Kubernetes pod eviction and `Ctrl+C` in local dev.

**Tradeoffs accepted:** In-flight requests that are still waiting on the mutex when the deadline fires will be aborted by `process.exit(1)`. This is correct — it is preferable to a deploy that hangs forever. In a production system with persistent storage, the order counter's durability would guarantee recoverability; here, in-memory state is discarded cleanly.
