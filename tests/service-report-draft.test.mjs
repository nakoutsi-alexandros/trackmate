import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyReport} from '../lib/serviceReportsCore.mjs';
import {DRAFT_KEY,DRAFT_TTL_MS,saveUnsignedDraft,readUnsignedDraft,restoreUnsignedDraft,clearUnsignedDraft,fieldsFromTicket,hasUnsignedChanges} from '../lib/serviceReportDraft.mjs';
const makeStorage=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}};
const now=123456;
const sample={...emptyReport('TEST TECH'),customer:'TEST CUSTOMER',phone:'0001234',serial:'0000001',date:'31/12/2026',start:'9:30',parts:[{quantity:'2,',price:'12,5',code:'0001',description:''}],signerCustomer:'TEST SIGNER',signerTechnician:'TEST SIGNING TECH',signatures:{customer:[[1,2]]},confirmed:true,id:'signed-id',number:'signed-number'};
test('partial unsigned draft survives restore, preserves zeros/manual dates and strips all signing material',()=>{
 const s=makeStorage();saveUnsignedDraft(s,'test-user','test',sample,now);
 const raw=JSON.parse(s.getItem(DRAFT_KEY));
 for(const field of ['signatures','confirmed','id','number','signerCustomer','signerTechnician'])assert.equal(raw.details[field],undefined);
 const r=restoreUnsignedDraft(readUnsignedDraft(s,'test-user',now+10),'CURRENT TEST TECH');
 assert.equal(r.customer,sample.customer);assert.equal(r.serial,sample.serial);assert.equal(r.phone,'0001234');assert.equal(r.date,'31/12/2026');assert.equal(r.start,'9:30');assert.equal(r.parts[0].quantity,'2,');assert.equal(r.parts[0].code,'0001');assert.equal(r.signerCustomer,'');assert.equal(r.signerTechnician,'CURRENT TEST TECH');
});
test('owner mismatch, expiry, explicit clear and malformed draft wipe storage',()=>{
 const s=makeStorage();saveUnsignedDraft(s,'user-a','stored',sample,now);
 assert.equal(readUnsignedDraft(s,'user-b',now),null);assert.equal(s.getItem(DRAFT_KEY),null);
 saveUnsignedDraft(s,'user-a','stored',sample,now);assert.equal(readUnsignedDraft(s,'user-a',now+DRAFT_TTL_MS),null);assert.equal(s.getItem(DRAFT_KEY),null);
 s.setItem(DRAFT_KEY,'{invalid');assert.equal(readUnsignedDraft(s,'user-a',now),null);assert.equal(s.getItem(DRAFT_KEY),null);
 saveUnsignedDraft(s,'user-a','stored',sample,now);clearUnsignedDraft(s);assert.equal(s.getItem(DRAFT_KEY),null);
});
test('storage errors, oversize draft and unspecified mode are surfaced rather than silently dropping data',()=>{
 const s=makeStorage();assert.throws(()=>saveUnsignedDraft(s,'test-user','unavailable',sample,now));
 assert.throws(()=>saveUnsignedDraft(s,'test-user','demo',{...sample,work:'x'.repeat(4001)},now));
 assert.throws(()=>saveUnsignedDraft({...s,setItem(){throw Error('quota')}},'test-user','test',sample,now));
 assert.equal(s.getItem(DRAFT_KEY),null);
});
test('ticket prefill uses actual linked ticket identifier while preserving string fields',()=>{
 const t={ticketId:'T-TEST',store:'TEST STORE',address:'TEST ADDR',contactName:'TEST CONTACT',contactPhone:'000123',serialNumber:'00001',model:'CashDro 5',subject:'TEST problem'};
 const f={...emptyReport('TEST'),...fieldsFromTicket(t)};
 assert.equal(f.ticketId,'T-TEST');assert.equal(f.serial,'00001');assert.equal(f.problem,'TEST problem');assert.equal(f.customer,'TEST STORE');assert.equal(f.phone,'000123');assert.equal(f.signerCustomer,'TEST CONTACT');assert.equal(hasUnsignedChanges(f,'TEST'),true);assert.equal(hasUnsignedChanges(emptyReport('TEST'),'TEST'),false);
});
