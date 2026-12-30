import { google } from 'googleapis';
import { getUserFromRequest } from './auth.js';
import { PilotError, pilotConfig, equal, seal, unseal, TEST_SPREADSHEET_TITLE, TEST_SCOPE, TICKET_HEADERS, ticketRow, rowTicket, importPilotMessages, reviewStatus, REVIEW_STATUS, NON_TICKET_STATUS } from './outlookPilotCore.mjs';

const STATE_TAB='OUTLOOK_CONNECTION_TEST', TICKET_TAB='OUTLOOK_TICKETS_TEST', LOCK_TAB='__OUTLOOK_PILOT_LOCK';
const STATE_RANGE=`${STATE_TAB}!A1`, TICKET_RANGE=`${TICKET_TAB}!A:P`;
const GRAPH='https://graph.microsoft.com/v1.0';
const GOOGLE_OPTIONS={timeout:15000,retry:false};

export { pilotConfig, PilotError };
export function requirePilotAdmin(req,config) {
  const user=getUserFromRequest(req);
  if (!user || user.role!=='admin' || String(user.username||'').toLowerCase()!==config.admin) throw new PilotError('unauthorized',403);
  return user.username.toLowerCase();
}
export function requireOrigin(req,config) { if(req.headers.origin!==config.origin) throw new PilotError('unauthorized',403); }
export function requireSyncSecret(req,config) { if(config.syncSecret.length<32 || !equal(req.headers['x-outlook-pilot-secret'],config.syncSecret)) throw new PilotError('unauthorized',401); }
export function noStore(res) { res.setHeader('Cache-Control','no-store'); res.setHeader('Referrer-Policy','no-referrer'); }
const ERROR_MESSAGES={invalid_decision:'Η απόφαση δεν είναι πλέον διαθέσιμη. Ανανεώστε τη λίστα.',disabled:'Η δοκιμή Outlook δεν είναι ενεργή.',configuration:'Λείπει η ρύθμιση του δοκιμαστικού περιβάλλοντος.',unauthorized:'Δεν επιτρέπεται η πρόσβαση.',invalid_state:'Η σύνδεση έληξε ή δεν ήταν έγκυρη. Ξαναδοκιμάστε.',wrong_sheet:'Η σύνδεση δεν επιτρέπεται σε άλλο υπολογιστικό φύλλο.',busy:'Υπάρχει ενεργός ή εκκρεμής συγχρονισμός. Δοκιμάστε αργότερα.',reconnect:'Η Microsoft απαιτεί νέα σύνδεση.',not_connected:'Συνδέστε πρώτα το Outlook.',graph_denied:'Η Microsoft δεν επέτρεψε την ανάγνωση του mailbox.',unexpected_body:'Δεν επιστράφηκε έγκυρο σώμα κειμένου.',graph_retry:'Το Outlook δεν είναι προσωρινά διαθέσιμο. Δοκιμάστε αργότερα.',too_many:'Πάρα πολλά δοκιμαστικά μηνύματα για μία εκτέλεση.',token_error:'Δεν ήταν δυνατή η σύνδεση με τη Microsoft.',storage_error:'Δεν ήταν δυνατή η πρόσβαση στο δοκιμαστικό φύλλο.'};
export function respondError(res,error) {
  const safe=error instanceof PilotError ? error : new PilotError('storage_error',503);
  // Never send or log provider error objects (they may include tokens or email contents).
  return res.status(safe.status).json({error:ERROR_MESSAGES[safe.code]||'Προσωρινό σφάλμα.',code:safe.code});
}

