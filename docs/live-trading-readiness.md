# LIVE trading readiness

**LIVE order submission is intentionally disabled.** The UI, config API, execution API, Telegram commands, and rebalance API must remain fail-closed until the requirements below are implemented and independently verified. PAPER is a simulation, not an exchange execution.

## Safety currently implemented

- The `/api/execute` route rejects requests while the stored mode is LIVE.
- The config API rejects attempts to enable LIVE and adding new exchange credentials before database access. The exchange-connectivity test endpoint returns 410 without network I/O. On startup, the automatic schema migration resets any previously persisted LIVE mode to PAPER and disables auto-execution.
- Telegram `/exec` and `/exec_confirm` are PAPER simulations only and are allowed through the command bridge; `/live` keeps the config on PAPER, while `/live_confirm` stays blocked. No Telegram command creates an exchange order. Menu labels explicitly identify PAPER auto-execution and rebalance as recommendation-only.
- `executeMultiLegLiveOrders` is an unconditional no-network hard lock.
- An additive, idempotent order-intent/event journal foundation now supports request-key deduplication, immutable payload fingerprints, guarded lifecycle transitions, event-level idempotency, database-enforced append-only events, a bounded read-only inventory of unresolved intents, and a journal consistency audit for future reconciliation. These checks do not perform exchange reconciliation or call an exchange; they are not connected to any execution route and cannot submit orders. Phase 3 remains open.
- `/api/rebalance` refuses LIVE rather than labeling a simulated transfer as real; PAPER records and UI use `SIMULATED`/`PAPER-SIM-*`, with no blockchain transaction ID.
- PAPER executions and simulated rebalances write only simulation history; they do not mutate `exchange_balances`, which is reserved for read-only exchange snapshots. New installations no longer seed fictional balances into that snapshot table, and a successful wallet sync replaces that venue's snapshot transactionally.
- Historical `LIVE` rows with a legacy `FILLED` status are treated as unverified and excluded from verified-LIVE performance totals. Only an explicit `LIVE_VERIFIED` reconciliation marker qualifies, and no current route can create one.
- The dashboard disables the LIVE control; mobile setup no longer offers old bridge installer commands.
- Market ticker ingestion rejects non-finite, non-positive, and crossed quotes. Local receive age is measured with a five-second ceiling, while explicitly distinguished from exchange-provided source time.
- The scanner suppresses every candidate arbitrage and spread-matrix row until source timestamps and exchange-provided L2 are verified; it reports the number of internal PAPER estimates suppressed. Full ticker coverage alone cannot unlock that gate.

## Remaining project work by phase

| Phase | Category | Status | Completion evidence |
| --- | --- | --- | --- |
| 0 | Fail-closed baseline, UX, and CI safety foundation | COMPLETE for the current implementation | PR #4 is deployed. This branch's CI check passes; LIVE remains disabled. |
| 1 | Market-data provenance, freshness, and verified L2 | FAIL-CLOSED REPORTING GUARD IMPLEMENTED; provider evidence OPEN | Invalid/crossed quotes are rejected; local feed age is bounded; scanner opportunities and spread matrix are suppressed unless provenance and real L2 can be verified. Current feeds supply neither source timestamps nor L2, so no candidates are published and the provider gate remains OPEN. |
| 2 | Exchange adapters and venue symbol/lot/tick/notional/fee rules | OPEN | Reviewed read-only adapters and isolated rule-validation tests; no live order adapter. |
| 3 | Durable intent/event journal, idempotency, order lifecycle, and recovery | FOUNDATION IMPLEMENTED; PHASE OPEN | PGlite tests cover idempotent/concurrent intent creation, event retries/key conflicts including concurrent duplicate delivery, concurrent lifecycle-transition serialization, payload conflicts, event-write rollback, an ambiguous timeout surviving a database dump/reload without automatic resubmission, additive schema migration, a bounded read-only unresolved-intent inventory, and journal integrity auditing. Still required: fail-closed execution-path integration, production recovery/restart design and tests, timeout/partial-fill/cancel-race scenarios, and independent review. |
| 4 | Exposure/risk controls, kill-switch race handling, reconciliation, audit, and rollback | OPEN | Independent review plus tested cross-venue reconciliation and bounded stop/rollback. |
| 5 | Isolated database integration, exchange sandbox/shadow, canary, and sign-off | OPEN | Isolated persistence + sandbox evidence, followed only by an explicitly approved limited canary and independent sign-off. |

LIVE stays locked until all remaining phases are independently verified. Passing local tests does not close external integration gates.

## Required before any LIVE enablement

Every gate below is **OPEN**. Passing the local safety suite does not close any of them.

| Gate | Status | Evidence still required |
| --- | --- | --- |
| Reviewed exchange adapters: balances, symbol rules, client-ID order submission, query, cancellation, and rate limits | OPEN | Reviewed implementation plus isolated adapter tests; live order submission remains hard-locked. |
| Authenticated, fresh market data including verified L2 for every leg, plus exchange notional/lot/tick/fee rules | OPEN | Local age/quote-shape validation now fails closed and prevents publishing candidates; provider-authenticated source timestamps, real L2, and reviewed venue rules are still absent. |
| Durable order intent/event journal, idempotency before submission, and recovery from timeout, partial fill, cancel race, and restart | OPEN | PGlite tests cover duplicate/concurrent intents and transitions, duplicate and concurrent event delivery, event-key conflicts, event-write rollback, ambiguous-timeout persistence across a database dump/reload without automatic retry, read-only enumeration of unresolved states, and detection of journal/status divergence. Production restart behavior plus timeout, partial-fill, cancel-race, and exchange-reconciliation coverage remain absent; no verified exchange order lifecycle exists. |
| Cross-venue reconciliation, exposure limits, kill-switch race behavior, owner approval, audit log, and rollback | OPEN | Independent review and tests showing bounded exposure and reliable stop/rollback behavior. |
| Isolated-database integration, exchange sandbox/shadow, bounded canary, and explicit sign-off | OPEN | These environments and approvals have not been exercised or recorded. |

Dependency note: the production-only audit is clean; the full development dependency tree currently reports four moderate findings through `drizzle-kit`/`esbuild`. They remain to be reviewed—do not apply a forced major migration-tool downgrade as a blanket fix.

Local route tests use a deliberately unusable localhost database URL, asserting owner-sensitive API paths require a session and self-authenticating bridges pass only to their own guards; LIVE/key config requests fail before storage access; exchange-test, legacy installers, and the quote relay return 410 without network I/O; and wallet-sync OIDC claims from an untrusted repository, Telegram bridge claims from an untrusted workflow event, missing bridge credentials, and a wrong Telegram webhook secret are rejected before storage access. An in-memory PGlite test executes the complete `CREATE TABLE IF NOT EXISTS` initializer twice, checks idempotency and LIVE reset/PAPER defaults. Market-quality unit tests also cover missing/full quote sets, stale/future/missing feed times, invalid quote rejection, and fail-closed reporting without verified L2. These tests do not integrate the production `pg` pool, deployed database, remaining API routes, exchange sandbox, or reconciliation. No live database migration, exchange API call, sandbox test, or canary has been performed here. Passing local tests/build is not evidence that trading is safe. Do not enable LIVE or use trade/withdraw API permissions while any gate is open.
