import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pilotConfig, seal, unseal, makeAuthorization, validateAuthorization, buildPilotTicket, isPilotMessage, importPilotMessages, messageKey, ticketRow, rowTicket, TICKET_HEADERS, TEST_SUBJECT, PilotError, classifyPilotEmail, reviewStatus, REVIEW_STATUS, NON_TICKET_STATUS } from '../lib/outlookPilotCore.mjs';
import { requireScheduledPilot } from "../lib/outlookPilotCore.mjs";
import { runSync, graphClient, exchangeToken, PilotSheet } from '../lib/outlookPilot.js';

const env={OUTLOOK_PILOT_ENABLED:'true',VERCEL_ENV:'preview',NODE_ENV:'production',OUTLOOK_PILOT_TENANT_ID:'11111111-1111-1111-1111-111111111111',OUTLOOK_PILOT_CLIENT_ID:'22222222-2222-2222-2222-222222222222',OUTLOOK_PILOT_CLIENT_SECRET:'fixture-not-a-secret',OUTLOOK_PILOT_SHEET_ID:'synthetic-sheet',GOOGLE_SHEET_ID:'synthetic-sheet',OUTLOOK_PILOT_MAILBOX:'support@example.test',OUTLOOK_PILOT_TEST_SENDER:'tester@example.test',OUTLOOK_PILOT_ADMIN_USERNAME:'pilot',OUTLOOK_PILOT_TOKEN_KEY:Buffer.alloc(32,7).toString('base64'),COOKIE_SECRET:'fixture-not-a-real-cookie-secret-0000',GOOGLE_SERVICE_ACCOUNT_KEY:'fixture-placeholder',OUTLOOK_PILOT_ORIGIN:'https://fixture-preview.vercel.app'};
const config=pilotConfig(env), since='2026-01-01T00:00:00.000Z';
const msg=(id='immutable-1',overrides={})=>({id,subject:TEST_SUBJECT,from:{emailAddress:{address:config.sender}},receivedDateTime:'2026-01-01T00:01:00Z',...overrides});
const sample='Κατάστημα: TEST STORE\nΔιεύθυνση: TEST 1\nΤαχυδρομικός κώδικας: 00000\nΥπεύθυνος: TEST USER\nΤηλέφωνο: 0000000000\nΣειριακός αριθμός: TEST-001\nΠρόβλημα: Το CashDro δεν δέχεται χαρτονομίσματα.\n\nTEST SIGNATURE\nPhone: 1111111111';
const detail=(m,body=sample)=>({...m,uniqueBody:{contentType:'text',content:body}});

