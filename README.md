# Habitat — Hostel Management System

Habitat is a proposed single-institution hostel operations platform. The source plan is [Hostel_Management_System_Development_Plan.docx](./Hostel_Management_System_Development_Plan.docx). No application has been implemented yet.

## Delivery approach

Start with the [implementation workflow](./docs/implementation-workflow.md) and [policy decisions](./docs/policy-decisions.md). The workflow defines the real-world journeys, exception paths, implementation order, and release gates. The policy register separates institutional decisions from temporary MVP assumptions.

## Proposed stack

- Web: React, TypeScript, Vite
- API: Node.js, Express, TypeScript, Zod
- Data: PostgreSQL with Prisma and SQL migrations for database-level constraints
- Tests: Vitest, API integration tests against PostgreSQL, and Playwright

This stack comes from the development plan and can be revised before dependencies are installed. No production credentials or resident data belong in this repository.

## Non-negotiable invariants

1. One student and one bed may each have at most one active allocation.
2. Payment evidence never counts as a posted payment until finance verifies it.
3. Invoice and receipt history is corrected through auditable adjustments, not deletion.
4. Every complaint state change records actor, time, and reason or note.
5. Authorization is enforced in the API for every role and every record, not only in the UI.
