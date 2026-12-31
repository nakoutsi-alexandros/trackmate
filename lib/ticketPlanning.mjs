// Staff-only ticket planning fields: appended after the existing A:X schema.
export const TICKET_PRIORITIES = Object.freeze(['Χαμηλή', 'Κανονική', 'Υψηλή', 'Επείγουσα']);
export const DEFAULT_TICKET_PRIORITY = 'Κανονική';
export const TICKET_PLAN_FIELDS = Object.freeze(['assignee', 'priority', 'nextAction']);
export const TICKET_PLAN_HEADERS = Object.freeze(['Assignee', 'Priority', 'NextAction']);
export const TICKET_PLAN_START_INDEX = 24;

export function ticketPlanFromRow(row = []) {
  const [assignee, priority, nextAction] = row.slice(TICKET_PLAN_START_INDEX, TICKET_PLAN_START_INDEX + 3);
  return {
    assignee: String(assignee ?? ''),
    priority: TICKET_PRIORITIES.includes(priority) ? priority : DEFAULT_TICKET_PRIORITY,
    nextAction: String(nextAction ?? ''),
  };
}

export function ticketPlanToCells(ticket = {}) {
  return [
    String(ticket.assignee ?? ''),
    TICKET_PRIORITIES.includes(ticket.priority) ? ticket.priority : DEFAULT_TICKET_PRIORITY,
    String(ticket.nextAction ?? ''),
  ];
}

// Blank assignment and next action are valid; priority is always a known enum.
// Return a patch containing only fields explicitly supplied by staff.
export function parseTicketPlanPatch(fields = {}) {
  const changes = {};
  if (Object.hasOwn(fields, 'assignee')) {
    if (typeof fields.assignee !== 'string' || fields.assignee.trim().length > 120) throw new Error('Ο τεχνικός πρέπει να έχει μέχρι 120 χαρακτήρες.');
    changes.assignee = fields.assignee.trim();
  }
  if (Object.hasOwn(fields, 'priority')) {
    if (!TICKET_PRIORITIES.includes(fields.priority)) throw new Error('Μη έγκυρη προτεραιότητα ticket.');
    changes.priority = fields.priority;
  }
  if (Object.hasOwn(fields, 'nextAction')) {
    if (typeof fields.nextAction !== 'string' || fields.nextAction.trim().length > 500) throw new Error('Η επόμενη ενέργεια πρέπει να έχει μέχρι 500 χαρακτήρες.');
    changes.nextAction = fields.nextAction.trim();
  }
  return changes;
}

// Verify that an existing sheet has no conflicting planning headers or hidden
// custom data in the new columns before writing headers. Existing rows in A:X
// are never overwritten by the schema migration.
export function getMissingTicketPlanHeaders(headers = [], planningRows = []) {
  const missing = [];
  for (let i = 0; i < TICKET_PLAN_HEADERS.length; i++) {
    const expected = TICKET_PLAN_HEADERS[i];
    const actual = String(headers[TICKET_PLAN_START_INDEX + i] ?? '').trim();
    if (actual && actual !== expected) throw new Error(`Ticket planning header conflict: ${expected}`);
    if (!actual) {
      if (planningRows.some(row => String(row[i] ?? '').length > 0)) throw new Error(`Cannot migrate populated ticket column: ${expected}`);
      missing.push({ index: TICKET_PLAN_START_INDEX + i, value: expected });
    }
  }
  return missing;
}

export const TICKET_STATUS_CONFLICT_MESSAGE = 'Η κατάσταση του ticket έχει ήδη αλλάξει. Δεν τροποποιήθηκε αυτόματα.';
export function ticketStatusConflict() {
  return Object.assign(new Error(TICKET_STATUS_CONFLICT_MESSAGE), { status: 409 });
}

// Google's findReplace runs server-side against the single status cell. This
// avoids a read-then-write race that could turn a concurrently closed ticket
// back into "Σε εξέλιξη". A concurrent row deletion remains a limitation of
// the existing spreadsheet row addressing model, addressed separately.
export async function compareAndSetTicketStatus({ sheets, spreadsheetId, sheetId, rowNumber, expectedStatus, status }) {
  if (!Number.isInteger(sheetId) || !Number.isInteger(rowNumber) || rowNumber < 2) throw new Error('Invalid ticket status cell');
  const result = await sheets.spreadsheets.batchUpdate({ spreadsheetId, resource: { requests: [{
    findReplace: {
      find: expectedStatus, replacement: status, matchCase: true, matchEntireCell: true, searchByRegex: false,
      range: { sheetId, startRowIndex: rowNumber - 1, endRowIndex: rowNumber, startColumnIndex: 1, endColumnIndex: 2 },
    },
  }] } });
  if (result.data.replies?.[0]?.findReplace?.occurrencesChanged !== 1) throw ticketStatusConflict();
}
