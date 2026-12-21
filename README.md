# LendLoop

**Borrow what you need. Lend what you don't.**

LendLoop is a tool-lending board for a neighborhood. Neighbors list the tools they're happy to lend, ask to borrow each other's tools for a date range, and approve or decline requests. n8n sends a notification whenever a request changes and a daily reminder for loans that are overdue.

![Public page](docs/screenshots/home.png)

| Browse (member) | Incoming requests (lender) |
| --- | --- |
| ![Browse](docs/screenshots/browse.png) | ![Incoming](docs/screenshots/incoming.png) |
| **My requests (borrower)** | **Admin: automation health** |
| ![My requests](docs/screenshots/my-requests.png) | ![Admin](docs/screenshots/admin-automation.png) |

## Stack

- **Next.js 16** (App Router) + TypeScript + Tailwind CSS 4
- **Clerk** for authentication
- **Convex** for data, backend logic, scheduling and HTTP endpoints. Self-hosted in Docker for local development; Convex Cloud works without code changes.
- **n8n** (self-hosted in Docker) for the notification and reminder workflows
- **Vitest + convex-test**: 18 tests covering access control, the signed integration, retries and idempotency

## Contents

- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Architecture](#architecture)
- [Security decisions](#security-decisions)
- [Data minimization](#data-minimization)
- [Tests](#tests)
- [What I would change for production](#what-i-would-change-for-production)

## Quick start

You need Node 20+, npm and Docker with Compose v2.

```bash
npm install

# 1. Infrastructure: Convex backend + dashboard and n8n, all bound to 127.0.0.1
cp infra/.env.example infra/.env
# fill every value in infra/.env with: openssl rand -hex 32
(cd infra && docker compose up -d)

# 2. App settings
cp .env.local.example .env.local
(cd infra && docker compose exec convex ./generate_admin_key.sh)   # paste into CONVEX_SELF_HOSTED_ADMIN_KEY
```

**3. Clerk.** Put your Clerk keys in `.env.local`. To try it without a Clerk account, `npx clerk init --accountless` writes temporary development keys there instead. Then add a JWT template named `convex` in the Clerk dashboard (Configure → JWT templates → New → Convex), or activate the Convex integration. Convex accepts tokens with `aud: "convex"` only.

```bash
# 4. Server-side settings for Convex (Clerk issuer, n8n URL, both HMAC secrets)
./scripts/setup-convex-env.sh

# 5. Deploy the Convex functions and keep them in sync while developing
npx convex dev

# 6. n8n: open http://localhost:5678 once and create the owner account, then
./scripts/n8n-import.sh

# 7. Run the app on http://localhost:3300
npm run dev
```

Sign in once, then make yourself admin. Admin can only be granted from the CLI, never from the app:

```bash
npx convex run users:grantAdmin '{"email":"you@example.com"}'
# optional demo data, including an overdue loan borrowed by you:
npx convex run seed:demo '{"borrowerEmail":"you@example.com"}'
```

To see the reminder flow work, open **LendLoop - Overdue reminders** in n8n and click *Execute workflow*. The manual trigger runs the same path as the daily schedule. Afterwards, *My requests* shows "Return reminder sent … (mock)". The Convex dashboard is at http://localhost:6791.

**Using Convex Cloud instead of Docker:** run `npx convex dev` without the `CONVEX_SELF_HOSTED_*` variables. Cloud functions can't reach `http://n8n:5678`, so expose n8n through a tunnel and set `N8N_WEBHOOK_URL` to the public URL. Also set `LENDLOOP_CONVEX_SITE_URL` in `infra/.env` to `https://<deployment>.convex.site`.

## Environment variables

**`infra/.env`** (Docker Compose)

- `CONVEX_INSTANCE_SECRET`: secret for the self-hosted Convex instance
- `N8N_ENCRYPTION_KEY`: encrypts the credentials n8n stores
- `CONVEX_TO_N8N_SECRET`: HMAC key Convex uses to sign webhook calls; n8n verifies them
- `N8N_TO_CONVEX_SECRET`: HMAC key n8n uses to sign calls to Convex; Convex verifies them
- `LENDLOOP_CONVEX_SITE_URL`: optional. Defaults to `http://convex:3211`, the Convex HTTP actions address inside the Compose network.

**`.env.local`** (Next.js and the Convex CLI)

- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` and the `NEXT_PUBLIC_CLERK_*_URL` routes
- `CONVEX_SELF_HOSTED_URL`, `CONVEX_SELF_HOSTED_ADMIN_KEY`, `NEXT_PUBLIC_CONVEX_URL`

**Convex deployment environment** (set by `scripts/setup-convex-env.sh`)

- `CLERK_JWT_ISSUER_DOMAIN`: Clerk Frontend API URL; Convex validates JWTs against its JWKS
- `N8N_WEBHOOK_URL`: the request-notification webhook
- `CONVEX_TO_N8N_SECRET`, `N8N_TO_CONVEX_SECRET`: the same two values as in `infra/.env`

## Architecture

```
 Browser ── Clerk session ──▶ Next.js (UI only, no API routes)
    │
    │  Convex client + Clerk JWT (template "convex")
    ▼
 Convex  queries / mutations ── every function checks identity, role and ownership
    │  mutation writes the change AND an outbox row in one transaction
    │  scheduler ─▶ deliver action ── POST, HMAC-signed ──▶ n8n "Request notification"
    │                 retries 10s → 20s → … (6 tries)          verify → 202 → notify (mock)
    │                                                          │
    │  HTTP actions  /n8n/activity  ◀──── signed write-back ───┘  idempotency key notify:<eventId>
    │                /n8n/overdue-loans ◀── signed ── n8n "Overdue reminders" (daily 09:00 UTC)
    │                /n8n/activity  ◀── signed ── one reminder per loan, key reminder:<loanId>:<date>
    │                /n8n/failures  ◀── signed ── n8n "Error handler" (error workflow of both)
```

**Data model** (`convex/schema.ts`)

- `users`: Clerk `tokenIdentifier`, display name, email, `role` (`admin` | `user`), `trustedLender`
- `tools`: owner, name, category, condition, description, `status` (`active` | `deleted` by owner | `removed` by admin)
- `loans`: a borrow request that becomes a loan once approved. `pending → approved → returned`, or `declined` / `cancelled`. Also holds reminder count and time.
- `outbox`: one row per domain event with delivery status, attempts and last error
- `automationEvents`: write-backs from n8n, unique by `idempotencyKey`
- `automationFailures`: failed n8n runs reported by the error workflow

**Rules**

- A tool can't be borrowed by its owner.
- Dates must be today or later, start at most 90 days ahead and last at most 30 days.
- Approved loans can't overlap.
- A borrower has at most one pending request per tool.
- Only the lender approves, declines and marks the tool returned. A tool on loan can't be deleted.
- When a listing is deleted or removed, its open requests are cancelled and the borrowers are notified.
- Dates are calendar days in UTC.

**Workflows** (`n8n/workflows/*.json`)

1. **LendLoop - Request notification.** A webhook receives the signed event. The workflow verifies the signature and timestamp against the raw body and acknowledges with `202`, so Convex marks the event delivered. It then builds the message for the right person (lender or borrower) and logs it as a mock notification. Finally it writes `notification_sent` back to Convex, signed and retried up to 4 times. A bad signature gets `401` and nothing else runs.
2. **LendLoop - Overdue reminders.** Runs on a daily schedule, with a manual trigger for testing. It calls `POST /n8n/overdue-loans`, signed. Convex returns approved loans that are past their end date and haven't been reminded today. The workflow sends one reminder per borrower, then writes `reminder_sent` back. Convex records it once and increments the loan's reminder count.
3. **LendLoop - Error handler.** The error workflow for both of the above. It reports the workflow name, execution id, failing node and error message to `POST /n8n/failures`. These show up on the admin **Automation** tab together with Convex-side deliveries that gave up; each of those has a **Retry** button.

## Security decisions

**Authorization**

- All authorization happens in Convex functions (`convex/lib/auth.ts`: `requireUser`, `requireAdmin`), never only in the UI. The `/app` layout also requires a Clerk session (`auth.protect()`), but that only decides what to render.
- Ownership checks answer `NOT_FOUND` rather than `FORBIDDEN`, so other members' listing and request ids can't be probed.
- Roles live in the Convex `users` table, not in client-editable Clerk metadata. New users are always `user`. `admin` can only be granted by an internal function run from the CLI with the deployment admin key.
- All input is validated server-side: argument validators, length limits, real calendar dates, date windows, enum values.

**Integration with n8n**

- Both directions use HMAC-SHA256 over `timestamp.rawBody`. Each direction has its own secret, so a leaked n8n secret can't forge events going the other way.
- Timestamps more than 5 minutes off are rejected, which limits replays. Signatures are compared in constant time, and a tampered body fails verification.
- Bodies over 16 KB are rejected. Loan ids from n8n are normalized against the `loans` table.
- Secrets exist only in environment variables (`infra/.env` → container env → n8n `$env`, and the Convex deployment env). The exported workflow JSON contains none; `grep -ri secret n8n/workflows` shows only env-variable names.
- Write-backs are idempotent. `automationEvents.idempotencyKey` is unique per event (`notify:<eventId>`) and per loan per day (`reminder:<loanId>:<date>`). n8n retries, re-runs or Convex re-deliveries can't create duplicate records, double-count reminders or remind someone twice in one day.

**Reliability**

- Failures never stay silent. Convex-side deliveries use a transactional outbox, exponential backoff and a terminal `failed` state with the last error. n8n-side runs use per-node retries plus the error workflow. Both kinds land on the admin Automation tab.

**Infrastructure**

- Every Docker port is bound to `127.0.0.1`.
- Next.js sends `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and a restrictive `Permissions-Policy`, and doesn't send `X-Powered-By`.

## Data minimization

- **Public page:** tool name and category only. No owner, description or ids. Enforced in the `tools.publicList` query, not by hiding fields in the UI.
- **Members:** see the lender's first name and the "Trusted lender" badge. Never emails or full names of other members. Admins see emails because they manage members.
- **Events sent to n8n:** event type, loan id, status and dates, tool name, the recipient's first name and email (needed to notify), and the actor's first name. No descriptions, borrower notes or other users' data.
- **Overdue endpoint:** returns only what a reminder needs: tool name, due date, days overdue, the borrower's first name and email, and the lender's first name.
- **n8n:** the verification node outputs only the parsed event, so request headers and signatures aren't passed downstream. Mock notifications log masked emails (`b***@example.com`). Execution data is pruned after 7 days (`EXECUTIONS_DATA_PRUNE`).
- **Clerk:** the JWT template carries just `name` and `email` beyond the standard claims.

## Tests

```bash
npm test          # vitest + convex-test, 18 tests
npm run typecheck # Next.js app and Convex functions
npm run lint
```

The suite covers:

- owner-only edit and delete
- admin-only actions rejected for normal users
- unauthenticated calls
- server-side validation and date rules
- the full request → approve → return flow, including the outbox events it emits
- overlapping bookings
- signature verification, including unsigned, wrong key, stale and tampered requests
- delivery retries ending in `failed`, then an admin retry
- idempotent write-backs
- the overdue query skipping loans already reminded today

I also ran the whole loop against the running stack: real Clerk tokens, self-hosted Convex and the imported n8n workflows. That covered requests producing "Lender notified", n8n down → retries → delivered once it came back, a second reminder run on the same day doing nothing, and a failing write-back appearing as a workflow failure.

## What I would change for production

**Hosting**

- Convex Cloud (or self-hosted Convex on Postgres with backups) and a Clerk production instance with its own domain.
- n8n in queue mode with Postgres, external task runners, TLS, SSO for the editor, and the webhook path behind a reverse proxy with rate limiting.

**Notifications**

- A real email provider (Postmark or Resend) with templates, per-user notification preferences and unsubscribe.
- Deduplicate notifications on `eventId` inside n8n as well, not just the write-back.

**Secrets**

- Rotate HMAC secrets with a key id header, accepting two keys during rotation.
- Keep a short-lived nonce store to reject replays inside the 5-minute window.

**Abuse and auditing**

- Rate limits on mutations (e.g. the Convex rate-limiter component), especially borrow requests.
- An audit log of admin actions: removals, trusted-lender changes and role grants.

**Privacy**

- A Clerk `user.deleted` webhook that anonymizes the member's data.
- A data retention policy for old loans and automation events.
- Per-user time zones for due dates instead of UTC.

**Operations**

- Sentry on the frontend and backend, and Datadog or similar for n8n and Convex logs.
- An alert when the reminder workflow hasn't reported in 26 hours.
- A Convex cron that sweeps outbox rows stuck in `pending`.

**Delivery**

- CI with lint, typecheck and tests on every PR.
- A preview deployment per branch, dependency scanning and a CSP header.
