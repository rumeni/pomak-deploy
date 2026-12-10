# Collaboration service agreements (MVP)

A collaboration is independent of its services. The client requests a visible catalog service, optionally replacing one active agreement. The coach sends an exact price offer and may offer automatic renewal for weekly/monthly services; the athlete explicitly accepts the terms, with renewal opt-in off by default. Acceptance replaces the old agreement atomically, not the collaboration. Multiple active agreements are permitted.

Catalog names, currency, period and session count are snapshotted at request; exact price is set by the coach and frozen on acceptance. Catalog changes do not change agreed prices. A stopped renewal ends at the next date; ending a service explicitly ends it immediately. Monthly dates retain their original day anchor. An auto-renewing agreement has a computed next renewal date; it creates no charge, invoice or booking. A non-renewing periodic agreement expires after its first period. Sessions and packages do not auto-renew.

Both participants can view the agreement list and history while the collaboration remains active. Access is scoped to the connection; state transitions are serialized on the connection row. Exports include the agreements. The existing scheduling.SessionPackage remains the source of truth for prepaid session counters; requesting a package does not create a prepaid balance.

## Follow-up before launch
- Structured initial marketplace selection (PR #119 currently sends interest in a message).
- Scheduled renewal and remaining-session reminders; persisted renewal events if needed for billing/reporting.
- Service-specific pause/resume, explicit package repeat flow and verified linking to existing session packages without treating an agreement as payment.
- History after ending a collaboration, cache/revocation audit, mobile UX and end-to-end tests.
- Payment and booking integration are separate projects; no payment is made in this MVP.
