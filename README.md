# Habitat — Hostel Management System

Habitat is a single-institution hostel operations platform under active development. The source plan is [Hostel_Management_System_Development_Plan.docx](./Hostel_Management_System_Development_Plan.docx).

## Delivery approach

Start with the [implementation workflow](./docs/implementation-workflow.md) and [policy decisions](./docs/policy-decisions.md). The workflow defines the real-world journeys, exception paths, implementation order, and release gates. The policy register separates institutional decisions from temporary MVP assumptions.

## Current stack

- Web: React, TypeScript, Vite
- API: Node.js, Express, TypeScript, Zod
- Data: PostgreSQL with direct parameterized SQL and versioned migration tracking
- Tests: Node's test runner for allocation rules; API integration and browser tests remain to be added

No production credentials or resident data belong in this repository.

## Local setup

Requirements: Node.js 22.18+ and PostgreSQL with permission to create databases and tables. PostgreSQL is not bundled. Then:

1. Run `npm install` in the repository root.
2. Copy `apps/api/.env.example` to `apps/api/.env` and replace the database URL and session secret.
3. Run `npm run setup-db --workspace apps/api` to create the configured database if necessary.
4. Run `npm run migrate --workspace apps/api` to apply the initial schema; the command skips already-applied migrations.
5. Run `npm run seed --workspace apps/api` to create a synthetic 20-bed hostel.
6. Set `BOOTSTRAP_ADMIN_EMAIL` and a strong `BOOTSTRAP_ADMIN_PASSWORD` in `apps/api/.env`, run `npm run bootstrap --workspace apps/api` and `npm run verify-admin --workspace apps/api`, then remove those two values from the file. The verification command catches an existing account with a different password; bootstrap does not overwrite it.
7. Run `npm run dev` and open `http://localhost:5173`.

The API listens on port 4000 by default; PostgreSQL normally uses port 5432 in `DATABASE_URL`. Test with `npm run typecheck`, `npm test`, `npm run test:db --workspace apps/api`, `npm run test:api --workspace apps/api`, and `npm run build`. The database and API smoke tests use the development database and clean up their synthetic users. Run `npm run expire-offers --workspace apps/api` on a schedule; scheduling is not configured yet.

## Implemented so far

- Server-side sessions and role checks; administrator can create student and staff accounts through the API.
- Hostel inventory listing and seeded example capacity.
- Student application, warden review, deterministic allocation preview, transactional offer creation, accept/decline, check-in and checkout endpoints.
- Invoice creation, student payment-reference submission, manual finance verification, payment allocation and numbered receipts in the database.
- Resident complaint submission, staff work queue, assignment, status transitions and history records.
- Responsive student and staff web screens for the main journeys.

## Not production-ready yet

This is a working MVP foundation, not the complete release described in the plan. Before real residents use it, add institution-approved policies, building-scoped permissions, staff/account management UI, secure invitation and password reset, login rate limiting/MFA, private payment/complaint file uploads, payment reversals and refunds, complaint SLA jobs, allocation-policy versioning, transfer handling, database integration and concurrency tests, backup/restore drills, and a staging security/accessibility review. The current `001_initial.sql` migration is intended for a fresh empty database; subsequent schema changes need new versioned files.

## Non-negotiable invariants

1. One student and one bed may each have at most one active allocation.
2. Payment evidence never counts as a posted payment until finance verifies it.
3. Invoice and receipt history is corrected through auditable adjustments, not deletion.
4. Every complaint state change records actor, time, and reason or note.
5. Authorization is enforced in the API for every role and every record, not only in the UI.
