import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyReport,normalizeDetails,normalizeSubmission,createSnapshot,reportSummary,reportMode} from '../lib/serviceReportsCore.mjs';
import {reportHtml} from '../lib/serviceReportsPrint.mjs';
const id='f46e7c37-51e5-4e31-bd15-c4a607d109aa';
const details={...emptyReport('TEST'),customer:'TEST STORE',product:'CashDro 5',serial:'000123',problem:'Test fault',work:'Test fix',date:'2026-12-31',start:'10:00',end:'11:00',signerCustomer:'TEST CUSTOMER',parts:[{code:'0001',description:'TEST PART',quantity:'2',price:'12,50',discount:'10'}]};
const signature=[[[10,20],[100,130],[200,50]]];
const input={id,details,signatures:{customer:signature,technician:signature},confirmed:true};
test('report details, Greek date, prices, leading zeros and snapshot are preserved',()=>{
 const r=createSnapshot(input,{username:'test',fullName:'Test User'},'2026-12-31T08:00:00Z');
 assert.equal(r.details.serial,'000123'); assert.equal(r.details.parts[0].value,25);assert.equal(r.details.parts[0].total,22.5);
 assert.equal(r.number,'DT-20261231-F46E7C3751E54E31');assert.equal(r.createdBy,'test');
 assert.equal(reportSummary(r).customer,'TEST STORE');assert.equal(reportSummary(r).signatures,undefined);
 assert.ok(reportHtml(r,true).includes('ΔΟΚΙΜΑΣΤΙΚΟ'));assert.ok(reportHtml(r,false).includes('000123'));
});
test('requires core fields, valid date/time, actual work, valid part quantity and bounded values',()=>{
 for(const patch of [{customer:''},{product:''},{work:''},{problem:''},{date:'2026-02-31'},{end:'09:00'},{start:'28:00'},{parts:[{description:'x',quantity:'0'}]},{parts:[{description:'x',quantity:'1',price:'-2'}]},{parts:[{description:'x',quantity:'1',price:'2',discount:'101'}]}]){
  assert.throws(()=>normalizeDetails({...details,...patch}));
 }
});
test('both drawn signatures, names and explicit confirmation are required',()=>{
 for(const patch of [{confirmed:false},{signatures:{technician:signature,customer:[]}},{signatures:{technician:signature,customer:[[[0,0],[1,1]]]}},{signatures:{technician:signature,customer:[[[0,0],[900,100]]]}},{details:{...details,signerCustomer:''}},{id:'invalid'}])assert.throws(()=>normalizeSubmission({...input,...patch}));
});
test('print escapes all text and uses only signed snapshot',()=>{
 const r=createSnapshot({...input,details:{...details,work:'<script>alert(1)</script>'}},{username:'test'});
 const html=reportHtml(r,true);
 assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('<polyline'));
});
test('production disabled by default, preview isolated from main and production workbooks',()=>{
 assert.equal(reportMode({VERCEL_ENV:'production'}).mode,'disabled');
 assert.equal(reportMode({VERCEL_ENV:'preview'}).mode,'demo');
 assert.equal(reportMode({VERCEL_ENV:'production',SERVICE_REPORTS_ENABLED:'true'}).mode,'unavailable');
 assert.equal(reportMode({VERCEL_ENV:'preview',SERVICE_REPORTS_PREVIEW_SHEET_ID:'x',GOOGLE_SHEET_ID:'x'}).mode,'unavailable');
 assert.equal(reportMode({VERCEL_ENV:'preview',SERVICE_REPORTS_PREVIEW_SHEET_ID:'test',SERVICE_REPORTS_SHEET_ID:'prod'}).mode,'test');
 assert.equal(reportMode({VERCEL_ENV:'production',SERVICE_REPORTS_ENABLED:'true',SERVICE_REPORTS_SHEET_ID:'prod',SERVICE_REPORTS_PREVIEW_SHEET_ID:'test'}).mode,'stored');
});
