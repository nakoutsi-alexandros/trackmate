# Ticket planning (preview first)

Internal staff fields are `assignee` (name, up to 120 characters), `priority`
(`Χαμηλή`, `Κανονική`, `Υψηλή`, `Επείγουσα`), and `nextAction` (up to 500
characters). Existing records with no planning values display unassigned,
normal priority, and no next action. These fields are staff-only: the inbound
Outlook and public customer form parsers do not populate them.

## Storage compatibility

The existing Tickets fields in A:X (including LogLinks) keep their positions.
The fields are stored in Y (`Assignee`), Z (`Priority`) and AA (`NextAction`).
The migration expands a narrower grid and fills missing headers. If the new
columns contain conflicting headers or data without a header, it fails rather
than overwriting custom data. Incoming email updates write only A:X; staff
PATCH operations update only explicitly changed cells and audit metadata.
Existing ticket IDs and the ticket allocator are untouched.

Before explicitly approving a production release: verify the existing Tickets
headers and whether Y:AA already contain custom data, confirm the service
identity can append a column, and take a verified restricted backup. During the
preview, use only synthetic ticket/movement data and do not point at the live
workbook. No change to production is required for preview.

## Repair status

A movement initiated from a newly created ticket should retain its ID and serial
while the editor is open. Only after a matching repair movement has been saved
successfully should the frontend PATCH `{ticketId, status: 'Σε εξέλιξη',
expectedStatus: 'Νέο'}`. The status cell is conditionally changed by the Sheets
`findReplace` operation (one exact cell/value); if already changed, the API returns
409 and must not reopen a closed ticket. On movement failure or cancellation, do
not call this PATCH. If movement succeeded but status cannot be confirmed, warn
that the movement was already saved and offer the normal ticket review, rather
than attempting the movement again. As with other existing row-based edits,
concurrent physical row deletion in Sheets remains a storage limitation.

## Local verification

`node --test tests/ticket-planning.test.mjs`: tests legacy/new row mapping,
validation, schema migration conflict checks, and compare-and-set status
with a synthetic Sheets request adapter. No real Sheets or Outlook calls.
