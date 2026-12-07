# Tierwise

**Offline-first subscription billing.** Billing staff manage a tiered plan catalogue, start
subscriptions with coupons, and move customers between plans with **day-accurate proration**, even when
the back office is offline. Downgrades turn into **account credit**, upgrades into a prorated charge on
the next invoice, and an **idempotent renewal run** issues exactly one invoice per subscription period.

![stack](https://img.shields.io/badge/stack-TypeScript%20·%20React%20·%20Node.js%20·%20MariaDB-d97706)
![offline](https://img.shields.io/badge/offline--first-PWA-111827)
![license](https://img.shields.io/badge/license-MIT-blue)

## Features

### Plan catalogue
* Monthly and yearly plans in tiers. Plans are **immutable**: a price change is a new plan code, so live
  subscriptions are never repriced by accident.
* **Coupons**: percent (basis points, at most 100 %) or fixed amount, valid for N invoices or forever,
  with a redemption limit enforced under a row lock.

### Subscriptions
* Billing **in advance**: starting a subscription invoices the first period immediately.
* Billing periods follow the calendar with **month-end clamping** (Jan 31 → Feb 28/29).
* **Plan change** preview in the app: days left, credit for the unused old plan, charge for the new plan,
  and the net result. A positive net is added to the next invoice; a negative net becomes customer credit.
  Monthly ↔ yearly switches wait for renewal.
* **Cancel at period end**: the subscription ends at the next renewal without a new invoice.

### Renewal run
* Invoices every period that has started on or before the chosen date, catching up missed periods.
  A unique key on `(subscription, period_start)` makes the run safe to repeat.
* Invoice totals: plan price + prorated charges, minus coupon discount, minus account credit, never below zero.

### Reports (online)
* `GET /api/reports/mrr`: monthly recurring revenue by plan (yearly plans count 1/12).

## Roles and scope

| Role | Can |
| --- | --- |
| `PRICING` | publish plans, create coupons |
| `BILLING` | start, change and cancel subscriptions, run renewals |

The device **sync scope** is the business-unit code (`BU_01`); customers are opaque codes (`CUST_0001`).

## Domain commands

| Command | Rules enforced server-side |
| --- | --- |
| `plan.publish` | `PRICING`, new code only |
| `coupon.create` | `PRICING`, percent ≤ 100 %, positive value, redemption limit |
| `subscription.start` | `BILLING`, active plan, no duplicate live subscription, coupon not exhausted, first invoice |
| `subscription.changePlan` | active subscription, same interval, change date inside the current period |
| `subscription.cancel` | active subscription only; ends at renewal |
| `renewal.run` | not in the future, one invoice per period, credit and coupon cycles applied |

## Data model (MariaDB)

| Table | Purpose |
| --- | --- |
| `plans`, `coupons` | catalogue and discounts (with redemption counter) |
| `subscriptions` | current period, status, pending prorated charge, coupon cycles used |
| `plan_changes` | proration history (credit and charge per change) |
| `customer_credit` | account credit balance per customer (`CHECK >= 0`) |
| `invoices` | one per subscription period, with discount, credit applied and amount due |
| `sync_mutations`, `sync_change_log` | exactly-once command log and the change feed devices pull |

## Architecture

```
apps/
  web/      React 18 + Vite PWA (TypeScript). Dexie (IndexedDB) holds every synced row and the outbox.
  server/   Node.js 20 + Express API (TypeScript). MariaDB through the official `mariadb` driver.
packages/
  shared/   Domain rules, validation schemas (zod) and money helpers used by both sides, with unit tests.
```

### Offline-first sync

1. **Every write is a command.** The app never edits server rows directly. It writes an optimistic
   local row (flagged *pending sync*) and appends a command with a client-generated `mutationId` to an
   IndexedDB **outbox**, in the same local transaction.
2. **Push.** When the device is online the outbox is sent in order to `POST /api/sync/push`. Each
   command runs in its own MariaDB transaction and is recorded in `sync_mutations`, so a replayed
   command returns its first result: commands are applied **exactly once**.
3. **Validate on the server.** Business rules are enforced against authoritative data. A broken rule
   rejects the command; the device shows it under *Sync issues* where it can be retried or discarded
   (discarding also removes the optimistic row).
4. **Pull.** Applied commands append row snapshots to `sync_change_log`. Devices pull them incrementally
   by sequence number (`GET /api/sync/pull?since=`), filtered by the device's **sync scope**.
5. **Background loop.** Sync runs on start, when the network returns, when the app becomes visible and
   every 15 seconds, with exponential back-off on failure. The service worker caches the app shell only;
   API data never goes through the HTTP cache.

Reports marked *online* in the app are computed by the server and need a connection; every other
screen reads IndexedDB and works offline.

## Getting started

Requirements: **Node.js 20.11+** and **MariaDB 10.6+** running locally or on your network. No Docker needed.

```bash
npm install
cp apps/server/.env.example apps/server/.env   # then replace every CAPITALISED placeholder
npm run db:migrate                              # creates the database and applies migrations/
npm run db:seed                                 # optional demo reference data (codes only)
npm run dev                                     # API on :4000, PWA on :5173 (proxied /api)
```

Open `http://localhost:5173`, then use **Settings** to choose the operator code, roles and sync scope
of this device. Install the app from the browser menu to use it as a standalone PWA.

| Script | What it does |
| --- | --- |
| `npm run dev` | API (tsx watch) and web (Vite) together |
| `npm run build` | Production build of the API (`apps/server/dist`) and the PWA (`apps/web/dist`) |
| `npm run typecheck` | Strict TypeScript check of every workspace |
| `npm test` | Unit tests of the shared domain rules (Vitest) |
| `npm run db:migrate` / `db:seed` | Apply SQL migrations / load demo reference data |

## Configuration

All configuration lives in `apps/server/.env` (see `.env.example`). Every value in the example is a
`CAPITALISED_PLACEHOLDER`; nothing real is committed.

| Variable | Meaning |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MariaDB connection |
| `CORS_ORIGIN` | Comma separated list of allowed browser origins |
| `ORG_NAME`, `ORG_CONTACT` | Placeholders printed on documents |

## Security and privacy

* **No personal data.** People, sites and counterparties are identified by opaque codes
  (`USER_001`, `SITE_001`…). Names, addresses, phone numbers and e-mails are deliberately not modelled;
  labels in the seed are `CAPITALISED_PLACEHOLDERS`.
* **No passwords or API keys.** The API expects an identity-aware proxy (OIDC, mTLS…) in front of it
  that injects verified `X-Actor-Id`, `X-Actor-Roles` and `X-Sync-Scope` headers. The headers set by the
  Settings screen are for local development only. Never expose the API directly.
* Every command is validated with zod and by server-side rules, runs in a transaction, and is
  audit-logged with actor, device and result in `sync_mutations`.

## License

[MIT](LICENSE): free to use, modify and distribute.
