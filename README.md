# DataShadow Quick Commerce — Backend

Four independent services power account-free grocery checkout. The warehouse reserves the basket, payment authorizes a fictional charge, and the courier accepts a confirmed delivery address. The browser reconstructs the order from their responses. A fourth service aggregates optional model updates for recommendations.

[Companion frontend](https://github.com/LuminousMayank/Spectov-buildathon-mayank-fe)

![DataShadow's mobile order page after fictional delivery completed](docs/images/delivery-confirmation.webp)

## Architecture

```mermaid
flowchart LR
    Browser["DataShadow browser<br/>Local search, basket and recommendations"]
    Browser -->|"Item IDs, quantities, warehouse ID"| W["Warehouse :4191"]
    Browser -->|"Amount, currency, signed intent"| P["Simulated payment :4193"]
    Browser -->|"Street, city, PIN, one-time grant"| C["Courier :4192"]
    Browser -->|"Opt-in bounded model update"| L["Learning :4195"]
    P -->|"Authenticated payment confirmation"| W
    W -->|"Shipment setup and packing status"| C
    C -->|"Authenticated delivery progress"| W
    W --- WDB[("Warehouse SQLite")]
    P --- PDB[("Payment SQLite")]
    C --- CDB[("Courier SQLite")]
    L --- LDB[("Learning SQLite")]
```

## Run locally

Requires Node.js 24. Run the frontend separately at `http://127.0.0.1:5195`. Use the linked frontend repository for its commands. Stop a previous DataShadow deployment first if it uses the same ports.

```sh
npm ci
npm run dev
```

The launcher generates a local `.env` containing separate service credentials and enables the fictional fulfilment workflow. Service databases go under `data/` and stay outside Git.

To run the backend with Docker:

```sh
npm run setup
docker compose up --build -d
```

| Service | Local origin | Job |
|---|---|---|
| Warehouse | `http://127.0.0.1:4191` | Public catalogue and coverage, inventory, reservation, tracking |
| Courier | `http://127.0.0.1:4192` | One-time address handoff and parcel status |
| Payment | `http://127.0.0.1:4193` | Signed intent validation and simulated authorization |
| Learning | `http://127.0.0.1:4195` | Model download, scoped contributions and aggregation |

## Demo and retention

After the browser authorizes simulated payment and the courier accepts the address, the fulfilment demo advances automatically in about 40 seconds. After delivery the courier clears the destination and driver assignment, the warehouse clears its basket and payment details, and the payment service removes its transaction. Minimal status and retry references expire after ten minutes. Generic disclosure receipts expire after 30 days.

Payment and delivery use fictional data. The learning service averages bounded updates. Individual updates can still reveal information about training data.

## Verify and explore

```sh
npm run build
npm test
npm run demo:inspect
```

For Docker, use `docker compose exec -T courier node scripts/inspect.ts courier`. Replace both instances of `courier` to inspect another service.

- [Readme assets and documentation](docs/README.md)
- [Architecture, contracts and trust boundaries](docs/architecture.md)
- [Migration audit](docs/MIGRATION.md)
- [Five-minute demo walkthrough](docs/DEMO.md)