test('pilot cannot run in production, without strong keys, or with another sheet',()=>{
  assert.throws(()=>pilotConfig({...env,VERCEL_ENV:'production'}),/disabled/);
  assert.throws(()=>pilotConfig({...env,VERCEL_ENV:undefined}),/disabled/);
  assert.throws(()=>pilotConfig({...env,GOOGLE_SHEET_ID:'live'}),/configuration/);
  assert.throws(()=>pilotConfig({...env,COOKIE_SECRET:'weak'}),/configuration/);
  assert.throws(()=>pilotConfig({...env,OUTLOOK_PILOT_TOKEN_KEY:'weak'}),/configuration/);
});
test('encrypted credentials cannot be read or transplanted to another scope',()=>{
  const encrypted=seal(config,'connection',{refreshToken:'fake-refresh'});
  assert.ok(!encrypted.includes('fake-refresh'));
  assert.deepEqual(unseal(config,'connection',encrypted),{refreshToken:'fake-refresh'});
  assert.throws(()=>unseal({...config,aad:'another mailbox'},'connection',encrypted),/invalid_state/);
  assert.throws(()=>unseal(config,'oauth-state',encrypted),/invalid_state/);
});
test('OAuth state is session-bound, expiring, and uses PKCE',()=>{
  const a=makeAuthorization(config,'pilot',1000), u=new URL(a.url);
  const state=u.searchParams.get('state'), verifier=validateAuthorization(config,a.cookie,state,'pilot',2000);
  assert.equal(u.searchParams.get('code_challenge'),createHash('sha256').update(verifier).digest('base64url'));
  assert.equal(u.searchParams.get('redirect_uri'),config.redirect);
  assert.ok(!a.url.includes(config.secret));
  assert.throws(()=>validateAuthorization(config,a.cookie,'wrong','pilot',2000));
  assert.throws(()=>validateAuthorization(config,a.cookie,state,'another',2000));
  assert.throws(()=>validateAuthorization(config,a.cookie,state,'pilot',601001));
});
test('extract all fields from representative synthetic email, not signature',()=>{
  const t=buildPilotTicket(config,msg(),sample);
  assert.equal(t.status,'Νέο'); assert.equal(t.store,'TEST STORE'); assert.equal(t.contactName,'TEST USER');
  assert.equal(t.contactPhone,'0000000000'); assert.equal(t.serialNumber,'TEST-001'); assert.equal(t.postalCode,'000 00');
  assert.equal(t.problem,'Το CashDro δεν δέχεται χαρτονομίσματα.'); assert.equal(t.missing,'');
  const row=ticketRow(t); assert.equal(row.length,TICKET_HEADERS.length); assert.equal(rowTicket(row).problem,t.problem);
});
test('partial labelled or tabular requests become incomplete, not silently dropped',()=>{
  const t=buildPilotTicket(config,msg(),'| Κατάστημα | TEST STORE |\nΥπεύθυνος\tTEST USER\nΠρόβλημα είναι δεν λειτουργεί\n');
  assert.equal(t.store,'TEST STORE'); assert.equal(t.contactName,'TEST USER'); assert.equal(t.problem,'δεν λειτουργεί'); assert.equal(t.status,'Ελλιπές'); assert.match(t.missing,/contactPhone/);
});
test('flexible explicit test markers, sender, and post-connection only',()=>{
  for(const s of ['CashDro Ticket','CashDro Ticket - TESTING','Re: CashDro Ticket - TEST','Fw: [TEST] βλάβη','Test απλό email','Unrelated']) assert.equal(isPilotMessage(config,msg('x',{subject:s}),since),false);
  assert.equal(isPilotMessage(config,msg('x',{from:{emailAddress:{address:'another@example.test'}}}),since),false);
  assert.equal(isPilotMessage(config,msg('x',{receivedDateTime:'2025-12-31T23:59:59Z'}),since),false);
  assert.equal(isPilotMessage(config,msg(),since),true);
  for(const s of ['CASHDRO TICKET - test',' cashdro   ticket – TEST ','[Test] Δεν δέχεται χαρτονομίσματα','Βλάβη μηχανήματος - TEST']) assert.equal(isPilotMessage(config,msg('variant',{subject:s}),since),true);
});
test('two runs create one row per message and only request matching bodies',async()=>{
  const rows=[], read=[];
  const data=[msg(),msg(),msg('other',{subject:'Other email'}),msg('other-sender',{from:{emailAddress:{address:'unknown@example.test'}}}),msg('partial')];
  const input={config,since,list:async function*(){yield* data;},readBody:async m=>{read.push(m.id);return detail(m,m.id==='partial'?'Πρόβλημα: Χάλασε.':sample);},knownKeys:async()=>rows.map(t=>t.messageKey),append:async t=>rows.push(t)};
  assert.deepEqual(await importPilotMessages(input),{created:2,duplicates:1,ignored:2,incomplete:1,review:0,nonTicket:0,ignoredReasons:{unmarked:1,reply:0,scope:1}});
  assert.deepEqual(await importPilotMessages(input),{created:0,duplicates:3,ignored:2,incomplete:0,review:0,nonTicket:0,ignoredReasons:{unmarked:1,reply:0,scope:1}});
  assert.deepEqual(read,['immutable-1','partial']); assert.equal(rows.length,2);
});
test('HTML or changed sender on second read cannot create ticket',async()=>{
  const input={config,since,list:async function*(){yield msg();},knownKeys:async()=>[],append:async()=>assert.fail('should not append')};
  assert.equal((await importPilotMessages({...input,readBody:async()=>detail(msg('immutable-1',{subject:'wrong'}))})).ignored,1);
  await assert.rejects(importPilotMessages({...input,readBody:async()=>({...msg(),uniqueBody:{contentType:'html',content:'<img>'}})}),/unexpected_body/);
});
test('rotated credentials are stored before any import; reauthorization is surfaced',async()=>{
  let current={refreshToken:'old',connectedAt:since},events=[];const rows=[];
  const storage={withLock:async f=>{events.push('lock');return f()},state:async()=>structuredClone(current),saveState:async s=>{current=structuredClone(s);events.push('save:'+s.refreshToken)},knownKeys:async()=>rows.map(t=>t.messageKey),append:async t=>{events.push('append');rows.push(t)}};
  await runSync(config,{storage,exchange:async()=>({accessToken:'access',refreshToken:'rotated'}),graph:()=>({list:async function*(){yield msg()},readBody:async m=>detail(m)})});
  assert.ok(events.indexOf('save:rotated')<events.indexOf('append')); assert.equal(current.lastResult.created,1);
  await assert.rejects(runSync(config,{storage,exchange:async()=>{throw new PilotError('reconnect',409)}}),/reconnect/); assert.equal(current.needsReconnect,true);
});
test('Graph query is restricted, immutable IDs and plain text requested, malicious pagination refused',async()=>{
  const calls=[];
  const fetcher=async (url,options)=>{calls.push({url:String(url),options}); return new Response(JSON.stringify({value:[msg()], '@odata.nextLink':'https://example.test/steal'}),{status:200})};
  const client=graphClient(config,'synthetic-token',fetcher); const seen=[];
  await assert.rejects(async()=>{for await(const m of client.list(since)) seen.push(m);},/graph_retry/);
  assert.equal(seen.length,1); assert.equal(calls.length,1);
  assert.match(new URL(calls[0].url).searchParams.get('$filter'),/from\/emailAddress\/address eq 'tester@example.test'/);
  assert.match(new URL(calls[0].url).searchParams.get('$filter'),/receivedDateTime ge/);
  assert.doesNotMatch(new URL(calls[0].url).searchParams.get('$filter'),/subject eq/);
  assert.equal(new URL(calls[0].url).searchParams.get('$select'),'id,subject,from,receivedDateTime');
  assert.match(calls[0].options.headers.Prefer,/ImmutableId/); assert.match(calls[0].options.headers.Prefer,/content-type="text"/);
});
test('OAuth token handling requires correct delegated scope and handles consent errors',async()=>{
 const ok=async()=>new Response(JSON.stringify({access_token:'access',refresh_token:'refresh',scope:'Mail.Read.Shared'}),{status:200});
 assert.deepEqual(await exchangeToken(config,{grant_type:'refresh_token',refresh_token:'old'},ok),{accessToken:'access',refreshToken:'refresh'});
 await assert.rejects(exchangeToken(config,{},async()=>new Response(JSON.stringify({access_token:'access',scope:'User.Read'}),{status:200})),/token_error/);
 await assert.rejects(exchangeToken(config,{},async()=>new Response(JSON.stringify({error:'invalid_grant'}),{status:400})),/reconnect/);
});

