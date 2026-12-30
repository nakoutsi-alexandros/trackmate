import { createHash } from 'node:crypto';
import { PilotError, equal, isPilotSubject, classifyPilotEmail, buildPilotTicket, messageKey } from './outlookPilotCore.mjs';
import { FORM_FIELDS, REQUIRED_KEYS } from './emailTickets.js';

const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const EMAIL=/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;
const iso=t=>new Date(t).toISOString();
const validDate=t=>typeof t==='string' && Number.isFinite(Date.parse(t));
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const STATES={pending:'pending',review:'review',ready:'ready',nonTicket:'non_ticket',linked:'linked',created:'created',excluded:'excluded'};
export const RETRY_LIMIT=3;
export const WINDOW_MS=60*60*1000;
const OVERLAP_MS=10*60*1000;
export function liveConfig(env=process.env) {
  // A deployed preview (including this branch) cannot access production customer data.
  if(env.VERCEL_ENV!=='production' || env.VERCEL_GIT_COMMIT_REF!=='main' || env.OUTLOOK_LIVE_ENABLED!=='true') throw new PilotError('disabled',404);
  const tenant=env.OUTLOOK_LIVE_TENANT_ID||'',client=env.OUTLOOK_LIVE_CLIENT_ID||'',secret=env.OUTLOOK_LIVE_CLIENT_SECRET||'';
  const sheet=env.OUTLOOK_LIVE_INTAKE_SHEET_ID||'', ticketSheet=env.GOOGLE_SHEET_ID||'';
  const title=env.OUTLOOK_LIVE_INTAKE_SHEET_TITLE||'';
  const mailbox=(env.OUTLOOK_LIVE_MAILBOX||'').trim().toLowerCase(),admin=(env.OUTLOOK_LIVE_ADMIN_USERNAME||'').trim().toLowerCase();
  const key=Buffer.from(env.OUTLOOK_LIVE_TOKEN_KEY||'','base64');
  let origin;
  try {const u=new URL(env.OUTLOOK_LIVE_ORIGIN);if(u.protocol!=='https:'||u.origin!==env.OUTLOOK_LIVE_ORIGIN)throw Error();origin=u.origin;}catch{throw new PilotError('configuration',503);}
  if(!UUID.test(tenant)||!UUID.test(client)||!secret||!sheet||!ticketSheet||sheet===ticketSheet||sheet===env.OUTLOOK_PILOT_SHEET_ID||
    !title||/\btest\b/i.test(title)||!EMAIL.test(mailbox)||!admin||key.length!==32||
    (env.COOKIE_SECRET||'').length<32||!env.GOOGLE_SERVICE_ACCOUNT_KEY||
    !env.OUTLOOK_LIVE_STORAGE_CREDENTIALS)throw new PilotError('configuration',503);
  return {tenant,client,secret,sheet,ticketSheet,title,mailbox,admin,key,origin,
    redirect:origin+'/api/outlook-live/callback',aad:JSON.stringify(['live',tenant,client,sheet,ticketSheet,mailbox,admin,origin]),
    writeEnabled:env.OUTLOOK_LIVE_WRITE_ENABLED==='true',autoCreate:env.OUTLOOK_LIVE_WRITE_ENABLED==='true'&&env.OUTLOOK_LIVE_AUTO_CREATE==='true'};
}
export function requireLiveScheduler(headers, env=process.env) {
  const c=liveConfig(env), secret=env.CRON_SECRET||env.OUTLOOK_LIVE_SCHEDULER_SECRET||'';
  if(env.OUTLOOK_LIVE_SCHEDULE_ENABLED!=='true')throw new PilotError('disabled',404);
  if(secret.length<32||!equal(headers?.authorization,'Bearer '+secret))throw new PilotError('unauthorized',401);
  return c;
}
export function connectionState(old,refreshToken,now) {
  if(!refreshToken||!validDate(now))throw new PilotError('invalid_state');
  // A reconnect never resets the lower bound or an unfinished page.
  if(old && (!validDate(old.startAt)||!validDate(old.cursor)))throw new PilotError('invalid_state');
  return {...(old||{startAt:now,cursor:now,scan:null,lastResult:null,lastSync:null}),refreshToken,needsReconnect:false,connectedAt:now};
}
export function makeScan(state,now) {
  if(!validDate(state.startAt)||!validDate(state.cursor)||!validDate(now))throw new PilotError('invalid_state');
  if(state.scan)return state.scan;
  const start=Date.parse(state.startAt),cursor=Date.parse(state.cursor),end=Math.min(Date.parse(now),cursor+WINDOW_MS);
  if(cursor>=end)return null;
  return {from:iso(Math.max(start,cursor-OVERLAP_MS)),to:iso(end),next:null};
}
export function asRecord(c,m,scan) {
  if(typeof m?.id!=='string'||!m.id||m.id.length>2048||!validDate(m.receivedDateTime))throw new PilotError('graph_retry',502);
  if(Date.parse(m.receivedDateTime)<Date.parse(scan.from)||Date.parse(m.receivedDateTime)>=Date.parse(scan.to))throw new PilotError('graph_retry',502);
  const key=messageKey(c,m.id);
  const subject=typeof m.subject==='string'?m.subject.slice(0,512):'';
  const from=typeof m.from?.emailAddress?.address==='string'?m.from.emailAddress.address.toLowerCase().slice(0,254):'';
  const conversation=typeof m.conversationId==='string'&&m.conversationId.length<=2048?m.conversationId:'';
  return {key,id:m.id,subject,from,receivedAt:m.receivedDateTime,threadId:'outlook-'+hash([c.mailbox,conversation||m.id]),conversation,
    state:isPilotSubject(subject)?STATES.excluded:STATES.pending,attempts:0,fields:{},reason:isPilotSubject(subject)?'test_marker':'',ticketId:''};
}
export function classifyRecord(c,r,body) {
  if(body?.id!==r.id)throw new PilotError('unexpected_body',502);
  const from=body.from?.emailAddress?.address?.toLowerCase();
  if(from!==r.from || body.conversationId!==r.conversation || Date.parse(body.receivedDateTime)!==Date.parse(r.receivedAt) ||
    String(body.subject??'').slice(0,512)!==r.subject)throw new PilotError('unexpected_body',502);
  if(isPilotSubject(body.subject))return {...r,state:STATES.excluded,reason:'test_marker'};
  const content=body.uniqueBody||body.body;
  if(content?.contentType?.toLowerCase()!=='text'||typeof content.content!=='string'||content.content.length>100000)throw new PilotError('unexpected_body',502);
  const text=content.content,kind=classifyPilotEmail(r.subject,text,body.from?.emailAddress?.name);
  const reply=/^(?:re|fw|fwd|απ|προωθ|απάντηση|προώθηση)\s*:/iu.test(r.subject.trim());
  const parsed=buildPilotTicket(c,body,text);
  const fields=Object.fromEntries(FORM_FIELDS.map(f=>[f.key,parsed[f.key]||'']));
  // A reply, forward, unknown sender or ambiguous context never creates a new ticket automatically.
  if(reply||!r.conversation||!EMAIL.test(r.from)||r.from===c.mailbox)return {...r,fields,state:STATES.review,reason:reply?'reply_or_forward':'unverified_context'};
  if(kind==='non_ticket')return {...r,state:STATES.nonTicket,reason:'business_mail',fields:{}};
  return {...r,fields,state:kind==='ticket'?STATES.ready:STATES.review,reason:kind==='ticket'?'support_request':'uncertain'};
}
export function asTicket(r) {
  const fields=Object.fromEntries(FORM_FIELDS.map(f=>[f.key,typeof r.fields?.[f.key]==='string'?r.fields[f.key].slice(0,2000):'']));
  const missing=REQUIRED_KEYS.filter(k=>!fields[k]);
  return {...fields,status:missing.length?'Ελλιπές':'Νέο',threadId:r.threadId,lastMessageId:r.key,
    from:EMAIL.test(r.from)?r.from:'',subject:r.subject,model:'CashDro',missing:missing.join(', '),lastMessage:fields.problem,notes:'',updatedBy:'Outlook'};
}
// The caller holds a durable single-writer lock. Each page is written before
// its checkpoint; an uncertain append can be retried by immutable ID.
export async function collectPage({config,state,storage,client,now}) {
  const scan=makeScan(state,now);
  if(!scan)return {done:true,added:0};
  const page=await client.page(scan);
  if(!Array.isArray(page.messages))throw new PilotError('graph_retry',502);
  const existing=new Set((await storage.rows()).map(r=>r.key));
  const records=[];
  for(const m of page.messages){
    const r=asRecord(config,m,scan);
    if(!existing.has(r.key)){records.push(r);existing.add(r.key);}
  }
  if(records.length)await storage.append(records);
  const next=page.next;
  state.scan=next?{...scan,next}:null;
  if(!next)state.cursor=scan.to;
  await storage.saveState(state);
  return {done:!next,added:records.length};
}
export async function promoteRecord(r,store,tickets) {
  if(![STATES.ready,STATES.review,STATES.nonTicket].includes(r.state)||!r.fields?.problem)throw new PilotError('invalid_decision',409);
  const old=await tickets.find(r.threadId);
  // Never overwrite technician edits or create a second ticket in a conversation.
  if(old){
    const exact=old.lastMessageId===r.key;
    const sameSender=old.from?.toLowerCase()===r.from;
    const next={...r,ticketId:exact||sameSender?old.ticketId:'',state:exact?STATES.created:STATES.review,reason:exact?'already_written':sameSender?'existing_conversation':'conversation_sender_conflict'};
    await store.update(next);return next;
  }
  if(r.reason==='reply_or_forward')throw new PilotError('invalid_decision',409);
  const ticket=await tickets.create(asTicket(r));
  const next={...r,state:STATES.created,ticketId:ticket.ticketId,reason:'created'};
  await store.update(next);return next;
}
export async function processQueue({config,storage,client,tickets,limit=8,canContinue=()=>true}) {
  const rows=await storage.rows();
  const result={classified:0,review:0,retried:0,created:0};
  for(let r of rows.filter(r=>r.state===STATES.pending||(config.autoCreate&&r.state===STATES.ready)).slice(0,limit)){
    if(!canContinue())break;
    if(r.state===STATES.pending){
      let next;
      try{next=classifyRecord(config,r,await client.readBody(r));}
      catch(e){
        // Authentication, throttling, network or storage outages are not a
        // per-message defect: stop and preserve pending work for the next run.
        if(!['unexpected_body','message_unavailable'].includes(e?.code))throw e;
        const attempts=r.attempts+1;
        await storage.update({...r,attempts,state:attempts>=RETRY_LIMIT?STATES.review:STATES.pending,reason:e.code});
        result.retried++;if(attempts>=RETRY_LIMIT)result.review++;continue;
      }
      await storage.update(next);r=next;result.classified++;
      if(r.state===STATES.review)result.review++;
    }
    if(config.autoCreate&&r.state===STATES.ready&&canContinue()){
      const done=await promoteRecord(r,storage,tickets);
      if(done.state===STATES.created)result.created++;else result.review++;
    }
  }
  return result;
}
