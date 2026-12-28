import { createHash, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import { cleanEmailBody, parseForm, normalizeEmailFields, FORM_FIELDS, REQUIRED_KEYS } from './emailTickets.js';

export const TEST_SUBJECT = 'CashDro Ticket - TEST';
export const TEST_SPREADSHEET_TITLE = 'Track Mate Email Inbox TEST';
export const TEST_SCOPE = 'https://graph.microsoft.com/Mail.Read.Shared offline_access';
export const STATE_COOKIE = 'trackmate_outlook_pilot';
export const TICKET_HEADERS = ['TicketId','MessageKey','ReceivedAt','Subject','Status',...FORM_FIELDS.map(f => f.key),'Missing'];
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const EMAIL = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;

export class PilotError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
export function pilotConfig(env = process.env) {
  if (env.OUTLOOK_PILOT_ENABLED !== 'true' || env.VERCEL_ENV === 'production' ||
      (env.NODE_ENV === 'production' && env.VERCEL_ENV !== 'preview')) throw new PilotError('disabled',404);
  const tenant = env.OUTLOOK_PILOT_TENANT_ID || '', client = env.OUTLOOK_PILOT_CLIENT_ID || '';
  const secret = env.OUTLOOK_PILOT_CLIENT_SECRET || '', sheet = env.OUTLOOK_PILOT_SHEET_ID || '';
  const mailbox = (env.OUTLOOK_PILOT_MAILBOX || '').toLowerCase().trim();
  const sender = (env.OUTLOOK_PILOT_TEST_SENDER || '').toLowerCase().trim();
  const admin = (env.OUTLOOK_PILOT_ADMIN_USERNAME || '').toLowerCase().trim();
  const key = Buffer.from(env.OUTLOOK_PILOT_TOKEN_KEY || '', 'base64');
  let origin;
  try { const u = new URL(env.OUTLOOK_PILOT_ORIGIN); if (u.origin !== env.OUTLOOK_PILOT_ORIGIN || (u.protocol !== 'https:' && !(env.NODE_ENV === 'development' && u.hostname === 'localhost' && u.protocol === 'http:'))) throw new Error(); origin = u.origin; } catch { throw new PilotError('configuration',503); }
  if (!UUID.test(tenant) || !UUID.test(client) || !secret || !sheet || sheet !== env.GOOGLE_SHEET_ID || !EMAIL.test(mailbox) || !EMAIL.test(sender) || !admin || key.length !== 32 || (env.COOKIE_SECRET || '').length < 32 || !env.GOOGLE_SERVICE_ACCOUNT_KEY) throw new PilotError('configuration',503);
  return { tenant, client, secret, sheet, mailbox, sender, admin, key, origin, redirect: `${origin}/api/outlook-pilot/callback`, aad: JSON.stringify([tenant, client, sheet, mailbox, sender, admin, origin]), syncSecret: env.OUTLOOK_PILOT_SYNC_SECRET || '' };
}
export function equal(a,b) { if (typeof a !== 'string' || typeof b !== 'string') return false; const x=Buffer.from(a), y=Buffer.from(b); return x.length===y.length && timingSafeEqual(x,y); }
export function seal(config, purpose, value) {
  const iv = randomBytes(12), enc = createCipheriv('aes-256-gcm', config.key, iv);
  enc.setAAD(Buffer.from(`${config.aad}:${purpose}`));
  const data = Buffer.concat([enc.update(JSON.stringify(value),'utf8'),enc.final()]);
  return [iv,enc.getAuthTag(),data].map(x=>x.toString('base64url')).join('.');
}
export function unseal(config,purpose,value) {
  try {
    const [iv,tag,data,...extra] = String(value).split('.').map(x=>Buffer.from(x,'base64url'));
    if(extra.length || iv.length!==12 || tag.length!==16) throw new Error();
    const dec=createDecipheriv('aes-256-gcm',config.key,iv); dec.setAAD(Buffer.from(`${config.aad}:${purpose}`)); dec.setAuthTag(tag);
    return JSON.parse(Buffer.concat([dec.update(data),dec.final()]).toString('utf8'));
  } catch { throw new PilotError('invalid_state',400); }
}
export function makeAuthorization(config, username, now=Date.now()) {
  const state=randomBytes(32).toString('base64url'), verifier=randomBytes(48).toString('base64url');
  const params=new URLSearchParams({client_id:config.client,response_type:'code',redirect_uri:config.redirect,response_mode:'query',scope:TEST_SCOPE,state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account'});
  return {url:`https://login.microsoftonline.com/${config.tenant}/oauth2/v2.0/authorize?${params}`, cookie:seal(config,'oauth-state',{state,verifier,username,expires:now+600000})};
}
export function validateAuthorization(config, cookie, state, username, now=Date.now()) {
  const value=unseal(config,'oauth-state',cookie);
  if (!equal(value.state,state) || value.username!==username || !Number.isFinite(value.expires) || value.expires<now || typeof value.verifier!=='string') throw new PilotError('invalid_state',400);
  return value.verifier;
}
export function isCashDroSubject(value) { return typeof value==='string' && /^CashDro Ticket(?: - [^\r\n]+)?$/i.test(value.trim()); }
export function isPilotMessage(config,message,since) {
  return message?.subject===TEST_SUBJECT && typeof message?.id==='string' && message.id.length>0 && message.id.length<2048 &&
    message.from?.emailAddress?.address?.toLowerCase()===config.sender && Number.isFinite(Date.parse(message.receivedDateTime)) && Date.parse(message.receivedDateTime)>=Date.parse(since);
}
export function messageKey(config,id) { return createHash('sha256').update(JSON.stringify([config.mailbox,id])).digest('hex'); }
function adaptLabels(body) {
  return cleanEmailBody(body).split('\n').map(line=>line
    .replace(/^\s*\|\s*([^|:]{1,60})\s*\|\s*(.+?)\s*\|?\s*$/,'$1: $2')
    .replace(/^\s*Υπε[ύυ]θυνος\s*[:：]/i,'Ονοματεπώνυμο υπευθύνου:')
    .replace(/^\s*Υπε[ύυ]θυνος\s*$/i,'Ονοματεπώνυμο υπευθύνου')
    .replace(/^\s*([^\t|:]{1,60})\s*(?:\t+|\|)\s*(.+?)\s*\|?\s*$/,'$1: $2')
    .replace(/^\s*(πρ[όο]βλημα|σειριακ[όο]ς(?: αριθμ[όο]ς)?|κατ[άα]στημα|τηλ[έε]φωνο)\s+(?:ε[ίι]ναι)\s*:?\s*/i,'$1: ')
    .replace(/^\s*Υπε[ύυ]θυνος\s*[:：]/i,'Ονοματεπώνυμο υπευθύνου:')
  ).join('\n');
}
export function buildPilotTicket(config,message,body) {
  // Graph provides text; never persist HTML or the entire raw email.
  const fields=normalizeEmailFields(parseForm(adaptLabels(body)));
  const missing=REQUIRED_KEYS.filter(k=>!fields[k]);
  const key=messageKey(config,message.id);
  return {ticketId:`OUTLOOK-TEST-${key.slice(0,20)}`,messageKey:key,receivedAt:message.receivedDateTime,subject:message.subject,status:missing.length?'Ελλιπές':'Νέο',...fields,missing:missing.join(', ')};
}
export function ticketRow(t) { return [t.ticketId,t.messageKey,t.receivedAt,t.subject,t.status,...FORM_FIELDS.map(f=>t[f.key]),t.missing].map(v=>String(v??'')); }
export function rowTicket(row) { return {ticketId:row[0],receivedAt:row[2],subject:row[3],status:row[4],...Object.fromEntries(FORM_FIELDS.map((f,i)=>[f.key,row[i+5]||''])),missing:row[5+FORM_FIELDS.length]||''}; }

// The caller holds a durable single-writer lock for this whole operation.
export async function importPilotMessages({config,since,list,readBody,knownKeys,append}) {
  const seen=new Set(await knownKeys()), result={created:0,duplicates:0,ignored:0,incomplete:0};
  for await (const msg of list()) {
    if (!isPilotMessage(config,msg,since)) {result.ignored++; continue;}
    const key=messageKey(config,msg.id);
    if (seen.has(key)) {result.duplicates++; continue;}
    const body=await readBody(msg);
    // Re-check the actual message returned by Graph, not only list metadata.
    if (!isPilotMessage(config,body,since) || body.id!==msg.id) {result.ignored++; continue;}
    const content=body.uniqueBody || body.body;
    if (content?.contentType?.toLowerCase()!=='text' || typeof content.content!=='string' || content.content.length>100000) throw new PilotError('unexpected_body',502);
    const ticket=buildPilotTicket(config,msg,content.content);
    await append(ticket); // Persist first, then remember it. An uncertain append is checked on the next run.
    seen.add(key); result.created++; if(ticket.status==='Ελλιπές') result.incomplete++;
  }
  return result;
}