test('an uncertain append that persisted is recovered without a second ticket',async()=>{
  const rows=[]; let first=true;
  const input={config,since,list:async function*(){yield msg();},readBody:async m=>detail(m),knownKeys:async()=>rows.map(t=>t.messageKey),append:async t=>{rows.push(t);if(first){first=false;throw new Error('simulated lost response');}}};
  await assert.rejects(importPilotMessages(input),/lost response/);
  assert.equal((await importPilotMessages(input)).duplicates,1); assert.equal(rows.length,1);
});

import { pilotLogin } from '../lib/outlookPilotLogin.mjs';
test('pilot admin uses a private secret, no production or sheet-user fallback',()=>{
 const fixture={...env,VERCEL_GIT_COMMIT_REF:'outlook-email-pilot',OUTLOOK_PILOT_ADMIN_PASSWORD:'fixture-password-not-a-real-secret'};
 assert.equal(pilotLogin(fixture,'pilot',fixture.OUTLOOK_PILOT_ADMIN_PASSWORD).user.role,'admin');
 assert.equal(pilotLogin(fixture,'pilot','wrong').status,401);
 assert.equal(pilotLogin(fixture,'other',fixture.OUTLOOK_PILOT_ADMIN_PASSWORD).status,401);
 assert.equal(pilotLogin({...fixture,OUTLOOK_PILOT_ADMIN_PASSWORD:'short'},'pilot','short').status,503);
 assert.equal(pilotLogin({...fixture,GOOGLE_SHEET_ID:'live'},'pilot',fixture.OUTLOOK_PILOT_ADMIN_PASSWORD).status,503);
 assert.equal(pilotLogin({...fixture,VERCEL_ENV:'production'},'pilot',fixture.OUTLOOK_PILOT_ADMIN_PASSWORD),null);
 assert.equal(pilotLogin({...fixture,VERCEL_GIT_COMMIT_REF:'main'},'pilot',fixture.OUTLOOK_PILOT_ADMIN_PASSWORD),null);
});


