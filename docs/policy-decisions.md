# Institutional policy decision register

The source plan explicitly labels most business rules as proposals. These decisions must be confirmed with a hostel representative before the corresponding feature can be accepted for production. Development may use the temporary assumptions below, but they must remain configurable and visible in staging.

| ID | Decision required | Temporary MVP assumption | Owner / sign-off |
| --- | --- | --- | --- |
| P01 | Institution and hostel scope | One institution, multiple hostels | Product owner |
| P02 | Currency and timezone | PKR, Asia/Karachi for display; UTC storage | Finance |
| P03 | Identity proof and registration | Staff invites students; verified email required | Administration |
| P04 | Eligibility and priority | Warden approves eligibility; numeric priority tier, then submission time, then application ID | Administration |
| P05 | Allocation cycle and offer duration | One active application per student per cycle; 48-hour offer | Warden |
| P06 | Room/bed constraints | Blocked beds excluded; mandatory accessibility requirements cannot be overridden | Warden |
| P07 | Transfer and cancellation | Warden approval and reason; active old bed released only after new assignment commits | Warden |
| P08 | Fee cycle, due date, deposit, penalties | Monthly rent; no automatic penalties or refunds | Finance |
| P09 | Payment verification and refunds | Manual verification by finance; second approval for refunds and write-offs | Finance |
| P10 | Complaint targets and working hours | Targets in source plan are examples only; no automatic SLA promise until confirmed | Warden |
| P11 | Emergency contact and escalation | Display institution-provided emergency number; do not treat a ticket as emergency response | Administration |
| P12 | Data retention and attachments | Private storage; retention duration pending legal/institutional review | Administration |
| P13 | Peak load and availability | Pilot sizing: 50 concurrent users; targets are unverified | Operations |

## Decision protocol

Record the approved value, approver, and date for each policy. Version allocation and fee policies; changes take effect in a new cycle or billing period and do not rewrite historical decisions. Do not deploy a feature to production with an unapproved policy that changes eligibility, money, safety handling, or data retention.
