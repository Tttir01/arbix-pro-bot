# Order journal: read-only operations

The dashboard's **Journal** tab includes a read-only panel for unresolved order-intent records. The panel and APIs are diagnostic tools only; they do not submit, retry, cancel, or reconcile orders with an exchange.

## What the panel does

- Lists unresolved journal rows in bounded pages. The API defaults to 50 rows and accepts a maximum of 200 per page. Use the returned `nextCursor` to request another page; an exactly full final page may be followed by one empty page.
- Shows the journal status, request identifier, leg count, and recorded exchange-order-ID count. Legacy text fields are bounded in SQL before transfer; oversized values are omitted from the response and visibly flagged for separate review.
- The database prevents deletion of intent rows and updates to immutable request payload fields; lifecycle/status and operational metadata remain mutable through controlled transitions. Runs a per-intent structural audit of the local event history, bounded to 1,000 events plus one overflow sentinel. It validates event-key presence, format, and uniqueness as well as the lifecycle chain, request-payload fingerprint, creation-event key, and stored status. A valid result means the local event chain matches the journal's stored status; it does **not** prove that an exchange accepted, filled, or cancelled an order. Histories over the cap are flagged `EVENT_HISTORY_TOO_LARGE` for separate review, not reported as valid.
- Uses owner-authenticated API routes and `Cache-Control: no-store` responses.

## Important limitations

- Pages are not a transactional snapshot. A status can change while the operator moves between pages; refresh before making an operational decision.
- The journal is not connected to the PAPER execution endpoint or to an exchange order adapter. This panel cannot reconcile local rows against exchange state.
- Unresolved orders must never be automatically resubmitted. Resolve an ambiguous order only after a separately reviewed exchange-query and reconciliation procedure exists.
- A missing schema, unavailable database, or query failure is reported as an unavailable inventory/audit. These endpoints do not run schema migrations or seed data.
- A `404` audit response means the requested journal intent was not found; a `503` response means the journal could not be queried. Neither response says anything about exchange state.

## Routes

- `GET /api/orders/reconciliation?limit=50&cursor=…` — bounded, read-only unresolved-intent inventory.
- `GET /api/orders/reconciliation/{id}` — read-only structural event-chain audit for one journal intent.

LIVE execution remains hard-locked. These local tests and views are not production readiness evidence; production persistence, exchange adapters, failure recovery, exchange reconciliation, sandbox/shadow testing, independent review, and explicit sign-off remain outstanding.