test('natural-language synthetic report is retained rather than dropped; unknown data remains missing',()=>{
  const t=buildPilotTicket(config,msg('natural',{subject:'[TEST] Χρειάζομαι βοήθεια'}),'Καλημέρα, το CashDro δεν δέχεται χαρτονομίσματα. Το τηλέφωνο μου είναι 0000000000. Ο σειριακός αριθμός είναι TEST-123.\nΜε εκτίμηση,\nΔοκιμαστική υπογραφή');
  assert.equal(t.status,'Ελλιπές'); assert.equal(t.contactPhone,'0000000000'); assert.equal(t.serialNumber,'TEST-123'); assert.equal(t.store,''); assert.match(t.problem,/CashDro δεν δέχεται/); assert.doesNotMatch(t.problem,/υπογραφή/); assert.match(t.missing,/store/);
});
test('uppercase aliases and flexible fields still produce a complete test ticket',()=>{
  const t=buildPilotTicket(config,msg(),'STORE = TEST STORE\nADDRESS - TEST 1\nPOSTCODE: 00000\nΥΠΕΥΘΥΝΟΣ: TEST USER\nΚΙΝΗΤΟ: 0000000000\nSERIAL NO: TEST-001\nΒΛΑΒΗ: Δεν λειτουργεί.');
  assert.equal(t.status,'Νέο'); assert.equal(t.contactName,'TEST USER');assert.equal(t.serialNumber,'TEST-001');assert.equal(t.problem,'Δεν λειτουργεί.');
});
test('same flexible subject with different immutable IDs preserves separate incomplete tickets',async()=>{
  const rows=[];const m1=msg('partial-1',{subject:'[TEST] Βλάβη'}), m2=msg('partial-2',{subject:'[TEST] Βλάβη'}), unmarked=msg('real',{subject:'Βλάβη CashDro'});
  const input={config,since,list:async function*(){yield m1;yield m2;yield unmarked;},readBody:async m=>{assert.notEqual(m.id,'real');return detail(m,'Χρειάζομαι βοήθεια, δεν λειτουργεί.');},knownKeys:async()=>rows.map(t=>t.messageKey),append:async t=>rows.push(t)};
  assert.deepEqual(await importPilotMessages(input),{created:0,duplicates:0,ignored:1,incomplete:0,review:2,nonTicket:0,ignoredReasons:{unmarked:1,reply:0,scope:0}}); assert.deepEqual(await importPilotMessages(input),{created:0,duplicates:2,ignored:1,incomplete:0,review:0,nonTicket:0,ignoredReasons:{unmarked:1,reply:0,scope:0}});
});

test('Outlook footer without sign-off cannot overwrite the request phone or description',()=>{
  const t=buildPilotTicket(config,msg('signature',{from:{emailAddress:{address:config.sender,name:'Test Technician'}}}),'Καλημέρα, το CashDro δεν δέχεται χαρτονομίσματα. Ο σειριακός αριθμός είναι TEST-456 και το τηλέφωνό μου είναι 0000000000.\n\nTest Technician\n\nIT Support\n\nPhone: 1111111111\n\nTest Company\n\nwww.example.test\n\n[signatureImage]');
  assert.equal(t.contactPhone,'0000000000');
  assert.equal(t.serialNumber,'TEST-456');
  assert.doesNotMatch(t.problem,/IT Support|1111111111|Test Company/);
  assert.equal(t.status,'Ελλιπές');
});
test('signature phone cannot supply a missing request field',()=>{
  const t=buildPilotTicket(config,msg('signature-only',{from:{emailAddress:{address:config.sender,name:'Test Technician'}}}),'Το CashDro δεν λειτουργεί.\n\nTest Technician\nPhone: 1111111111\nwww.example.test');
  assert.equal(t.contactPhone,''); assert.match(t.missing,/contactPhone/);
  assert.equal(t.problem,'Το CashDro δεν λειτουργεί.');
});
test('conflicting phone and serial values require review instead of silently choosing one',()=>{
  const t=buildPilotTicket(config,msg(),'Το CashDro δεν λειτουργεί. Τηλέφωνό μου είναι 0000000000.\nPhone: 1111111111\nSerial number: TEST-123\nSerial number: TEST-456');
  assert.equal(t.contactPhone,''); assert.equal(t.serialNumber,''); assert.match(t.missing,/contactPhone/);
});

