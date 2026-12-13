# Habitat implementation workflow

## 1. Delivery principles

Build a modular monolith with a web client, API, worker, and PostgreSQL database. Complete one vertical slice at a time: schema, authorization, service, API, UI, audit trail, and focused tests. Use synthetic records throughout development. Keep local, staging, and production separate. A screen is not done merely because it renders; its state changes, permissions, failure paths, and audit evidence must work.

The [policy register](./policy-decisions.md) identifies institutional decisions. Until signed off, its assumptions are development defaults, not promises to residents.

## 2. Actors and authority

| Actor | Owns | Must not do |
| --- | --- | --- |
| Student | Own profile, application, offer response, payment evidence, complaints | Allocate beds, verify payments, read other residents |
| Warden | Eligibility review, occupancy, allocation, transfers, complaint triage | Post money or bypass hard capacity constraints |
| Finance officer | Fee plans, invoices, payment verification, receipts, adjustments | Allocate rooms or read private complaint details |
| Maintenance staff | Assigned complaint work and updates | Browse unrelated student records or financial details |
| Administrator | Staff roles, inventory policy, reports, audit oversight | Silently bypass domain constraints |

Every API query must filter by both role and resource scope (ownership, assigned hostel, or assigned complaint). Unauthorized and nonexistent records should not disclose private details.

## 3. Resident lifecycle

1. Staff invitation or approved registration creates a pending account. Verify identity before enabling an application.
2. Student completes profile and submits one application per allocation cycle with ranked room preferences and mandatory needs.
3. Warden reviews eligibility with a recorded reason. Rejection is visible to the applicant with an appropriate safe explanation.
4. An approved application enters a deterministic queue. Allocation preview shows rank, eligible beds, exclusions, and proposed outcome without modifying occupancy.
5. Commit rechecks inventory and eligibility inside a transaction. The student receives a time-limited offer or an explicit waitlist reason.
6. Student accepts or declines. Acceptance is not check-in. Expiry or decline releases the reservation and prompts the next waitlisted candidate.
7. Warden records check-in, approved transfer, and checkout. Checkout closes occupancy history without deleting it. Departure disables access according to policy while preserving financial and audit records.

**Exceptions:** missing mandatory documents; policy changes during a cycle; a bed blocked after preview; simultaneous claims on the final bed; an expired offer accepted late; student declines; transfer target becomes occupied; student checks out with a balance. Each must have an explicit conflict or review outcome, not a silent reassignment.

## 4. Allocation state and invariant

Application: `draft → submitted → under_review → approved | rejected`; approved applications can be `waitlisted` with a reason. Offer: `offered → accepted → checked_in → checked_out`, or `offered → declined | expired`. Transfers form an atomic replacement with a recorded reason.

Rank applicants by approved priority tier, submission timestamp, then stable ID. Filter out blocked, occupied, ineligible, or inaccessible beds before applying preferences and a stable bed-ID tie-breaker. Store policy version and decision explanation. Enforce one active bed per student and one active student per bed using database uniqueness constraints; application-level checks alone are insufficient. Preview and commit use the same policy logic, while commit revalidates under locks. Repeated requests use idempotency keys.

## 5. Money lifecycle

1. Finance publishes a versioned fee plan. Billing snapshots the plan into immutable invoice items with a unique resident-period key.
2. Student sees invoice, due date, and derived balance. Evidence upload creates a pending payment claim only.
3. Finance checks the external bank/cash record and posts a verified payment once. Allocate all or part to invoices; excess remains unapplied credit.
4. Issue a numbered receipt for posted money. Display unpaid, partial, paid, or overdue from posted balances, never a manually toggled flag.
5. Correct mistakes through authorized reversal, credit note, refund, or write-off with an approval reason and linked original entry.

Use integer minor units or fixed decimal. Prevent negative amounts, duplicate provider references, over-allocation, and duplicate verification in transactions. A billing rerun must not duplicate invoices. Reconcile ledger totals against statements before release.

## 6. Complaint lifecycle

Student submits a category, location, description, optional private attachment, and urgency. The system returns a ticket number and emergency instruction when relevant. Warden triages, assigns a handler and due date, and tracks acknowledgement. Maintenance staff records internal work notes separately from resident-visible updates. Resolution includes a summary; the resident may confirm closure or request reopening within policy.

Valid progression: `submitted → triaged → assigned → in_progress → resolved → closed`; documented rejection or reopening follows explicit policy. Every transition validates role and current state and writes an event with actor and timestamp. Scheduled checks flag overdue tickets and notify the warden. Attachments remain private, scanned, size/type limited, and accessible only to authorized parties.

## 7. Implementation sequence and exit gates

| Slice | Build | Exit gate |
| --- | --- | --- |
| 0. Requirements | Confirm policies, journeys, ERD, access matrix, acceptance examples | Product owner approves decisions affecting eligibility, money, safety and privacy |
| 1. Foundation | Monorepo, configuration, CI, schema migrations, seed, secure sessions, RBAC | Login, role and cross-user API tests pass |
| 2. Inventory and applications | Hostel hierarchy, bed statuses, profile, application and review | Availability and ownership tests pass |
| 3. Allocation | Preview, transactional commit, waitlist, offers, transfer and checkout | Last-bed concurrency, idempotency and expiry tests pass |
| 4. Finance | Fee versions, invoices, evidence, verification, ledger, receipts | Reconciliation, partial payment, rerun and reversal tests pass |
| 5. Complaints | Ticket lifecycle, private uploads, assignments, SLA job | End-to-end resident-to-maintenance test passes |
| 6. Operations | Dashboards, exports, audit log, notifications, responsive/accessibility work | Staff tasks and mobile resident tasks pass UAT |
| 7. Release | Staging, security review, load test, backup/restore drill, runbook | Pilot acceptance criteria signed off; rollback rehearsed |

Do not defer authorization, audit logs, or database invariants to a final polish phase; add them with each slice.

## 8. Definition of done for every feature

- Agreed business rule and acceptance examples recorded.
- Database migration is reversible or has a documented recovery strategy.
- Server validates input and authorization by role and object scope.
- Success, empty, invalid, conflict, loading, and retry states are handled in the UI.
- Domain state change and audit/outbox event commit consistently.
- Focused unit and integration tests cover important invariants and forbidden access.
- Keyboard and mobile flow checked; no sensitive data leaks into logs or exports.
- API contract and operator guidance updated.

## 9. Pilot and production workflow

Develop locally with synthetic seed data. CI runs lint, typecheck, unit/integration tests, migration check, and builds. Deploy the same approved build to staging; run end-to-end tests and institutional UAT. Validate backups by restoring to an isolated database, confirm alerting and secret configuration, then promote to production. After deployment, run smoke tests for login, application, allocation preview, invoice balance, and complaint submission. Keep the previous application build and a database recovery procedure ready. Monitor failed jobs, payment reconciliation, occupancy conflicts, and overdue complaints daily during the pilot.
