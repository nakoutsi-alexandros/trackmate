# TrackMate workspace redesign (preview only)
- Main navigation: Missions (machines group with Warehouse, Movements, History and New record), Tickets/Outlook, service reports, Customers and Settings.
- Home prioritizes new and incomplete tickets, pending Outlook and overdue actions; expandable analytics preserves prior charts.
- Global search covers inventory serial/model/customer, ticket, customer and service-report summaries. Direct ticket-to-report and machine links preserve the existing workflow.
- Assignment, priority and next action add compatible columns to Tickets. Repair status transitions only after the movement succeeds, conditional on still being new.
- Explicit unsigned, tab-scoped report drafts, expiry and clear; no customer signature cached. A reload before submitting requires fresh signatures.
- The dedicated Preview uses synthetic, browser-local state only, separate authentication, and blocks direct provider API endpoints. No email, AI call, Google writes, or real credential use. Signed preview snapshots are memory-only; unsigned drafts and workflow fixtures are tab-scoped. Do not enter real names, data or signatures.
- Before any future production release: coordinate password reset/migration and backup/restore with the organization, verify schema migration using a restricted copy, test production-like auth with separate identities, and get explicit approval. Production database/sheets and existing schedules are not changed by this preview.
