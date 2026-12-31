import {google} from 'googleapis';
import {getUserFromRequest} from './auth.js';
import {findTicketByThread,createTicket} from './sheets.js';
import {PilotError,seal,unseal} from './outlookPilotCore.mjs';
import {exchangeToken,noStore} from './outlookPilot.js';
import {liveConfig,connectionState,collectPage,processQueue,promoteRecord,STATES} from './outlookIntakeCore.mjs';

export {liveConfig,noStore,PilotError};
export const LIVE_COOKIE='trackmate_outlook_live';
const STATE='OUTLOOK_LIVE_STATE',QUEUE='OUTLOOK_LIVE_QUEUE',LOCK='__OUTLOOK_LIVE_LOCK';
const HEAD=['MessageKey','RecordV1'];
const OPT={timeout:8000,retry:false};
export function requireLiveAdmin(req,c){
  const u=getUserFromRequest(req);
  if(!u||u.role!=='admin'||String(u.username||'').toLowerCase()!==c.admin)throw new PilotError('unauthorized',403);
  return u.username.toLowerCase();
}
export function requireLiveOrigin(req,c){if(req.headers.origin!==c.origin)throw new PilotError('unauthorized',403);}
export function liveError(res,e){
  const safe=e instanceof PilotError?e:new PilotError('storage_error',503);
  return res.status(safe.status).json({error:'Η ενέργεια δεν ολοκληρώθηκε.',code:safe.code});
}
export class IntakeStore {
  constructor(c){
    this.c=c;
    const credentials=JSON.parse(Buffer.from(process.env.OUTLOOK_LIVE_STORAGE_CREDENTIALS,'base64').toString('utf8'));
    this.api=google.sheets({version:'v4',auth:new google.auth.GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/spreadsheets']})});
  }
  async metadata(){
    const {data}=await this.api.spreadsheets.get({spreadsheetId:this.c.sheet,fields:'properties(title),sheets(properties(sheetId,title))'},OPT);
    if(data.properties?.title!==this.c.title || data.sheets?.some(s=>['Tickets','EMAIL_INBOX_TEST','OUTLOOK_TICKETS_TEST','OUTLOOK_CONNECTION_TEST'].includes(s.properties?.title)))throw new PilotError('wrong_sheet',403);
    return data.sheets.map(s=>s.properties);
  }
  async batch(requests){return this.api.spreadsheets.batchUpdate({spreadsheetId:this.c.sheet,requestBody:{requests}},OPT);}
  async values(range){const {data}=await this.api.spreadsheets.values.get({spreadsheetId:this.c.sheet,range,valueRenderOption:'UNFORMATTED_VALUE'},OPT);return data.values||[];}
  async write(range,values){await this.api.spreadsheets.values.update({spreadsheetId:this.c.sheet,range,valueInputOption:'RAW',requestBody:{values}},OPT);}
  async withLock(fn){
    const sheets=await this.metadata();
    if(sheets.some(s=>s.title===LOCK))throw new PilotError('busy',409);
    let lockId;
    try{const {data}=await this.batch([{addSheet:{properties:{title:LOCK,hidden:true,gridProperties:{rowCount:1,columnCount:1}}}}]);lockId=data.replies?.[0]?.addSheet?.properties?.sheetId;if(!Number.isInteger(lockId))throw Error();}
    catch{throw new PilotError('busy',409);}
    try{
      const meta=await this.metadata(), requests=[];
      for(const title of [STATE,QUEUE])if(!meta.some(s=>s.title===title))requests.push({addSheet:{properties:{title,gridProperties:{rowCount:1000,columnCount:4},hidden:title===STATE}}});
      if(requests.length)await this.batch(requests);
      const head=await this.values(QUEUE+'!A1:B1');
      if(!head.length)await this.write(QUEUE+'!A1:B1',[HEAD]);
      else if(JSON.stringify(head[0])!==JSON.stringify(HEAD))throw new PilotError('wrong_sheet',403);
      return await fn();
    }finally{await this.batch([{deleteSheet:{sheetId:lockId}}]);}
  }
  async state(){const [[v]=[]]=await this.values(STATE+'!A1');return v?unseal(this.c,'live-state',v):null;}
  async saveState(s){await this.write(STATE+'!A1',[[seal(this.c,'live-state',s)]]);}
  async indexedRows(){
    const values=await this.values(QUEUE+'!A:B');
    if(JSON.stringify(values[0])!==JSON.stringify(HEAD))throw new PilotError('wrong_sheet',403);
    const seen=new Set(),out=[];
    for(const [i,row] of values.slice(1).entries()){
      if(!row[0]&&!row[1])continue;
      let record;try{record=JSON.parse(row[1]);}catch{throw new PilotError('storage_error',503);}
      if(typeof record?.key!=='string'||!/^[a-f0-9]{64}$/.test(record.key)||record.key!==row[0]||seen.has(record.key))throw new PilotError('storage_error',503);
      seen.add(record.key);out.push({index:i+2,record});
    }
    return out;
  }
  async rows(){return (await this.indexedRows()).map(r=>r.record);}
  async append(records){
    // RAW inputs protect values beginning '=' from spreadsheet formula execution.
    await this.api.spreadsheets.values.append({spreadsheetId:this.c.sheet,range:QUEUE+'!A:B',valueInputOption:'RAW',insertDataOption:'INSERT_ROWS',requestBody:{values:records.map(r=>[r.key,JSON.stringify(r)])}},OPT);
  }
  async update(r){
    const match=(await this.indexedRows()).find(x=>x.record.key===r.key);
    if(!match)throw new PilotError('storage_error',503);
    await this.write(QUEUE+'!A'+match.index+':B'+match.index,[[r.key,JSON.stringify(r)]]);
  }
  async status({summary=false}={}){
    const sheets=await this.metadata();
    const rows=sheets.some(s=>s.title===QUEUE)?await this.rows():[];
    const counts={};for(const r of rows)counts[r.state]=(counts[r.state]||0)+1;
    if(summary)return {counts};
    const state=sheets.some(s=>s.title===STATE)?await this.state():null;
    // Do not return immutable Graph IDs, cursor links, raw credentials or unrelated email bodies.
    const newest=rows.slice().reverse();
    const visible=[
      ...newest.filter(r=>[STATES.review,STATES.ready,STATES.pending].includes(r.state)).slice(0,200),
      ...newest.filter(r=>[STATES.created,STATES.nonTicket,STATES.linked].includes(r.state)).slice(0,200),
    ].map(({key,subject,from,receivedAt,state,reason,fields,ticketId,attempts})=>({key,subject,from,receivedAt,state,reason,fields,ticketId,attempts}));
    return {connected:!!state?.refreshToken,needsReconnect:!!state?.needsReconnect,connectedAt:state?.connectedAt,lastSync:state?.lastSync,lastResult:state?.lastResult,cursor:state?.cursor,busy:sheets.some(s=>s.title===LOCK),autoCreate:this.c.autoCreate,writeEnabled:this.c.writeEnabled,counts,records:visible};
  }
}
export function intakeGraph(c,token,fetcher=fetch){
  const base='https://graph.microsoft.com/v1.0/users/'+encodeURIComponent(c.mailbox)+'/mailFolders/inbox/messages';
  const basePath=new URL(base).pathname;
  const select='id,subject,from,receivedDateTime,conversationId';
  async function get(url,detail=false){
    const u=new URL(url);
    const path=u.pathname.toLowerCase(), expected=basePath.toLowerCase();
    if(u.origin!=='https://graph.microsoft.com'||u.username||u.password||u.hash||
      (!detail && path!==expected)||(detail&&!path.startsWith(expected+'/')))throw new PilotError('graph_retry',502);
    let response;
    try{response=await fetcher(u,{headers:{Authorization:'Bearer '+token,Prefer:'IdType="ImmutableId", outlook.body-content-type="text"'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});}
    catch{throw new PilotError('graph_retry',503);}
    if(response.status===401)throw new PilotError('reconnect',409);
    if(detail&&response.status===404)throw new PilotError('message_unavailable',404);
    if(response.status===403||response.status===404)throw new PilotError('graph_denied',403);
    if(!detail&&[400,410].includes(response.status))throw new PilotError('cursor_invalid',409);
    if(response.status===429||response.status===503){
      const error=new PilotError('graph_retry',503), value=response.headers.get('retry-after');
      if(value){const seconds=Number(value);error.retryAfterMs=Number.isFinite(seconds)?Math.max(1000,seconds*1000):Math.max(1000,Date.parse(value)-Date.now());}
      throw error;
    }
    if(!response.ok)throw new PilotError('graph_retry',503);
    try{return await response.json();}catch{throw new PilotError('graph_retry',502);}
  }
  return {
    async page(scan){
      const q=new URLSearchParams({'$filter':'receivedDateTime ge '+scan.from+' and receivedDateTime lt '+scan.to,'$orderby':'receivedDateTime asc','$select':select,'$top':'25'});
      const data=await get(scan.next||base+'?'+q);
      let next=data['@odata.nextLink']||null;
      if(next){const u=new URL(next);if(u.origin!=='https://graph.microsoft.com'||u.pathname.toLowerCase()!==basePath.toLowerCase()||u.username||u.password||u.hash)throw new PilotError('graph_retry',502);}
      return {messages:data.value,next};
    },
    readBody(r){return get(base+'/'+encodeURIComponent(r.id)+'?'+new URLSearchParams({'$select':select+',uniqueBody'}),true);}
  };
}
const ticketAdapter={find:findTicketByThread,create:createTicket};
export async function connectLive(c,code,verifier,{storage=new IntakeStore(c),exchange=exchangeToken,now=()=>new Date().toISOString()}={}){
  return storage.withLock(async()=>{
    const old=await storage.state();
    const tokens=await exchange(c,{grant_type:'authorization_code',code,code_verifier:verifier,redirect_uri:c.redirect});
    await storage.saveState(connectionState(old,tokens.refreshToken,now()));
  });
}
export async function syncLive(c,{storage=new IntakeStore(c),exchange=exchangeToken,graph=intakeGraph,tickets=ticketAdapter,now=()=>new Date().toISOString(),clock=Date.now}={}){
  const deadline=clock()+35000;
  return storage.withLock(async()=>{
    const state=await storage.state();
    if(!state?.refreshToken)throw new PilotError('not_connected',409);
    if(state.needsReconnect)throw new PilotError('reconnect',409);
    if(state.retryNotBefore&&Date.parse(state.retryNotBefore)>clock())throw new PilotError('graph_retry',503);
    try{
      const pair=await exchange(c,{grant_type:'refresh_token',refresh_token:state.refreshToken});
      state.refreshToken=pair.refreshToken||state.refreshToken;await storage.saveState(state);
      const client=graph(c,pair.accessToken);
      let page;
      try{page=await collectPage({config:c,state,storage,client,now:now()});}
      catch(e){
        if(e?.code==='cursor_invalid'&&state.scan?.next){state.scan={...state.scan,next:null};await storage.saveState(state);}
        throw e;
      }
      const result=await processQueue({config:c,storage,client,tickets,limit:8,canContinue:()=>clock()<deadline});
      state.lastSync=now();state.lastResult={ok:true,queued:page.added,...result};state.retryNotBefore=null;
      await storage.saveState(state);return state.lastResult;
    }catch(e){
      const code=e instanceof PilotError?e.code:'storage_error';
      if(code==='reconnect')state.needsReconnect=true;
      if(Number.isFinite(e.retryAfterMs))state.retryNotBefore=new Date(clock()+e.retryAfterMs).toISOString();
      state.lastResult={ok:false,code};await storage.saveState(state);throw e;
    }
  });
}
export async function decideLive(c,key,decision,{storage=new IntakeStore(c),tickets=ticketAdapter}={}){
  if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))throw new PilotError('invalid_decision',400);
  return storage.withLock(async()=>{
    const r=(await storage.rows()).find(x=>x.key===key);
    if(!r||![STATES.review,STATES.ready,STATES.nonTicket].includes(r.state))throw new PilotError('invalid_decision',409);
    if(decision==='retry'){await storage.update({...r,state:STATES.pending,attempts:0,reason:'manual_retry'});return {success:true};}
    if(decision==='non_ticket'){await storage.update({...r,state:STATES.nonTicket,reason:'manual_decision'});return {success:true};}
    if(decision==='link'){
      const old=await tickets.find(r.threadId);
      if(!old||old.from?.toLowerCase()!==r.from)throw new PilotError('invalid_decision',409);
      await storage.update({...r,state:STATES.linked,ticketId:old.ticketId,reason:'manual_link'});return {success:true};
    }
    if(decision==='ticket'){
      if(!c.writeEnabled)throw new PilotError('disabled',409);
      if(r.reason==='reply_or_forward')throw new PilotError('invalid_decision',409);
      if(!r.fields?.problem)throw new PilotError('invalid_decision',409);
      return {success:true,record:await promoteRecord(r,storage,tickets)};
    }
    throw new PilotError('invalid_decision',400);
  });
}
