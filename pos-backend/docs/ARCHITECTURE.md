# Architecture decisions

This records what was decided for Phase 3 (the backend) and why, so every later step stays
consistent. Change a decision here **before** changing code.

## Principle

The server is the single source of truth. The frontend asks, the server decides. The server never trusts
prices, totals, restaurant, role or status sent by the browser.

## Decisions

| # | Decision |
|---|---|
| 1 | **One shared MongoDB database, strict per-restaurant isolation.** Every restaurant-owned record has a `restaurantId`. |
| 2 | **Permission-based authorization.** Roles are Owner, Manager, Cashier and Kitchen. Waiter can be added later by adding a role to one table; code checks permissions (such as `orders:create`), never role names. |
| 3 | **Password login, opaque server-side sessions** in HTTP-only, Secure, SameSite cookies, stored hashed, with an idle timeout and a maximum duration. PIN login can come later. |
| 4 | **Money is stored as integer paisa.** The existing whole-rupee percentage-discount rounding is preserved (10% of Rs 455 is Rs 46). The frontend conversion is its own step with tests. |
| 5 | **Business day**: server-controlled, default cutoff 4:00 and timezone Asia/Karachi, configurable per restaurant. Computed once at order creation and stored; never recalculated. |
| 6 | **Live updates use Server-Sent Events** with a heartbeat, automatic reconnection and refetching. A missed message is never a lost order. |
| 7 | **Password resets and recovery**: manager-initiated temporary passwords (forced change, all sessions ended, logged, only for roles below the manager). Owner recovery by single-use hashed recovery codes plus a vendor-assisted command-line procedure, audited. |
| 8 | **Onboarding is manual** through a command-line script, never a public endpoint. |
| 9 | **Online-only for the pilot.** Offline use must be evaluated before wider deployment. |

Staff sign in with **restaurant code + username + password** (for example `karachi-grill` / `ali`), so two
restaurants can both have an `ali`. One public site serves the frontend and the API; the server forwards
`/api` to this backend (Vite proxies it in development). This allows secure cookies without cross-site cookies.

## Rules every later step must follow

**Tenant isolation**
- The restaurant ID comes only from the authenticated session, never from the URL or request body.
- Never read or change restaurant-owned data by ID alone; always include the restaurant ID.
- Another restaurant's record answers "not found" (404), never "forbidden".
- Unique indexes include the restaurant ID wherever the value is per restaurant.
- Aggregations and live streams are scoped the same way.
- Automated tests prove one restaurant cannot read or change another's data through any route.

**Permissions**
- Every route declares the permission it needs; a route without one fails the tests.
- All checks happen on the server. Hiding a button is only cosmetic.

**Money and orders**
- Integer paisa only; no floating point for money.
- The server prices orders from its own menu; client prices are ignored.
- An order stores a snapshot (names, unit prices, quantities, discount, restaurant details at that time), so
  receipts never change when the menu changes. Menu items are archived, never deleted.
- Order creation (counter, order, audit record) is one transaction. Status changes are atomic and refuse stale
  updates with a conflict answer (409).
- Each submission carries a client-generated idempotency key; a retry returns the original order. The same key
  with different content is rejected.
- The daily order number is for people. A legal tax-invoice number is a separate concept, added later.
- Orders are cancelled with a reason, never deleted.

**API and errors**
- All routes live under `/api/v1`.
- Every error is `{ "error": { "code", "message", "requestId" } }`. Messages are safe for customers; internal
  detail goes only to the log. No stack traces are ever sent.
- Input is validated strictly (unknown fields rejected). Request bodies are limited to 100 kb.

**Secrets and logging**
- Secrets only in `.env` or the host's settings, never in code, docs, tests or Git.
- Logs are structured JSON; passwords, cookies, tokens, recovery codes and connection strings are redacted.
  The log never contains headers or query strings.

## Structure: a modular monolith

One program, one folder per feature under `src/modules/<feature>/` (routes, service, data access, schemas, tests).
`createApp({ modules })` mounts each feature, so adding one never edits another.

Planned collections: restaurants, users, sessions, menu categories, menu items, orders, counters, audit log.
Designed in from the start so they need no redesign later:
- a reserved optional `branchId` (multi-branch)
- payments as separate records linked to an order, and optional tax lines on an order
- inventory linked to menu items
- internal "order placed" and "order status changed" events that inventory and reports can subscribe to
- a `schemaVersion` on records, and the business day indexed for reports

## Build order

