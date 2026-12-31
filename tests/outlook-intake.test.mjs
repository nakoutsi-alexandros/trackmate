import test from 'node:test';
import assert from 'node:assert/strict';
import {liveConfig,requireLiveScheduler,connectionState,collectPage,processQueue,asRecord,classifyRecord,STATES,RETRY_LIMIT,promoteRecord} from '../lib/outlookIntakeCore.mjs';
import {syncLive,intakeGraph,decideLive,IntakeStore} from '../lib/outlookIntake.js';
import {PilotError} from '../lib/outlookPilotCore.mjs';
const env={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',OUTLOOK_LIVE_ENABLED:'true',OUTLOOK_LIVE_TENANT_ID:'11111111-1111-1111-1111-111111111111',OUTLOOK_LIVE_CLIENT_ID:'22222222-2222-2222-2222-222222222222',OUTLOOK_LIVE_CLIENT_SECRET:'fixture',OUTLOOK_LIVE_INTAKE_SHEET_ID:'separate-private-intake',OUTLOOK_LIVE_INTAKE_SHEET_TITLE:'Fixture Production Intake',GOOGLE_SHEET_ID:'separate-live-tickets',OUTLOOK_LIVE_MAILBOX:'support@example.test',OUTLOOK_LIVE_ADMIN_USERNAME:'ops',OUTLOOK_LIVE_TOKEN_KEY:Buffer.alloc(32,7).toString('base64'),COOKIE_SECRET:'fixture-not-a-real-cookie-secret-0000',GOOGLE_SERVICE_ACCOUNT_KEY:'dummy-test',OUTLOOK_LIVE_STORAGE_CREDENTIALS:'dummy-test',OUTLOOK_LIVE_ORIGIN:'https://trackmate.example.test',OUTLOOK_LIVE_AUTO_CREATE:'true',OUTLOOK_LIVE_WRITE_ENABLED:'true',OUTLOOK_LIVE_SCHEDULE_ENABLED:'true',OUTLOOK_LIVE_SCHEDULER_SECRET:'fixture-schedule-secret-32-characters'};
const c=liveConfig(env),start='2026-01-01T10:00:00Z',end='2026-01-01T10:20:00Z',received='2026-01-01T10:01:00Z',scan={from:start,to:end};
const msg=(id,overrides={})=>({id,conversationId:'conv-'+id,receivedDateTime:received,subject:'Έχουμε πρόβλημα με το CashDro',from:{emailAddress:{address:'customer@example.test'}},...overrides});
const detail=(m,content='Το CashDro δεν δέχεται χαρτονομίσματα.')=>({...m,uniqueBody:{contentType:'text',content}});
function fixture(){
 const rows=[],tickets=[],events=[];
 let state=connectionState(null,'fixture-token',start);
 const storage={withLock:async f=>f(),rows:async()=>structuredClone(rows),state:async()=>structuredClone(state),saveState:async s=>{state=structuredClone(s);events.push('checkpoint');},append:async rs=>{rows.push(...structuredClone(rs));events.push('append')},update:async r=>{const i=rows.findIndex(x=>x.key===r.key);assert.ok(i>=0);rows[i]=structuredClone(r);events.push('update:'+r.id)}};
 const writer={find:async thread=>tickets.find(t=>t.threadId===thread),create:async t=>{const r={...t,ticketId:'TM-'+(tickets.length+1)};tickets.push(r);return r}};
 return {rows,storage,writer,tickets,events};
}
test('production and scheduler are explicitly isolated, fail closed; shadow cannot auto-create',()=>{
 assert.throws(()=>liveConfig({...env,VERCEL_ENV:'preview'}),/disabled/);
 assert.throws(()=>liveConfig({...env,VERCEL_GIT_COMMIT_REF:'outlook-email-production'}),/disabled/);
 assert.throws(()=>liveConfig({...env,OUTLOOK_LIVE_ENABLED:'false'}),/disabled/);
 assert.throws(()=>liveConfig({...env,OUTLOOK_LIVE_INTAKE_SHEET_ID:env.GOOGLE_SHEET_ID}),/configuration/);
 assert.throws(()=>requireLiveScheduler({},env),/unauthorized/);
 const scheduled={...env,CRON_SECRET:'v'.repeat(48),OUTLOOK_LIVE_AUTO_CREATE:'false'};
 assert.equal(requireLiveScheduler({authorization:'Bearer '+scheduled.CRON_SECRET},scheduled).autoCreate,false);
 assert.throws(()=>requireLiveScheduler({authorization:'Bearer wrong'},scheduled),/unauthorized/);
 assert.throws(()=>requireLiveScheduler({authorization:'Bearer '+scheduled.CRON_SECRET},{...scheduled,VERCEL_ENV:'preview'}),/disabled/);
 assert.throws(()=>requireLiveScheduler({authorization:'Bearer '+scheduled.CRON_SECRET},{...scheduled,OUTLOOK_LIVE_SCHEDULE_ENABLED:'false'}),/disabled/);
 assert.throws(()=>requireLiveScheduler({authorization:'Bearer '+env.OUTLOOK_LIVE_SCHEDULER_SECRET},{...env,OUTLOOK_LIVE_SCHEDULE_ENABLED:'false'}),/disabled/);
 assert.equal(liveConfig({...env,OUTLOOK_LIVE_WRITE_ENABLED:'false'}).autoCreate,false);
});
test('reconnect preserves lower bound, page cursor and previously processed history',()=>{
 const old={...connectionState(null,'old',start),cursor:'2026-01-01T10:10:00Z',scan:{from:start,to:end,next:'continuation'},needsReconnect:true};
 const x=connectionState(old,'new',end);
 assert.equal(x.startAt,start);assert.equal(x.cursor,old.cursor);assert.deepEqual(x.scan,old.scan);assert.equal(x.needsReconnect,false);assert.equal(x.refreshToken,'new');
});
test('durable page checkpoint follows append; retry after committed append cannot duplicate records',async()=>{
 const {storage,rows,events}=fixture();const state=await storage.state();
 const append=storage.append;let fail=true;storage.append=async r=>{await append(r);if(fail){fail=false;throw Error('response lost');}};
 const client={page:async()=>({messages:[msg('A'),msg('B')],next:'next'})};
 await assert.rejects(collectPage({config:c,state,storage,client,now:end}),/response lost/);
 assert.equal((await storage.state()).cursor,start);
 assert.equal(rows.length,2);
 await collectPage({config:c,state,storage,client,now:end});
 assert.equal(rows.length,2);assert.equal((await storage.state()).scan.next,'next');
 assert.ok(events.indexOf('append')<events.lastIndexOf('checkpoint'));
 await collectPage({config:c,state,storage,client:{page:async()=>({messages:[msg('C')],next:null})},now:end});
 assert.equal((await storage.state()).cursor,new Date(end).toISOString());assert.equal(rows.length,3);
});
test('malformed B goes to review after bounded retries without blocking A and C',async()=>{
 const f=fixture();await f.storage.append(['A','B','C'].map(id=>asRecord(c,msg(id),scan)));
 const client={readBody:async r=>r.id==='B'?{...msg(r.id),uniqueBody:{contentType:'html',content:'bad'}}:detail(msg(r.id))};
 for(let i=0;i<RETRY_LIMIT;i++)await processQueue({config:c,storage:f.storage,client,tickets:f.writer});
 assert.deepEqual(f.rows.map(r=>r.state),[STATES.created,STATES.review,STATES.created]);assert.equal(f.tickets.length,2);
 await processQueue({config:c,storage:f.storage,client,tickets:f.writer});
 assert.equal(f.tickets.length,2);assert.equal(f.rows[1].attempts,RETRY_LIMIT);
});
test('provider-wide outage halts rather than treating customer messages as malformed',async()=>{
 const f=fixture();await f.storage.append(['A','B'].map(id=>asRecord(c,msg(id),scan)));
 await assert.rejects(processQueue({config:c,storage:f.storage,client:{readBody:async()=>{throw new PilotError('graph_retry',503)}},tickets:f.writer}),/graph_retry/);
 assert.deepEqual(f.rows.map(r=>r.state),[STATES.pending,STATES.pending]);assert.equal(f.rows[0].attempts,0);
});
test('natural request is incomplete; invoice is non-ticket, test marker ignored, reply review',async()=>{
 const support=msg('A'), invoice=msg('B',{subject:'Τιμολόγιο'}), reply=msg('C',{subject:'Re: CashDro Ticket'}), synthetic=msg('D',{subject:'CashDro Ticket [TEST]'});
 assert.equal(asRecord(c,synthetic,scan).state,STATES.excluded);
 assert.equal(classifyRecord(c,asRecord(c,support,scan),detail(support)).state,STATES.ready);
 const natural=msg('N',{subject:'Προβλημα με το μηχανημα.'});
 assert.equal(classifyRecord(c,asRecord(c,natural,scan),detail(natural,'Το cashdro δεν βγάζει τα χαρτονομίσματα με serial FIXTURE123 τηλεφωνο 0000000000')).state,STATES.ready);
 const unverified=msg('S',{subject:'Προβλημα με το μηχανημα.',from:{emailAddress:{address:c.mailbox}}});
 assert.equal(classifyRecord(c,asRecord(c,unverified,scan),detail(unverified,'Το cashdro δεν βγάζει τα χαρτονομίσματα.')).state,STATES.review);
 assert.equal(classifyRecord(c,asRecord(c,invoice,scan),detail(invoice,'Σας στέλνω συνημμένο το τιμολόγιο.')).state,STATES.nonTicket);
 assert.equal(classifyRecord(c,asRecord(c,reply,scan),detail(reply)).state,STATES.review);
 const f=fixture();await f.storage.append([asRecord(c,support,scan)]);
 await processQueue({config:{...c,autoCreate:false,writeEnabled:false},storage:f.storage,client:{readBody:async()=>detail(support)},tickets:f.writer});
 assert.equal(f.tickets.length,0);assert.equal(f.rows[0].state,STATES.ready);
 await assert.rejects(decideLive({...c,writeEnabled:false},f.rows[0].key,'ticket',{storage:f.storage,tickets:f.writer}),/disabled/);
 await decideLive(c,f.rows[0].key,'ticket',{storage:f.storage,tickets:f.writer});assert.equal(f.tickets[0].status,'Ελλιπές');
});
test('uncertain ticket write recovered by deterministic thread+message; reply or same conversation does not duplicate',async()=>{
 const f=fixture(),m=msg('A'),record=classifyRecord(c,asRecord(c,m,scan),detail(m));await f.storage.append([record]);
 const create=f.writer.create;f.writer.create=async t=>{await create(t);throw Error('lost response');};
 await assert.rejects(promoteRecord(record,f.storage,f.writer),/lost response/);
 f.writer.create=create;
 assert.equal((await promoteRecord(record,f.storage,f.writer)).state,STATES.created);
 const reply=msg('B',{conversationId:m.conversationId,subject:'Re: Έχουμε πρόβλημα'});
 const next=classifyRecord(c,asRecord(c,reply,scan),detail(reply));await f.storage.append([next]);
 assert.equal(next.state,STATES.review);
 await decideLive(c,next.key,'link',{storage:f.storage,tickets:f.writer});
 assert.equal(f.rows[1].ticketId,f.tickets[0].ticketId);assert.equal(f.tickets.length,1);
});
test('Graph pagination restricted to exact mailbox/folder and token never sent to injected URL',async()=>{
 const calls=[];const g=intakeGraph(c,'fixture-token',async(url,options)=>{calls.push(String(url));assert.match(options.headers.Prefer,/ImmutableId/);return new Response(JSON.stringify({value:[msg('A')],'@odata.nextLink':'https://example.test/steal'}),{status:200});});
 await assert.rejects(g.page({...scan,next:null}),/graph_retry/);assert.equal(calls.length,1);
 await assert.rejects(g.page({...scan,next:'https://graph.microsoft.com/v1.0/users/another@example.test/mailFolders/inbox/messages'}),/graph_retry/);
 assert.equal(calls.length,1);assert.match(new URL(calls[0]).searchParams.get('$filter'),/receivedDateTime ge/);
});
test('rotated token persists before page fetching and reconnect state survives failure',async()=>{
 const f=fixture();const config={...c,autoCreate:false};
 await syncLive(config,{storage:f.storage,exchange:async()=>({refreshToken:'new',accessToken:'fixture'}),graph:()=>({page:async()=>{assert.equal((await f.storage.state()).refreshToken,'new');return {messages:[msg('A')],next:null}},readBody:async()=>detail(msg('A'))}),tickets:f.writer,now:()=>end});
 assert.equal(f.rows[0].state,STATES.ready);assert.equal(f.tickets.length,0);
 await assert.rejects(syncLive(config,{storage:f.storage,exchange:async()=>{throw new PilotError('reconnect',409)},tickets:f.writer,now:()=>end}),/reconnect/);
 assert.equal((await f.storage.state()).needsReconnect,true);
});

test('queue status keeps old actionable requests visible despite a long history',async()=>{
 const rows=[
  {key:'old-review',state:STATES.review,subject:'old actionable',id:'graph-id'},
  {key:'old-ready',state:STATES.ready},
  {key:'retry',state:STATES.pending},
  ...Array.from({length:220},(_,i)=>({key:'archived-'+i,state:STATES.nonTicket})),
  {key:'created',state:STATES.created,ticketId:'TM-0042'},
  {key:'linked',state:STATES.linked,ticketId:'TM-0042'},
  {key:'excluded',state:STATES.excluded},
 ];
 const fake={c,metadata:async()=>[{title:'OUTLOOK_LIVE_QUEUE'}],rows:async()=>rows};
 const summary=await IntakeStore.prototype.status.call(fake,{summary:true});
 const full=await IntakeStore.prototype.status.call(fake);
 assert.deepEqual(summary.counts,full.counts);
 assert.equal(full.counts.non_ticket,220);
 assert.equal(full.records.length,203);
 assert.deepEqual(full.records.slice(0,3).map(r=>r.key),['retry','old-ready','old-review']);
 assert.equal(full.records[3].key,'linked');
 assert.equal(full.records[4].key,'created');
 assert.equal(full.records.some(r=>r.key==='excluded'||'id' in r),false);
});
