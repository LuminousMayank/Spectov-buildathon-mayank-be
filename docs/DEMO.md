# Five-minute demonstration

Use Chrome desktop with mobile emulation beside DevTools Network. Turn on Preserve log. Use only the fictional note and payment. Keep authorization headers and the demo role key out of the recording. Start with a fresh browser profile and use the isolated startup commands in the README.

| Time | Show |
|---|---|
| **0:00–0:55** | Open the account-free shop. Wait for public prefetch, clear Network, and search for a personal-care product. Show no search-related dispatch. Return to the shop, add sea salt ridge chips and whole rolled oats, and use the basket’s ₹220 budget assistant. Review substitutions before applying them. |
| **0:55–2:20** | Continue to delivery, use the fictional note and extract it locally. Review the three recipients, confirm stock, authorize simulated payment, and authorize the delivery address. Inspect the POST request bodies in order. |
| **2:20–3:10** | Leave Orders open after confirming the delivery address. The simulation marks the parcel packed at about 10 seconds, collected at 20, out for delivery at 28, and delivered at 40. Compare the service views against the combined browser receipt before delivery. After delivery, show the warehouse basket and courier destination cleared and the simulated payment record removed. |
| **3:10–3:55** | Switch DevTools offline and reload. Run local search, warehouse coverage, or basket optimization with the saved catalogue. Attempt to begin a remote checkout and show it waits. Reconnect explicitly before confirming a new checkout. |
| **3:55–4:35** | Use two independent profiles in the Privacy centre. Enable local personalization and choose different everyday favourites. Opt into learning, load the shared model, train locally and approve each contribution. Show the version change and inspect the update payload. |
| **4:35–5:00** | Revisit Orders and Privacy. Show the recipient receipts, verified state and what stayed local. |

## Automated evidence

`npm test` covers local calculation, client-side blocking before dispatch, independent recipient rejection, price integrity, recovery and duplicate requests, shipment retention, and learning. The trusted local Network panel permits independent inspection of actual recipient origins and fields. Direct requests with invalid payloads reach the receiving test API before it rejects them. Use the test result to show that rejected fields are not stored.

### Automatic order demo

The simulated delivery begins once the courier accepts the address. Keep Orders open for roughly 40 seconds and watch packing, collection, out for delivery and delivery confirmation. The legacy demo-role controls remain available for manual troubleshooting.
