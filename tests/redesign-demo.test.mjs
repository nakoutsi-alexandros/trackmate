import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeDemoState,dispatchDemo,serializeDemoState,restoreDemoState} from '../lib/redesignDemoCore.mjs';

const now=new Date('2026-12-31T10:00:00Z');
const user={username:'test-tech',fullName:'TEST Tech',role:'admin'};
const call=(state,path,method='GET',body={})=>dispatchDemo(state,path,method,body,user,now);

test('synthetic sample has realistic cross-links without any real mailboxes',()=>{
  const state=makeDemoState(now);
  assert.ok(state.tickets.every(t=>t.ticketId.startsWith('TEST-')&&t.from.endsWith('@example.invalid')));
  const {inventory,movements}=call(state,'/api/inventory?all=1').body;
  assert.equal(inventory.length,6);assert.ok(movements.length>inventory.length);
  const reports=call(state,'/api/service-reports').body;
  assert.equal(reports.mode,'stored');assert.equal(reports.reports.length,1);
  assert.equal(reports.reports[0].serial,'TEST-001');
});
test('assignment persists; stale expected status refuses to change state',()=>{
  const s=makeDemoState(now),t=s.tickets[0];
  assert.equal(call(s,'/api/tickets','PATCH',{ticketId:t.ticketId,assignee:'TEST Tech',priority:'Επείγουσα',nextAction:'TEST Call'}).status,200);
  assert.equal(call(s,'/api/tickets','PATCH',{ticketId:t.ticketId,status:'Κλειστό',expectedStatus:'Κλειστό'}).status,409);
  const restored=restoreDemoState(serializeDemoState(s),now);
  assert.equal(restored.tickets[0].assignee,'TEST Tech');assert.equal(restored.tickets[0].status,'Νέο');
});
test('fixture movement saves before linked ticket status is changed by caller',()=>{
  const s=makeDemoState(now),t=s.tickets[0];
  assert.equal(call(s,'/api/log','POST',{serialNumber:t.serialNumber,action:'Εισαγωγή για επισκευή',store:t.store,model:t.model}).status,200);
  assert.equal(t.status,'Νέο');
  assert.equal(call(s,'/api/tickets','PATCH',{ticketId:t.ticketId,status:'Σε εξέλιξη',expectedStatus:'Νέο'}).status,200);
  assert.equal(t.status,'Σε εξέλιξη');
});
test('outlook simulation can create one synthetic ticket and refuses real connection',()=>{
  const s=makeDemoState(now);const count=s.tickets.length;
  const r=s.outlook[0];assert.equal(call(s,'/api/outlook-live','POST',{action:'decide',key:r.key,decision:'ticket'}).status,200);
  assert.equal(s.tickets.length,count+1);assert.equal(r.state,'created');
  assert.equal(call(s,'/api/outlook-live','POST',{action:'decide',key:r.key,decision:'ticket'}).status,409);
  assert.equal(call(s,'/api/outlook-live/start','POST').status,409);
  assert.equal(call(s,'/api/tickets/inbound','POST').status,403);
});
test('demo reports immutable and signed snapshots remain memory-only',()=>{
  const s=makeDemoState(now),r=s.reports[0];
  const draft={...r,id:'c0ffeed0-1223-4123-aabb-000000000002'};
  assert.equal(call(s,'/api/service-reports','POST',draft).status,200);
  assert.equal(call(s,'/api/service-reports','POST',draft).status,200);assert.equal(s.reports.length,2);
  assert.equal(call(s,'/api/service-reports','POST',{...draft,details:{...draft.details,work:'other'}}).status,409);
  const encoded=serializeDemoState(s);assert.ok(!encoded.includes('signatures'));assert.ok(!encoded.includes(draft.id));
  assert.equal(restoreDemoState(encoded,now).reports.length,1);
});
test('unknown and real outbound routes fail closed, viewer cannot mutate',()=>{
  const s=makeDemoState(now);
  assert.equal(call(s,'/api/unknown','GET').status,403);assert.equal(call(s,'/api/tickets/request','POST').status,403);
  assert.equal(call(s,'/api/tickets/form-link').status,403);
  assert.equal(dispatchDemo(s,'/api/tickets','PATCH',{ticketId:s.tickets[0].ticketId},{...user,role:'viewer'},now).status,403);
});