1. **Backend foundation** (this step)
2. Restaurants, staff, login, sessions, permissions, first-owner setup script, recovery codes, resets. Built in four reviewed parts:
   - **2a** data foundation: restaurant and staff records, the restaurant-scoped data layer, roles and permissions (done)
   - 2b password hashing, login and logout, sessions and cookies, protection against password guessing
   - 2c staff management, manager password resets, temporary passwords, the audit log
   - 2d onboarding script (create a restaurant and its owner), recovery codes, vendor recovery tool
3. Paisa conversion in the frontend; the menu in the database
4. Orders API and the frontend placing orders through it
5. Status changes
6. Live sync (SSE)
7. Real login screen and role-based screens
8. Hardening, deployment, backups

## What Step 2a provides

**Records** (`src/db/models/`)
- `Restaurant`: unique lower-case `code` (3 to 30 letters, numbers, hyphens; a few reserved words refused), `name`, `status`
  (active or suspended), `timezone` (default Asia/Karachi), `businessDayStartHour` (default 4), contact details, `schemaVersion`.
- `User` (staff): `restaurantId` (cannot be changed once set), reserved `branchId`, `username` (unique **inside** a restaurant,
  not case sensitive), `displayName`, `role`, `status`, `passwordHash` (hidden from normal queries), and the fields login will use
  (`mustChangePassword`, `failedLoginCount`, `lockedUntil`, `lastLoginAt`, `passwordChangedAt`).
- Indexes are created on purpose when the server starts (`autoIndex` is off). If existing data already breaks a unique rule,
  the server refuses to start and says why.

**The restaurant wall** (`src/db/tenantRepository.js`, `repositories.js`)
- Feature code reads and writes restaurant-owned data only through `createRepositories(restaurantId)`.
- The repository adds the restaurant to every query itself: `{ $and: [ { restaurantId }, <your filter> ] }`.
- It refuses `restaurantId` anywhere in a filter, update or pipeline, and dangerous operators (`$where`, `$lookup`, `$out`...).
- Updates may use only a short allow-list of operators (no `$rename`, no whole-document replacement); `upsert` is not offered.
- There is no delete method. Results are plain objects. IDs that are not real ObjectIds find nothing.
- Lint rules and an architecture test stop feature code from importing the models or from creating plain Express routers.

**Restaurants themselves** (`src/db/platformRepository.js`) are the one cross-restaurant lookup: find an active restaurant by
code (for sign-in), by id, and create one (for the onboarding script). Nothing else.

**Permissions** (`src/domain/access.js`, `src/modules/auth/authorization.js`)
- One table maps roles to permissions; unknown roles and permissions are always denied.
- Every route is created with `createSecureRouter()` and must declare a permission or `PUBLIC`. `createApp` refuses to start if
  any route has no declaration.
- `requirePermission` answers 401 when nobody is signed in and 403 when the role lacks the permission. The sign-in step that
  sets `req.auth = { userId, restaurantId, role }` arrives in Step 2b.

| Permission | Owner | Manager | Cashier | Kitchen |
|---|:-:|:-:|:-:|:-:|
| orders:create | yes | yes | yes | |
| orders:read, orders:updateStatus, menu:read | yes | yes | yes | yes |
| orders:cancel | yes | yes | | |
| menu:manage | yes | yes | | |
| staff:read, staff:manage, staff:resetPassword | yes | yes (below own level) | | |
| reports:view, audit:read | yes | yes | | |
| settings:manage | yes | | | |

These defaults are a proposal to confirm. Discount limits per role belong to the orders step.

## What Step 1 provides

- Express app with `/api/v1/health` (program is running) and `/api/v1/health/ready` (database reachable **and**
  transactions proven by a real test transaction that is rolled back; 503 with no details otherwise).
- Listens on one explicit address (`HOST`, default `127.0.0.1`) so a busy port is detected the same way on every operating system, and the dev server is not exposed to the local network.
- Strict settings validation that never prints a value; secure headers; CORS allowlist; 100 kb body limit; request
  IDs; one error format; redacted logs; clean shutdown; fail-fast start-up if transactions are unavailable.
- `npm run check:db` to test a real Atlas cluster safely.

## Known limits and open items

- **Offline**: with no internet nothing can be ordered. The pilot needs a visible connection banner, disabled order
  placement while offline, retry-safe requests, and a paper-ticket fallback.
- **Tax and compliance**: current FBR / provincial tax-authority rules for restaurant POS software are **not
  researched yet**. They must be before any sale.
- **Data protection and hosting**: legal duties and hosting region are not researched yet.
- **Operations**: backups with a tested restore, uptime alerts, and a support plan are needed before a real pilot.
- **Atlas M0 (free tier)** is for development. Check its transaction and size limits before relying on it, and use a paid
  tier for production. These limits are not verified here.
- **Single server**: live updates will work across several servers later by watching the database's change feed.
