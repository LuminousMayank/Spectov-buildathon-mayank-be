# Architecture

```mermaid
flowchart TD
  U["Shopper · no remote account"] --> L["Browser · search, basket, distance, extraction, recommendations and model training"]
  P["IndexedDB · public snapshots and optional local profile"] <--> L
  L --> G["Execution policy · validate, confirm and dispatch"]
  G -->|"Warehouse ID, item IDs, quantities and request ID"| W["Warehouse :4191"]
  G -->|"Amount, currency and intent proof"| M["Simulated payment :4193"]
  G -->|"Address, city, PIN and one-time handoff"| C["Courier :4192"]
  G -->|"Opt-in round-scoped update"| F["Federated learning :4195"]
  W -->|"Shipment reference and warehouse ID"| C
  C -->|"Authenticated shipment progress"| W
  M -->|"Authenticated payment confirmation"| W
  W --> S["Browser · order reconstructed from service results"]
  C --> S
  M --> S
```

## Checkout and recovery

1. Browser loads public catalogue and coverage without a query or location, then filters and ranks warehouses locally. The selected hub ID approximates the shopper's area.
2. Warehouse checks its own current inventory and authoritative prices and reserves stock transactionally for 15 minutes. Identical request IDs return the same reservation. Cancellation or expiry returns the stock once.
3. The signed payment intent binds reference, integer amount, currency and expiry. The simulation writes a pending record before its authenticated callback. A warehouse ACK confirms payment. An interrupted callback is retried with the same payment reference.
4. Warehouse registers the shipment only after payment. The courier checks coverage for the assigned hub and atomically consumes the short-lived handoff on valid destination acceptance. A failed schema check or incompatible PIN leaves the credential usable until expiry.
5. The courier retains the address while needed for the fictional shipment. Delivery clears it in the same transaction as the outgoing progress event. The warehouse deduplicates status callbacks and retains only its operational facts. Browser status comes from the verified warehouse order and courier acceptance. Delivery clears the browser's address once the browser observes the confirmed terminal state.

## Contracts and public data

| Resource or action | Recipient | Boundary |
|---|---|---|
| Catalogue and coverage | Warehouse | Public GET, no query or address. Response has expiry. |
| Reserve or cancel | Warehouse | Strict basket and warehouse contract. Cancel requires an order-scoped credential. |
| Simulated authorization | Payment | Amount, currency, opaque intent, and short-lived proof. No basket or delivery data. |
| Delivery and tracking | Courier / Warehouse | Courier gets street, city and PIN. Warehouse sees the shipment’s status and packing facts. Tracking and delivery use distinct credentials. |
| Model download and contribution | Learning | Public model download. Opt-in update contains six bounded numbers for one round, no history or identifiers across rounds. |

The shared registry drives checkout’s displayed fields, client validation, allowed origin and path, purpose and safe receipt fields. State-changing services independently validate the body and authorization. The browser transport uses explicit authorization headers and omits cookies. The demo fleet binds internal HMACs to request bytes, paths, a short freshness window, and distinct service secrets. Business-event IDs and idempotent state transitions prevent duplicated side effects on signed callback retries.

The browser service worker caches only the built same-origin shell and bundled product assets. Public service data is explicitly stored under separate IndexedDB keys. Operational responses and credentials do not enter the service-worker cache.
