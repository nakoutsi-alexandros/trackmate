# Digital technical service reports

A dedicated mobile/desktop tab. Customer, product, service visit, fault,
work, optional parts/prices, comments/dispatch, and two drawn signatures.
Use inventory/store/ticket to prefill known fields; all details are reviewed
before signing. Reports are append-only through the app; editing a reviewed
draft clears the signatures. A PDF is produced via the browser's print/save
dialog, from the saved snapshot. The user must verify company header and
operational acceptance of handwritten-on-screen signatures before rollout.

Preview always uses synthetic prefill data and a PDF with TEST watermark.
Set `NEXT_PUBLIC_SERVICE_REPORTS_ENABLED=true` on the preview branch.
`SERVICE_REPORTS_PREVIEW_SHEET_ID` must point to a dedicated test workbook
shared with the app service account; if missing, preview uses temporary UI
state only (no server writes). Production stays off unless explicitly enabled
with both `NEXT_PUBLIC_SERVICE_REPORTS_ENABLED=true` and
`SERVICE_REPORTS_ENABLED=true`, and a separate private
`SERVICE_REPORTS_SHEET_ID`. Never reuse a ticket or Outlook workbook.
Only admin/editor sessions can access the records. The API does not expose
update or delete; workbook access must be limited to approved staff and the
app identity. Signatures are hand-drawn records, not certified signatures.
No auto-email, ticket status changes, or inventory deductions. Offline
persistence is not implemented. Signed PDF may span multiple pages for long
reports. A unique request ID and atomic Sheets reservation protect retries.

Before production: confirm access and retention policy, independent workbook
permissions, business header, mobile signature handling and PDF layout;
verify reloading returns the same saved report and existing tickets stay intact.
