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
// Only the approved preview branch can run the short unattended pilot. A missing,
// invalid or expired deadline fails closed before touching Google or Microsoft.
export function requireScheduledPilot(headers, env=process.env, now=Date.now()) {
  const until=Date.parse(env.OUTLOOK_PILOT_AUTO_UNTIL || '');
  if(env.VERCEL_ENV!=='preview' || env.VERCEL_GIT_COMMIT_REF!=='outlook-email-pilot' ||
      !Number.isFinite(until) || !Number.isFinite(now) || until-now>86400000 || until<=now)
    throw new PilotError('disabled',404);
  const secret=env.CRON_SECRET || '';
  if(secret.length<32 || !equal(headers?.authorization,`Bearer ${secret}`)) throw new PilotError('unauthorized',401);
  return true;
}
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
function subjectText(value) {
  return typeof value==='string' && !/[\r\n]/.test(value) ? value.normalize('NFKC').replace(/[‐‑‒–—−]/g,'-').replace(/\s+/g,' ').trim() : '';
}
function isReplySubject(value) { return /^(?:(?:re|fw|fwd|απ|προωθ|απάντηση|προώθηση)\s*:)/iu.test(value); }
export function isCashDroSubject(value) { const s=subjectText(value); return !!s && !isReplySubject(s) && /^cashdro[\s-]+ticket(?:\s*-\s*.+)?$/i.test(s); }
// Explicit synthetic marker remains mandatory on the real shared mailbox during the pilot.
// The production workflow may classify free-form emails, but the pilot must not read live customer bodies.
export function isPilotSubject(value) {
  const s=subjectText(value);
  return !!s && !isReplySubject(s) && /(?:\[\s*test\s*\]|-\s*test$)/i.test(s);
}
export function isPilotMessage(config,message,since) {
  return isPilotSubject(message?.subject) && typeof message?.id==='string' && message.id.length>0 && message.id.length<2048 &&
    message.from?.emailAddress?.address?.toLowerCase()===config.sender && Number.isFinite(Date.parse(message.receivedDateTime)) && Date.parse(message.receivedDateTime)>=Date.parse(since);
}
export function messageKey(config,id) { return createHash('sha256').update(JSON.stringify([config.mailbox,id])).digest('hex'); }
// Keep original values and only normalize label spelling; do not guess names or serials.
const PILOT_ALIASES = {
  'υπευθυνος':'Ονοματεπώνυμο υπευθύνου', 'υπευθυνος επικοινωνιας':'Ονοματεπώνυμο υπευθύνου', 'υπευθυνος καταστηματος':'Ονοματεπώνυμο υπευθύνου',
  'contact':'Ονοματεπώνυμο υπευθύνου', 'contact name':'Ονοματεπώνυμο υπευθύνου', 'manager':'Ονοματεπώνυμο υπευθύνου',
  'store':'Κατάστημα', 'shop':'Κατάστημα', 'location':'Κατάστημα', 'σημειο':'Κατάστημα',
  'address':'Διεύθυνση', 'οδος':'Διεύθυνση', 'zip':'ΤΚ', 'postcode':'ΤΚ', 'postal code':'ΤΚ',
  'phone':'Τηλέφωνο', 'tel':'Τηλέφωνο', 'mobile':'Τηλέφωνο', 'κινητο':'Τηλέφωνο', 'τηλεφωνο μου':'Τηλέφωνο',
  'issue':'Πρόβλημα', 'problem':'Πρόβλημα', 'βλαβη':'Πρόβλημα', 'σφαλμα':'Πρόβλημα', 'error':'Πρόβλημα',
  's n':'Σειριακός αριθμός', 'sn':'Σειριακός αριθμός', 'serial no':'Σειριακός αριθμός', 'serial number':'Σειριακός αριθμός', 'αριθμος μηχανηματος':'Σειριακός αριθμός',
};
function labelText(s) { return s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ς/g,'σ').replace(/[./]+/g,' ').replace(/\s+/g,' ').trim(); }
const LABEL_ALIASES=new Map(Object.entries(PILOT_ALIASES).map(([k,v])=>[labelText(k),v]));
function stripSignature(body,senderName='') {
  const lines=cleanEmailBody(body).split('\n'), out=[];
  const name=typeof senderName==='string'?labelText(senderName):'';
  const nameParts=s=>s.replace(/[,;]/g,' ').split(/\s+/).filter(Boolean).sort().join(' ');
  const comparableName=nameParts(name);
  for(let i=0;i<lines.length;i++) {
    const line=lines[i], label=labelText(line);
    if(/^(?:--+|__+|με (?:εκτιμηση|τιμη|φιλικουσ χαιρετισμουσ)|ευχαριστω|ευχαριστουμε|φιλικα|χαιρετισμουσ|regards|best regards|kind regards|thanks|thank you|sent from)(?:[\s,.!]|$)/u.test(label)) break;
    if(/^(?:(?:test )?signature|υπογραφη)$/.test(label)) break;
    // Outlook can generate a footer with no sign-off. A standalone matching
    // From display name after the request, followed by contact/footer details,
    // is a strong boundary; a name mentioned inside the request is not.
    const tail=lines.slice(i+1,i+15), nonblank=tail.filter(x=>x.trim());
    const contact=tail.some(x=>/^(?:phone|tel|mobile|fax|τηλεφωνο|κινητο|τηλ|email)\s*[:：]/iu.test(labelText(x)));
    const web=tail.some(x=>/(?:https?:\/\/|www\.)/iu.test(x));
    const signatureImage=nonblank.some(x=>/^\s*\[signatureimage\]\s*$/iu.test(x));
    const matchesName=comparableName.length>=3 && nameParts(label)===comparableName;
    // Some Outlook display names are reversed or use initials. For the
    // unlabelled corporate footer require independent, strong evidence:
    // a name-like line, role, contact, website and explicit signature image.
    const shortName=/^[\p{L}][\p{L}'’.-]*(?:\s+[\p{L}][\p{L}'’.-]*){1,4}$/u.test(line.trim());
    const role=/^(?:it support|technical support|customer (?:support|service)|support (?:engineer|specialist|team)|τεχνικη υποστηριξη|τεχνικοσ υποστηριξησ)$/u.test(labelText(nonblank[0]||''));
    if(out.some(x=>x.trim()) && !lines[i-1]?.trim() &&
      ((matchesName && (contact||web||signatureImage)) ||
        (shortName && role && contact && web && signatureImage))) break;
    out.push(line);
  }
  return out.join('\n').trim();
}
function adaptLabels(body) {
  return body.split('\n').map(line=> {
    const cleaned=line.replace(/^\s*\|\s*([^|:]{1,60})\s*\|\s*(.+?)\s*\|?\s*$/,'$1: $2')
      .replace(/^\s*([^\t|:]{1,60})\s*(?:\t+|\|)\s*(.+?)\s*\|?\s*$/,'$1: $2');
    const m=cleaned.match(/^\s*([^:：=]{1,60}?)\s*(?:[:：=]|\s+-\s+|\s+(?:είναι|ειναι|ΕΙΝΑΙ|ΕΊΝΑΙ|is)\s*:?\s*)\s*(.*)$/iu);
    if(m){const key=LABEL_ALIASES.get(labelText(m[1]))||m[1];return `${key}: ${m[2]}`;}
    return LABEL_ALIASES.get(labelText(cleaned))||cleaned;
  }).join('\n');
}
function extractPilotFields(body,senderName) {
  const cleaned=stripSignature(body,senderName), explicit=parseForm(adaptLabels(cleaned));
  // Recognize a single unambiguous inline phone/serial marker in conversational text.
  // Do not infer identity, store, or addresses from signatures or unrelated numbers.
  const hints={contactPhone:/\b(?:phone|mobile|tel)\s*(?:is|[:=])?\s*(\+?[0-9][0-9 ()-]{8,20}[0-9])(?=$|[\s,.;])/iu,
    serialNumber:/(?:\bserial(?:\s+(?:number|no\.?))?|\bs\s*\/\s*n)\s*(?:is|[:=])?\s*([A-Z0-9][A-Z0-9-]{3,39})(?=$|[\s,.;])/iu};
  const greekHints={contactPhone:/(?:τηλ[έε]φων[όο]|κινητ[όο])(?:\s+(?:μου|μας|επικοινων[ίι]ας))?\s*(?:ε[ίι]ναι|[:=])?\s*(\+?[0-9][0-9 ()-]{8,20}[0-9])(?=$|[\s,.;])/iu,
    serialNumber:/(?:σειριακ[όο][σς](?:\s+αριθμ[όο][σς])?)\s*(?:ε[ίι]ναι|[:=])?\s*([A-Z0-9][A-Z0-9-]{3,39})(?=$|[\s,.;])/iu};
  for(const key of Object.keys(hints)) {
    const values=[explicit[key], ...[hints[key],greekHints[key]].flatMap(re=>
      [...cleaned.matchAll(new RegExp(re.source,re.flags+'g'))].map(m=>m[1]))].filter(Boolean).map(s=>s.trim());
    const valid=values.map(v=>normalizeEmailFields({[key]:v})[key]).filter(Boolean);
    const identity=v=>key==='contactPhone'?v.replace(/\D/g,''):v.toUpperCase();
    // Never silently choose between two plausible but conflicting values.
    explicit[key]=new Set(valid.map(identity)).size===1?valid[0]:'';
  }
  // A free-form report stays actionable even if none of its labels are recognized.
  // Preserve a bounded, signature-stripped description; keep every unknown required field empty.
  if(!explicit.problem && cleaned.length>=5) explicit.problem=cleaned.slice(0,800);
  return normalizeEmailFields(explicit);
}
// Conservative, accent/case-insensitive classification for synthetic messages.
// Recognize clear reports and clear business correspondence; keep everything else
// in a review queue. Never let a keyword alone silently discard an email.
export const REVIEW_STATUS='Προς έλεγχο', NON_TICKET_STATUS='Δεν είναι ticket';
export function classifyPilotEmail(subject,body,senderName) {
  const cleanSubject=labelText(subjectText(subject).replace(/\[\s*test\s*\]|-\s*test$/gi,''));
  const cleanBody=labelText(stripSignature(body,senderName));
  const text=cleanSubject+' '+cleanBody;
  const device=/(?:cash\s*dro|μηχανημα|ταμει|κερματο|χαρτονομισμα|ρεστα|συσκευη|machine|banknote|cash recycler|coin)/u.test(text);
  const fault=/(?:δεν\s+(?:λειτουργ|δουλευ|δεχ|διν|αναγνωριζ|ανοιγ|κλειν|επιστρεφ|εκδιδ|εκτυπων|παιρν)|δε\s+(?:δουλευ|λειτουργ|δεχ|διν)|χαλασ|βλαβ|σφαλμα|κολλησ|κολλα|μπλοκαρ|κρατα(?:ει|νε)?\s+(?:τα\s+)?(?:χαρτονομισμα|κερμα)|βγαζει\s+(?:error|μηνυμα)|error|not\s+working|does(?:\s+not|n't)\s+(?:work|accept|dispense|open)|broken|jammed|malfunction)/u.test(text);
  // Natural cash-dispensing/acceptance reports, without matching 'does not show an error'.
  const cashFault=/(?:δε(?:ν)?\s+(?:(?:μπορει|μπορουμε)\s+να\s+)?(?:βγαζ|βγαλ|βγαλει|δωσ|δωσει|παραδιδ|αποδιδ|επιστρεψ|διανεμ|τροφοδοτ|αποδεχ|παραλαβ|καταμετρ|μετρησ)[\p{L}]*\s+(?:(?:καθολου|πλεον|σωστα|τα|τις|το|ολα)\s+){0,4}(?:χαρτονομισμα|κερμα|ρεστα|μετρητα|χρηματα|αποδειξ)|(?:σταματησε|επαψε)\s+να\s+(?:λειτουργ|δουλευ|διν|δεχ)|(?:αρνειται|αδυνατει)\s+να\s+(?:δεχ|δωσ|βγαλ|επιστρεψ)|(?:cannot|can not|can't|will not|won't|does not|doesn't)\s+(?:dispense|accept|return|release)\s+(?:the\s+)?(?:cash|banknotes?|coins?|change|notes?))/u.test(text);
  const report=/(?:προβλημα|βλαβη|σφαλμα|issue|problem|fault)\s*[:=]/u.test(cleanBody);
  const requestedTicket=isCashDroSubject(subjectText(subject).replace(/\[\s*test\s*\]|-\s*test$/gi,'').trim());
  const adminIntent=/(?:τιμολογι|προσφορ|παραγγελι|εξοφλησ|πληρωμ|invoice|quotation|quote|purchase order|payment|receipt)/u.test(text);
  const adminAction=/(?:στελν|στειλ|αποστελλ|αποστειλ|επισυναπτ|επισυναψ|συνημμ|παρακαλω|ενημερωσ|επιβεβαιωσ|αποστολ|ακολουθει|attached|send|please|enclosed|confirm)/u.test(text);
  const resolution=/(?:διορθωθηκε|λυθηκε|αποκατασταθηκε|λειτουργει\s+κανονικα|δεν\s+υπαρχει\s+(?:προβλημα|βλαβη)|resolved|fixed|no\s+(?:issue|fault)|working again|works fine)/u.test(text);
  const uncertain=/(?:ισωσ|πιθανωσ|μηπωσ|δεν\s+ξερω|δεν\s+ειμαι\s+σιγουρ|maybe|might|not sure)/u.test(text);
  if(!cleanBody || resolution || uncertain || (adminIntent && (fault||cashFault||report||requestedTicket))) return 'review';
  if(((fault||cashFault)&&(device||report||requestedTicket))||(report&&device)||(requestedTicket&&(fault||cashFault||report))) return 'ticket';
  if(adminIntent&&adminAction&&!fault&&!cashFault&&!report&&!requestedTicket&&!device) return 'non_ticket';
  return 'review';
}
export function reviewStatus(ticket,decision) {
  if(![REVIEW_STATUS,NON_TICKET_STATUS].includes(ticket.status)) throw new PilotError('invalid_decision',409);
  if(decision==='ticket') return REQUIRED_KEYS.some(k=>!ticket[k])?'Ελλιπές':'Νέο';
  if(decision==='non_ticket') return NON_TICKET_STATUS;
  if(decision==='review') return REVIEW_STATUS;
  throw new PilotError('invalid_decision',400);
}
export function buildPilotTicket(config,message,body) {
  const fields=extractPilotFields(body,message.from?.emailAddress?.name);
  const missing=REQUIRED_KEYS.filter(k=>!fields[k]);
  const key=messageKey(config,message.id);
  return {ticketId:`OUTLOOK-TEST-${key.slice(0,20)}`,messageKey:key,receivedAt:message.receivedDateTime,subject:message.subject,status:missing.length?'Ελλιπές':'Νέο',...fields,missing:missing.join(', ')};
}
export function ticketRow(t) { return [t.ticketId,t.messageKey,t.receivedAt,t.subject,t.status,...FORM_FIELDS.map(f=>t[f.key]),t.missing].map(v=>String(v??'')); }
export function rowTicket(row) { return {ticketId:row[0],receivedAt:row[2],subject:row[3],status:row[4],...Object.fromEntries(FORM_FIELDS.map((f,i)=>[f.key,row[i+5]||''])),missing:row[5+FORM_FIELDS.length]||''}; }

// The caller holds a durable single-writer lock for this whole operation.
export async function importPilotMessages({config,since,list,readBody,knownKeys,append}) {
  const seen=new Set(await knownKeys()), result={created:0,duplicates:0,ignored:0,incomplete:0,review:0,nonTicket:0,ignoredReasons:{unmarked:0,reply:0,scope:0}};
  const ignore=reason=>{result.ignored++;result.ignoredReasons[reason]++;};
  for await (const msg of list()) {
    if (!isPilotMessage(config,msg,since)) {
      const subject=subjectText(msg?.subject);
      ignore(isReplySubject(subject)?'reply':!isPilotSubject(subject)?'unmarked':'scope');continue;
    }
    const key=messageKey(config,msg.id);
    if (seen.has(key)) {result.duplicates++; continue;}
    const body=await readBody(msg);
    // Re-check the actual message returned by Graph, not only list metadata.
    if (!isPilotMessage(config,body,since) || body.id!==msg.id) {ignore('scope');continue;}
    const content=body.uniqueBody || body.body;
    if (content?.contentType?.toLowerCase()!=='text' || typeof content.content!=='string' || content.content.length>100000) throw new PilotError('unexpected_body',502);
    const ticket=buildPilotTicket(config,body,content.content);
    const classification=classifyPilotEmail(body.subject,content.content,body.from?.emailAddress?.name);
    if(classification==='review') ticket.status=REVIEW_STATUS;
    if(classification==='non_ticket') ticket.status=NON_TICKET_STATUS;
    await append(ticket); // Persist every scoped message, including non-tickets and uncertain cases.
    seen.add(key);
    if(classification==='review') result.review++;
    else if(classification==='non_ticket') result.nonTicket++;
    else {result.created++; if(ticket.status==='Ελλιπές') result.incomplete++;}
  }
  return result;
}
