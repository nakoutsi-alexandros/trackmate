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

### Unsigned temporary drafts (redesign preview)

- On the new-report screen, explicitly select **Αποθήκευση πρόχειρου** to keep an incomplete report in `sessionStorage` in this browser tab (maximum age 12 hours). The user must be authenticated as an editor/admin; the draft is bound to the exact username and report storage mode. Another owner cannot load it.
- The draft survives a same-tab refresh; select **Επαναφορά πρόχειρου** after sign-in. If the authenticated app is open but report loading fails, a previously saved draft can still be edited and re-saved. It cannot be signed or submitted while the report backend is unavailable. This is not a full offline PWA and does not guarantee restoration after closing the tab or restarting the device. Do not use this feature on shared/untrusted computers; unsigned customer contact details are still personal data.
- Explicit **Διαγραφή πρόχειρου**, logout, mismatch of account/environment, expiry, or successful start of final submission removes the temporary draft. Changing account clears another account's draft (rather than retaining multiple customer drafts). No signatures, signer names, final-confirmation flag, signed snapshots, or authentication tokens are serialized. Restoring a draft always returns to editing, requiring fresh review and signatures.
- A final submission discards its temporary draft before posting so a refresh after an uncertain commit does not create a duplicate via restoration. On network failure, the original signed request remains locked in memory for retry using the same ID; don't close or refresh. Existing append-only/idempotent API behavior remains unchanged.
- From a ticket, `startNewFromTicket(ticket)` pre-fills customer, address, contact, phone, equipment, serial, issue, and link; the user reviews and edits the draft before signing. `openReport(reportId)` opens linked history. Neither function sends a report or changes the ticket.
