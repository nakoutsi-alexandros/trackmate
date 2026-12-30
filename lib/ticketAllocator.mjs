// Allocate the human-readable TM number and write its row in one atomic Sheets
// batch. The durable metadata ID is the reservation; never delete it when a ticket
// is deleted. This avoids read-max/append/repair races across Vercel functions.
const RESERVATION_BASE = 1000000000;
const MAX_TICKET_NUMBER = 2147483647 - RESERVATION_BASE;
const RESERVATION_KEY = 'T';
const MAX_ATTEMPTS = 10;
const maxNumber = rows => rows.reduce((max, row) => {
  const match = /^TM-(\d+)$/.exec(String(row.ticketId));
  const n = match ? Number(match[1]) : 0;
  if (!Number.isSafeInteger(n) || n > MAX_TICKET_NUMBER) throw new Error('Ticket number exceeds allocator range');
  return Math.max(max, n);
}, 0);
const sameRequest = (a, b) => !!b.threadId && a.threadId === b.threadId &&
  String(a.lastMessageId || '') === String(b.lastMessageId || '') &&
  String(a.from || '').toLowerCase() === String(b.from || '').toLowerCase();

export async function allocateTicket({ data, spreadsheetId, sheetId, sheets, readTickets, toRow }) {
  if (!data.threadId) throw new Error('Ticket creation requires a request identity');
  if (!Number.isInteger(sheetId) || sheetId < 0) throw new Error('Invalid Tickets sheet ID');
  const getRows = readTickets;
  const matchingRequest = rows => {
    const matches = rows.filter(row => sameRequest(row, data));
    if (matches.length > 1 || (matches[0] && rows.filter(row => row.ticketId === matches[0].ticketId).length > 1)) {
      throw new Error('Ambiguous existing request; manual review required');
    }
    return matches[0];
  };
  let rows = await getRows();
  const prior = matchingRequest(rows);
  if (prior) return prior;
  let n = maxNumber(rows) + 1;
  const now = new Date().toISOString();
  let uncertain = false;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (n > MAX_TICKET_NUMBER) throw new Error('Ticket number allocator exhausted');
    const ticket = { ...data, ticketId: `TM-${String(n).padStart(4, '0')}`, createdAt: now, updatedAt: now };
    const metadataId = RESERVATION_BASE + n;
    const metadata = { metadataId, metadataKey: RESERVATION_KEY, location: {sheetId}, visibility: 'DOCUMENT' };
    const values = toRow(ticket).map(value => ({userEnteredValue: {stringValue: value == null ? '' : String(value)}}));
    try {
      // The supplied developer metadata ID must be unique within the spreadsheet.
      // Sheets batchUpdate is atomic: a competing reservation prevents the append.
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {requests: [
          {createDeveloperMetadata: {developerMetadata: metadata}},
          {appendCells: {sheetId, rows: [{values}], fields: 'userEnteredValue'}},
        ]},
      }, {retry: false});
      return ticket;
    } catch (error) {
      // A transport error can be a committed batch whose response was lost.
      // Reconcile against durable rows before considering another number.
      rows = await getRows();
      const committed = matchingRequest(rows);
      if (committed) return committed;
      const status = Number(error?.response?.status || error?.code);
      const definitiveRejection = status === 400 || status === 409;
      let occupied = false;
      try {
        await sheets.spreadsheets.developerMetadata.get({spreadsheetId, metadataId});
        occupied = true;
      } catch (lookupError) {
        const status = Number(lookupError?.response?.status || lookupError?.code);
        if (status !== 404) throw lookupError;
      }
      const otherRow = rows.some(row => row.ticketId === ticket.ticketId);
      if (otherRow || (occupied && definitiveRejection && !uncertain)) {
        // Another request owns the number, or the atomic batch was definitively
        // rejected and its reservation was already present (including a deleted
        // ticket). Only in these cases is choosing a new number safe.
        n = Math.max(n + 1, maxNumber(rows) + 1);
        uncertain = false;
        continue;
      }
      if (occupied) {
        // No visible corresponding row after an ambiguous response: avoid
        // returning or issuing a second number until storage can be reconciled.
        throw new Error('Ticket reservation has an uncertain result; reconcile before retry');
      }
      // Unknown outcome: retry only the same atomic reservation, not a different
      // number. For non-transient errors (permissions, quotas, bad data), surface
      // the original failure rather than retrying endlessly.
      if (status && status !== 408 && status !== 429 && status < 500) throw error;
      if (status === 429 || attempt >= 2) throw error;
      uncertain = true;
      await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
  throw new Error('Ticket number reservation busy; retry later');
}