test('Outlook reversed display name or missing name cannot leave corporate footer in ticket',()=>{
  const body='Καλημέρα, το CashDro δεν δέχεται χαρτονομίσματα. Το τηλέφωνό μου είναι 0000000000. Ο σειριακός αριθμός είναι TEST-789.\n\nTest Technician\n\nIT Support\n\nPhone: 1111111111\n\nTest Company\n\nwww.example.test\n\n[signatureImage]';
  for(const name of ['Technician, Test','Technician Test','Unknown Display',undefined]){
    const t=buildPilotTicket(config,msg('signature-real-shape',{from:{emailAddress:{address:config.sender,name}}}),body);
    assert.equal(t.contactPhone,'0000000000');
    assert.equal(t.serialNumber,'TEST-789');
    assert.doesNotMatch(t.problem,/IT Support|1111111111|Test Company/);
    assert.equal(t.status,'Ελλιπές');
  }
});
test('a contact name plus ordinary contact information is not a footer without strong evidence',()=>{
  const t=buildPilotTicket(config,msg(),'Το CashDro δεν λειτουργεί.\n\nTest Technician\nPhone: 0000000000\nwww.example.test');
  assert.equal(t.contactPhone,'0000000000');
  assert.match(t.problem,/Test Technician/);
});

test('classifier detects natural Greek and English symptoms without a fixed subject',()=>{
 for(const [subject,body] of [
  ['Βοήθεια [test]','Το CashDro ΔΕΝ ΔΟΥΛΕΥΕΙ.'],
  ['Ενημέρωση [test]','Το μηχάνημα κρατάει τα χαρτονομίσματα.'],
  ['[test] CashDro 5','Δεν δίνει ρέστα.'],
  ['Help [test]','The machine is jammed.'],
  ['Προβλημα με το μηχανημα.','Το cashdro δεν βγάζει τα χαρτονομίσματα με serial FIXTURE123 τηλεφωνο 0000000000'],
  ['Βοήθεια','Το μηχάνημα ΔΕ ΒΓΑΖΕΙ ΚΑΘΟΛΟΥ ΡΕΣΤΑ.'],
  ['CashDro 5','Δεν μπορεί να βγάλει τα κέρματα.'],
  ['CashDro','Σταμάτησε να δουλεύει.'],
  ['Support','The machine cannot dispense cash.'],
 ]) assert.equal(classifyPilotEmail(subject,body),'ticket',subject);
});
test('ambiguous and mixed business messages stay in review; only clear unrelated communications are separated',()=>{
 for(const [subject,body] of [
  ['[test] Πρόβλημα','Έχουμε πάλι το ίδιο πρόβλημα.'],
  ['[test] Παραγγελία','Το CashDro δεν λειτουργεί, στείλτε μας προσφορά.'],
  ['[test] Ενημέρωση','Η βλάβη λύθηκε, λειτουργεί κανονικά.'],
  ['[test] CashDro','Ίσως δεν λειτουργεί σωστά.'],
  ['CashDro','Ίσως δεν βγάζει τα χαρτονομίσματα.'],
  ['CashDro','Δεν βγάζει τα χαρτονομίσματα, στείλτε μας προσφορά.'],
  ['CashDro','Δεν βγάζει τα χαρτονομίσματα πλέον; Το πρόβλημα λύθηκε.'],
  ['CashDro','Ευχαριστούμε για την ενημέρωση.'],
  ['Πρόβλημα με το μηχάνημα','Ευχαριστούμε πολύ.'],
  ['[test] Βλάβη CashDro',''],
  ['[test] Άλλο','Βλέπε συνημμένο.'],
 ]) assert.equal(classifyPilotEmail(subject,body),'review',subject);
 assert.equal(classifyPilotEmail('Τιμολόγιο [test]','Σας στέλνω το τιμολόγιο.'),'non_ticket');
 assert.equal(classifyPilotEmail('Invoice [test]','Please find the attached invoice.'),'non_ticket');
 assert.equal(classifyPilotEmail('CashDro [test]','Παρακαλώ στείλτε τιμολόγιο για το CashDro.'),'review');
});
test('synthetic messages in all three categories retained once, non-ticket and review can be manually classified',async()=>{
 const rows=[], m=[msg('fault',{subject:'[test] Χρειάζομαι βοήθεια'}),msg('ambiguous',{subject:'[test] Γεια σας'}),msg('invoice',{subject:'[test] Τιμολόγιο'})];
 const bodies=['Το μηχάνημα δεν λειτουργεί.','Το ίδιο πρόβλημα πάλι.','Σας στέλνω το τιμολόγιο.'];
 const inputs={config,since,list:async function*(){yield* m},readBody:async item=>detail(item,bodies[m.indexOf(item)]),knownKeys:async()=>rows.map(t=>t.messageKey),append:async t=>rows.push(t)};
 assert.deepEqual(await importPilotMessages(inputs),{created:1,duplicates:0,ignored:0,incomplete:1,review:1,nonTicket:1,ignoredReasons:{unmarked:0,reply:0,scope:0}});
 assert.deepEqual(rows.map(t=>t.status),['Ελλιπές',REVIEW_STATUS,NON_TICKET_STATUS]);
 assert.equal(reviewStatus(rows[1],'ticket'),'Ελλιπές');
 assert.equal(reviewStatus(rows[1],'non_ticket'),NON_TICKET_STATUS);
 assert.equal(reviewStatus(rows[2],'review'),REVIEW_STATUS);
 assert.throws(()=>reviewStatus(rows[0],'non_ticket'),/invalid_decision/);
 assert.equal((await importPilotMessages(inputs)).duplicates,3);
 assert.equal(rows.length,3);
});

