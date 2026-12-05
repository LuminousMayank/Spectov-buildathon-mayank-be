# Migration inventory

The earlier DataShadow Shop implementation was the migration source. Quick Commerce uses its own databases and Git history.

| Source | Choice | Dependency and reason | Verification |
|---|---|---|---|
| `src/shared/service-auth.ts` | Reuse | Node crypto and Fetch. Retain HMAC-bound service messages, token digests, constant-time equality, and redirect rejection. | Signed and forged callback tests. |
| `src/shared/runtime.ts` | Adapt | Express, Zod and Node SQLite. Retain immediate transactions, schema loading, WAL cleanup, and sanitized errors. Restrict browser origins. Omit old schema upgrades. | CORS, rejected payload, and retention tests. |
| `src/shared/{execution-policy,disclosure,disclosure-transport,disclosure-enforcement,contracts}.ts` | Adapt | Keep the runner, decision engine, strict schema validation, pinned transport and minimal receipts. Add payment, public resources, tracking and separate warehouse coverage. | Policy decision, client rejection, recipient substitution and API validation tests. |
| `src/merchant/{app,orders,db,schema,courier-client}` | Adapt | Keep stock checks, purpose-bound credentials, idempotency, sync retry, and status deduplication. Warehouse IDs replace shopper PINs. Add stock per location, expiring reservations and authoritative payment totals. | Concurrent reservation and signed payment verification. |
| `src/courier/{app,shipments,db,schema,merchant-client}` | Adapt | Keep atomic single-use expiring handoffs, state transitions, transactional outbox and retention. Shipment setup takes a warehouse ID. Courier validates destination coverage independently. | Adapted one-time handoff, cross-order, concurrency and restart tests. |
| `frontend/src/delivery.js` | Adapt | Port local extraction and ambiguity handling to TypeScript. Keep recipient schema independent of extraction. | Phone/email detection and ambiguous address tests. |
| `frontend/src/{Shop,Scene,courier,style}`, warranty module and demo, old seeds/databases | Exclude | Replace cinematic WebGL storefront and warranty with mobile commerce. Remove Three.js and GSAP. Seed fictional items and independent service stores. | Build, imports, routes and complete transaction tests. |
| Payment and optional learning | New | Simulated payment in its own process and store. Learning requires verified browser training and aggregation. | Contract, amount, replay and aggregation tests. |
