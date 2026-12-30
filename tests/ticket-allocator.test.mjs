import test from 'node:test';
import assert from 'node:assert/strict';
import {allocateTicket} from '../lib/ticketAllocator.mjs';
import {promoteRecord, STATES} from '../lib/outlookIntakeCore.mjs';

const error=(status, message)=>Object.assign(new Error(message), {response:{status}});
const columns=['ticketId','threadId','lastMessageId','from','problem','createdAt','updatedAt'];
const toRow=t=>columns.map(k=>t[k]??'');
const makeTicket=kind=>({threadId:kind+'-request',lastMessageId:kind+'-message',from:kind+'@example.test',problem:kind});
const initial={ticketId:'TM-0007',...makeTicket('old')};

function fixture({barrier=0, loseResponse='', failBeforeCommit=0, metadataOnly=[]}={}) {
  const rows=[structuredClone(initial)], reservations=new Set(metadataOnly), attempts=[];
  let reads=0, release;
  let initialReads=new Promise(resolve=>{release=resolve;});
  let lost=false;
  async function readTickets() {
    const snapshot=structuredClone(rows);
    if (++reads<=barrier) {
      if (reads===barrier) release();
      await initialReads;
    }
    return snapshot;
  }
  const sheets={spreadsheets:{
    developerMetadata:{get:async({metadataId})=>{
      if(!reservations.has(metadataId))throw error(404,'missing');
      return {data:{metadataId}};
    }},
    batchUpdate:async({spreadsheetId,requestBody},options)=>{
      assert.equal(spreadsheetId,'fixture-sheet');
      assert.equal(options.retry,false);
      const [reserve,append]=requestBody.requests;
      const metadata=reserve.createDeveloperMetadata.developerMetadata;
      const {sheetId,rows:newRows,fields}=append.appendCells;
      assert.equal(sheetId,123);assert.equal(metadata.location.sheetId,123);
      assert.equal(fields,'userEnteredValue');
      const row=Object.fromEntries(newRows[0].values.map((cell,i)=>[columns[i],cell.userEnteredValue.stringValue]));
      attempts.push({id:row.ticketId,thread:row.threadId});
      // Models Sheets atomic batch semantics: reject entire conflicting batch.
      if(reservations.has(metadata.metadataId)) throw error(400,'metadata ID already in use');
      if(failBeforeCommit-->0)throw error(503,'connection lost before commit');
      reservations.add(metadata.metadataId);rows.push(row);
      if(!lost&&row.threadId===loseResponse){lost=true;throw error(503,'response lost after commit');}
      return {data:{replies:[{},{}]}};
    }
  }};
  const create=data=>allocateTicket({data,spreadsheetId:'fixture-sheet',sheetId:123,sheets,readTickets,toRow});
  return {rows,attempts,create,readTickets,reservations,sheets};
}

test('simultaneous web, Gmail and Outlook writes use distinct durable numbers; queue refers to its own row', async()=>{
  const f=fixture({barrier:3});
  const outlook={key:'outlook-key',threadId:'outlook-request',subject:'CashDro',from:'outlook@example.test',state:STATES.ready,fields:{problem:'CashDro fault'}};
  let saved;
  const [web,gmail,queued]=await Promise.all([
    f.create(makeTicket('web')),f.create(makeTicket('gmail')),
    promoteRecord(outlook,{update:async row=>{saved=row;}},{find:async id=>f.rows.find(r=>r.threadId===id),create:f.create})
  ]);
  assert.equal(f.attempts.filter(a=>a.id==='TM-0008').length,3,'all three readers initially saw same max');
  assert.equal(f.rows.length,4);assert.deepEqual(f.rows[0],initial);
  assert.deepEqual(f.rows.slice(1).map(r=>r.ticketId).sort(),['TM-0008','TM-0009','TM-0010']);
  for(const t of [web,gmail]) assert.equal(f.rows.find(r=>r.threadId===t.threadId).ticketId,t.ticketId);
  assert.equal(queued.ticketId,f.rows.find(r=>r.threadId===outlook.threadId).ticketId);
  assert.equal(saved.ticketId,queued.ticketId);
});
test('lost response after commit returns original durable row; no second ticket on retry',async()=>{
  const f=fixture({loseResponse:'outlook-request',barrier:3});
  const entries=['web','gmail','outlook'].map(makeTicket);
  const returned=await Promise.all(entries.map(f.create));
  for(const t of returned)assert.equal(f.rows.find(r=>r.threadId===t.threadId).ticketId,t.ticketId);
  const again=await f.create(entries[2]);assert.equal(again.ticketId,returned[2].ticketId);
  assert.equal(f.rows.length,4);assert.equal(new Set(f.rows.map(r=>r.ticketId)).size,4);
});
test('lost response before commit retries same number, no phantom row',async()=>{
  const f=fixture({failBeforeCommit:1});
  const t=await f.create(makeTicket('web'));
  assert.equal(t.ticketId,'TM-0008');assert.equal(f.rows.length,2);
  assert.deepEqual(f.attempts.map(a=>a.id),['TM-0008','TM-0008']);
});
test('a deleted ticket reservation survives and its number is not re-used',async()=>{
  const f=fixture({metadataOnly:[1000000008]});
  const t=await f.create(makeTicket('gmail'));
  assert.equal(t.ticketId,'TM-0009');assert.equal(f.rows.length,2);assert.deepEqual(f.rows[0],initial);
});
test('definitive API error fails without changing existing records or allocating another number',async()=>{
  const f=fixture();f.sheets.spreadsheets.batchUpdate=async()=>{throw error(403,'permission denied');};
  await assert.rejects(f.create(makeTicket('gmail')),/permission denied/);
  assert.deepEqual(f.rows,[initial]);assert.equal(f.reservations.size,0);
});
test('ambiguous commit with reservation but row not visible fails closed rather than issuing another ID',async()=>{
  const f=fixture();
  f.sheets.spreadsheets.batchUpdate=async()=>{f.reservations.add(1000000008);throw error(503,'unknown');};
  await assert.rejects(f.create(makeTicket('outlook')),/uncertain result/);
  assert.deepEqual(f.rows,[initial]);assert.deepEqual([...f.reservations],[1000000008]);
});
