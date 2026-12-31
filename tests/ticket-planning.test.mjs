import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TICKET_PRIORITIES, ticketPlanFromRow, ticketPlanToCells, parseTicketPlanPatch,
  getMissingTicketPlanHeaders, compareAndSetTicketStatus,
} from '../lib/ticketPlanning.mjs';

const legacy = Array.from({length:24}, (_,i) => `old-${i}`);
test('legacy A:X ticket gets safe planning defaults without shifting original data', () => {
  assert.deepEqual(ticketPlanFromRow(legacy), {assignee:'',priority:'Κανονική',nextAction:''});
  assert.deepEqual(ticketPlanToCells({}), ['', 'Κανονική', '']);
});
test('planning values round trip in appended columns Y:AA', () => {
  const plan = {assignee:'Τεχνικός 1',priority:'Επείγουσα',nextAction:'Έλεγχος μηχανήματος'};
  const row = [...legacy,...ticketPlanToCells(plan)];
  assert.deepEqual(ticketPlanFromRow(row), plan);
  assert.deepEqual(row.slice(0,24),legacy);
});
test('ticket planning patches permit clearing text without changing omitted values', () => {
  assert.deepEqual(parseTicketPlanPatch({assignee:'  ', nextAction:'  Δοκιμή   ', ignored:1}), {assignee:'',nextAction:'Δοκιμή'});
  assert.deepEqual(parseTicketPlanPatch({}), {});
  for (const priority of TICKET_PRIORITIES) assert.deepEqual(parseTicketPlanPatch({priority}), {priority});
});
test('planning rejects bad priority, types, and excessive length', () => {
  for (const patch of [{priority:'critical'}, {priority:''}, {assignee:3}, {assignee:'x'.repeat(121)}, {nextAction:null}, {nextAction:'x'.repeat(501)}]) {
    assert.throws(() => parseTicketPlanPatch(patch));
  }
});
test('schema migration fills only new blank headers; preserves previously initialized columns', () => {
  assert.deepEqual(getMissingTicketPlanHeaders(legacy), [
    {index:24,value:'Assignee'}, {index:25,value:'Priority'}, {index:26,value:'NextAction'},
  ]);
  assert.deepEqual(getMissingTicketPlanHeaders([...legacy,'Assignee','Priority'],[['existing','Υψηλή','']]), [{index:26,value:'NextAction'}]);
  assert.deepEqual(getMissingTicketPlanHeaders([...legacy,'Assignee','Priority','NextAction']), []);
});
test('migration refuses to overwrite custom header or populated unnamed column', () => {
  assert.throws(() => getMissingTicketPlanHeaders([...legacy,'Custom']), /conflict/);
  assert.throws(() => getMissingTicketPlanHeaders(legacy, [['Existing custom value']]), /populated/);
  assert.throws(() => getMissingTicketPlanHeaders([...legacy,'Assignee'], [['','', '=\"\"']]), /populated/);
});
test('repair status transitions only when server still finds expected status', async () => {
  const row = {status:'Νέο'};
  const calls = [];
  const sheets = {spreadsheets:{batchUpdate: async arg => {
    calls.push(arg); const op = arg.resource.requests[0].findReplace;
    const occurrence = row.status === op.find ? 1 : 0;
    if (occurrence) row.status = op.replacement;
    return {data:{replies:[{findReplace:{occurrencesChanged:occurrence}}]}};
  }}};
  const params = { sheets, spreadsheetId:'test', sheetId:7,rowNumber:3,expectedStatus:'Νέο',status:'Σε εξέλιξη' };
  await compareAndSetTicketStatus(params);
  assert.equal(row.status,'Σε εξέλιξη');
  assert.deepEqual(calls[0].resource.requests[0].findReplace.range,{sheetId:7,startRowIndex:2,endRowIndex:3,startColumnIndex:1,endColumnIndex:2});
  row.status='Κλειστό';
  await assert.rejects(() => compareAndSetTicketStatus(params), {status:409});
  assert.equal(row.status,'Κλειστό');
});