test('manual decision only changes the selected review row and refuses stale or forged decisions',async()=>{
 const ticket=buildPilotTicket(config,msg('queued'),'Χρειάζομαι βοήθεια.');
 ticket.status=REVIEW_STATUS;
 const row=ticketRow(ticket), store=Object.create(PilotSheet.prototype), writes=[];
 store.withLock=async fn=>fn();
 store.values=async()=>[TICKET_HEADERS,[],row];
 store.update=async (range,values)=>{writes.push({range,values}); row[4]=values[0][0];};
 const selected=await store.decide(ticket.ticketId,'ticket');
 assert.equal(selected.status,'Ελλιπές');
 assert.deepEqual(writes,[{range:'OUTLOOK_TICKETS_TEST!E3',values:[['Ελλιπές']]}]);
 await assert.rejects(store.decide(ticket.ticketId,'non_ticket'),/invalid_decision/);
 await assert.rejects(store.decide('other','ticket'),/invalid_decision/);
 assert.equal(writes.length,1);
});


test('scheduled pilot authorization fails closed outside branch, deadline or secret',()=>{
 const now=Date.parse('2026-12-29T13:00:00Z');
 const e={...env,VERCEL_GIT_COMMIT_REF:'outlook-email-pilot',CRON_SECRET:'x'.repeat(48),OUTLOOK_PILOT_AUTO_UNTIL:new Date(now+86400000).toISOString()};
 const h={authorization:`Bearer ${e.CRON_SECRET}`};
 assert.equal(requireScheduledPilot(h,e,now),true);
 for(const overrides of [{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'},{VERCEL_GIT_COMMIT_REF:undefined},{OUTLOOK_PILOT_AUTO_UNTIL:undefined},{OUTLOOK_PILOT_AUTO_UNTIL:'garbage'},{OUTLOOK_PILOT_AUTO_UNTIL:new Date(now).toISOString()},{OUTLOOK_PILOT_AUTO_UNTIL:new Date(now+86400001).toISOString()}])assert.throws(()=>requireScheduledPilot(h,{...e,...overrides},now),/disabled/);
 for(const headers of [{},{authorization:'Bearer wrong'},{authorization:[h.authorization]}])assert.throws(()=>requireScheduledPilot(headers,e,now),/unauthorized/);
 assert.throws(()=>requireScheduledPilot(h,{...e,CRON_SECRET:''},now),/unauthorized/);
 assert.throws(()=>requireScheduledPilot(h,e,now+86400000),/disabled/);
});