export class PilotSheet {
  constructor(config) {
    this.c=config;
    const credentials=JSON.parse(Buffer.from(process.env.GOOGLE_SERVICE_ACCOUNT_KEY,'base64').toString('utf8'));
    this.api=google.sheets({version:'v4',auth:new google.auth.GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/spreadsheets']})});
  }
  async metadata() {
    const {data}=await this.api.spreadsheets.get({spreadsheetId:this.c.sheet,fields:'properties(title),sheets(properties(sheetId,title))'},GOOGLE_OPTIONS);
    // Refuse to read or mutate any non-test spreadsheet, even if a production ID is misconfigured.
    if(data.properties?.title!==TEST_SPREADSHEET_TITLE || !data.sheets?.some(s=>s.properties?.title==='EMAIL_INBOX_TEST')) throw new PilotError('wrong_sheet',403);
    return data.sheets.map(s=>s.properties);
  }
  async withLock(fn) {
    const sheets=await this.metadata();
    if(sheets.some(s=>s.title===LOCK_TAB)) throw new PilotError('busy',409);
    let lockId;
    try {
      const {data}=await this.api.spreadsheets.batchUpdate({spreadsheetId:this.c.sheet,requestBody:{requests:[{addSheet:{properties:{title:LOCK_TAB,hidden:true,gridProperties:{rowCount:1,columnCount:1}}}}]}},GOOGLE_OPTIONS);
      lockId=data.replies?.[0]?.addSheet?.properties?.sheetId;
      if(!Number.isInteger(lockId)) throw new PilotError('busy',409);
    } catch { throw new PilotError('busy',409); }
    try {
      await this.ensureTabs();
      return await fn();
    } finally {
      // Delete only the sheet ID that this request created. Never remove another job's lock.
      // An interrupted process or ambiguous network outcome is intentionally fail-closed.
      await this.api.spreadsheets.batchUpdate({spreadsheetId:this.c.sheet,requestBody:{requests:[{deleteSheet:{sheetId:lockId}}]}},GOOGLE_OPTIONS);
    }
  }
  async ensureTabs() {
    const sheets=await this.metadata();
    const requests=[];
    for (const title of [STATE_TAB,TICKET_TAB]) if(!sheets.some(s=>s.title===title)) requests.push({addSheet:{properties:{title,gridProperties:{rowCount:1000,columnCount:Math.max(20,TICKET_HEADERS.length)}}}});
    if(requests.length) await this.api.spreadsheets.batchUpdate({spreadsheetId:this.c.sheet,requestBody:{requests}},GOOGLE_OPTIONS);
    const rows=await this.values(`${TICKET_TAB}!A1:P1`);
    if(!rows.length) await this.update(`${TICKET_TAB}!A1:P1`,[TICKET_HEADERS]);
    else if(JSON.stringify(rows[0])!==JSON.stringify(TICKET_HEADERS)) throw new PilotError('wrong_sheet',403);
  }
  async values(range) {
    const {data}=await this.api.spreadsheets.values.get({spreadsheetId:this.c.sheet,range,valueRenderOption:'UNFORMATTED_VALUE'},GOOGLE_OPTIONS);
    return data.values||[];
  }
  async update(range,values) { await this.api.spreadsheets.values.update({spreadsheetId:this.c.sheet,range,valueInputOption:'RAW',requestBody:{values}},GOOGLE_OPTIONS); }
  async state() { const [[encrypted] = []]=await this.values(STATE_RANGE); return encrypted ? unseal(this.c,'connection',encrypted) : null; }
  async saveState(state) { await this.update(STATE_RANGE,[[state?seal(this.c,'connection',state):'']]); }
  async rows() { const rows=await this.values(TICKET_RANGE); if(JSON.stringify(rows[0])!==JSON.stringify(TICKET_HEADERS)) throw new PilotError('wrong_sheet',403); return rows.slice(1).filter(r=>r[0]); }
  async knownKeys() { return (await this.rows()).map(row=>row[1]); }
  async append(ticket) { await this.api.spreadsheets.values.append({spreadsheetId:this.c.sheet,range:TICKET_RANGE,valueInputOption:'RAW',insertDataOption:'INSERT_ROWS',requestBody:{values:[ticketRow(ticket)]}},GOOGLE_OPTIONS); }
  async decide(ticketId,decision) {
    if(typeof ticketId!=='string'||!/^OUTLOOK-TEST-[0-9a-f]{20}$/.test(ticketId)) throw new PilotError('invalid_decision',400);
    return this.withLock(async()=>{
      // Keep original sheet row indices even with blank records.
      const rows=await this.values(TICKET_RANGE);
      if(JSON.stringify(rows[0])!==JSON.stringify(TICKET_HEADERS)) throw new PilotError('wrong_sheet',403);
      const matches=rows.map((row,index)=>({row,index})).filter(({row})=>row[0]===ticketId);
      if(matches.length!==1) throw new PilotError('invalid_decision',409);
      const {row,index}=matches[0];
      const next=reviewStatus(rowTicket(row),decision);
      await this.update(`${TICKET_TAB}!E${index+1}`,[[next]]);
      return {success:true,status:next};
    });
  }
  async status() {
    const sheets=await this.metadata();
    const state=sheets.some(s=>s.title===STATE_TAB)?await this.state():null;
    const all=sheets.some(s=>s.title===TICKET_TAB)?(await this.rows()).reverse().map(rowTicket):[];
    const queue=all.filter(t=>t.status===REVIEW_STATUS);
    const nonTickets=all.filter(t=>t.status===NON_TICKET_STATUS);
    const tickets=all.filter(t=>![REVIEW_STATUS,NON_TICKET_STATUS].includes(t.status)).slice(0,100);
    return {connected:!!state?.refreshToken,needsReconnect:!!state?.needsReconnect,connectedAt:state?.connectedAt||null,lastSync:state?.lastSync||null,lastResult:state?.lastResult||null,tickets,queue,nonTickets,busy:sheets.some(s=>s.title===LOCK_TAB)};
  }
}

export async function exchangeToken(c,params,fetcher=fetch) {
  let response;
  try { response=await fetcher(`https://login.microsoftonline.com/${c.tenant}/oauth2/v2.0/token`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:c.client,client_secret:c.secret,scope:TEST_SCOPE,...params}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)}); }
  catch { throw new PilotError('token_error',503); }
  let data; try {data=await response.json();} catch {throw new PilotError('token_error',503);}
  if(!response.ok) {
    if(['invalid_grant','interaction_required','consent_required','login_required'].includes(data.error)) throw new PilotError('reconnect',409);
    throw new PilotError('token_error',503);
  }
  if(typeof data.access_token!=='string' || typeof data.scope!=='string' || !data.scope.split(/\s+/).some(s=>s.toLowerCase().replace(/^https:\/\/graph\.microsoft\.com\//,'')==='mail.read.shared')) throw new PilotError('token_error',503);
  return {accessToken:data.access_token,refreshToken:typeof data.refresh_token==='string'?data.refresh_token:null};
}

export function graphClient(c,token,fetcher=fetch) {
  const base=`${GRAPH}/users/${encodeURIComponent(c.mailbox)}/mailFolders/inbox/messages`;
  const expectedPath=new URL(base).pathname.toLowerCase();
  async function get(url) {
    const u=new URL(url);
    // Pagination links are data. Never forward a bearer token elsewhere or to another mailbox/folder.
    const path=u.pathname.toLowerCase();
    if(u.origin!=='https://graph.microsoft.com' || (path!==expectedPath && !path.startsWith(`${expectedPath}/`))) throw new PilotError('graph_retry',502);
    let r; try { r=await fetcher(u,{headers:{Authorization:`Bearer ${token}`,Prefer:'IdType="ImmutableId", outlook.body-content-type="text"'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)}); } catch {throw new PilotError('graph_retry',503);}
    if(r.status===401) throw new PilotError('reconnect',409);
    if(r.status===403||r.status===404) throw new PilotError('graph_denied',403);
    if(!r.ok) throw new PilotError('graph_retry',503);
    try{return await r.json();}catch{throw new PilotError('graph_retry',502);}
  }
  return {
    async *list(since) {
      if(!Number.isFinite(Date.parse(since))) throw new PilotError('invalid_state');
      const params=new URLSearchParams({'$filter':`receivedDateTime ge ${new Date(since).toISOString()} and from/emailAddress/address eq '${c.sender.replace(/'/g, "''")}'`,'$select':'id,subject,from,receivedDateTime','$top':'25'});
      let url=`${base}?${params}`;
      for(let page=0;url;page++) {
        if(page>=8) throw new PilotError('too_many',409);
        const data=await get(url);
        if(!Array.isArray(data.value)) throw new PilotError('graph_retry',502);
        for(const m of data.value) yield m;
        url=data['@odata.nextLink']||null;
      }
    },
    readBody(message) {return get(`${base}/${encodeURIComponent(message.id)}?%24select=id,subject,from,receivedDateTime,uniqueBody`);},
  };
}

export async function runSync(config,{storage=new PilotSheet(config),exchange=exchangeToken,graph=graphClient,now=()=>new Date().toISOString()}={}) {
  return storage.withLock(async()=>{
    const state=await storage.state();
    if(!state?.refreshToken) throw new PilotError('not_connected',409);
    if(state.needsReconnect) throw new PilotError('reconnect',409);
    try {
      const tokens=await exchange(config,{grant_type:'refresh_token',refresh_token:state.refreshToken});
      state.refreshToken=tokens.refreshToken||state.refreshToken;
      // Persist the rotated refresh token before importing even a single message.
      await storage.saveState(state);
      const client=graph(config,tokens.accessToken);
      const result=await importPilotMessages({config,since:state.connectedAt,list:()=>client.list(state.connectedAt),readBody:m=>client.readBody(m),knownKeys:()=>storage.knownKeys(),append:t=>storage.append(t)});
      state.lastSync=now(); state.lastResult={ok:true,...result};
      await storage.saveState(state);
      return result;
    } catch(error) {
      const code=error instanceof PilotError?error.code:'storage_error';
      if(code==='reconnect') state.needsReconnect=true;
      state.lastResult={ok:false,code};
      await storage.saveState(state);
      throw error;
    }
  });
}
