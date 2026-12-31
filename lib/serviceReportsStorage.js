import { google } from 'googleapis';
import { createHash } from 'crypto';
import { reportSummary } from './serviceReportsCore.mjs';

const TITLE='ServiceReports';
const HEADER=['ID','Number','Date','Customer','Serial','Ticket','Technician','CreatedAt','JSON'];
function sheetsApi(){
  const key=JSON.parse(Buffer.from(process.env.GOOGLE_SERVICE_ACCOUNT_KEY,'base64').toString('utf8'));
  const auth=new google.auth.GoogleAuth({credentials:key,scopes:['https://www.googleapis.com/auth/spreadsheets']});
  return google.sheets({version:'v4',auth});
}
async function sheetId(sheets, spreadsheetId, create=false){
  const read=async()=>{const r=await sheets.spreadsheets.get({spreadsheetId,fields:'sheets(properties(sheetId,title))'});return r.data.sheets?.find(s=>s.properties?.title===TITLE)?.properties?.sheetId;};
  let id=await read();
  if(id!==undefined||!create)return id;
  // Create only in the explicitly configured independent reports workbook.
  try{
    await sheets.spreadsheets.batchUpdate({spreadsheetId,requestBody:{requests:[{addSheet:{properties:{title:TITLE,gridProperties:{frozenRowCount:1}}}}]}},{retry:false});
  }catch(e){if(await read()===undefined)throw e;}
  id=await read();
  if(id===undefined)throw new Error('Reports sheet unavailable');
  return id;
}
export async function listReports(spreadsheetId){
  const sheets=sheetsApi(),id=await sheetId(sheets,spreadsheetId);
  if(id===undefined)return [];
  const res=await sheets.spreadsheets.values.get({spreadsheetId,range:TITLE+'!A:H'});
  return (res.data.values||[]).filter(r=>r[0]&&r[0]!=='ID').map(r=>({id:r[0],number:r[1],date:r[2],customer:r[3],serial:r[4],ticketId:r[5],technician:r[6],createdAt:r[7]})).reverse();
}
async function findReport(sheets,spreadsheetId,reportId){
  // Read only the ID column, then the matching snapshot.
  const refs=await sheets.spreadsheets.values.get({spreadsheetId,range:TITLE+'!A:A'});
  const matches=(refs.data.values||[]).flatMap((r,i)=>r[0]===reportId?[i+1]:[]);
  if(matches.length>1)throw new Error('Ambiguous report ID');
  if(!matches.length)return null;
  const row=await sheets.spreadsheets.values.get({spreadsheetId,range:TITLE+'!I'+matches[0]});
  const report=JSON.parse(row.data.values?.[0]?.[0]||'null');
  if(!report||report.id!==reportId)throw new Error('Corrupt report');
  return report;
}
export async function getReport(spreadsheetId, reportId){
  const sheets=sheetsApi(),id=await sheetId(sheets,spreadsheetId);
  return id===undefined?null:findReport(sheets,spreadsheetId,reportId);
}
const submissionKey=r=>JSON.stringify([r.id,r.details,r.signatures,r.confirmed,r.createdBy]);
export async function saveReport(spreadsheetId, report){
  const sheets=sheetsApi(),id=await sheetId(sheets,spreadsheetId,true);
  // Fixed reservation for the idempotency key + append in a single atomic Sheets batch.
  const metadataId=(createHash('sha256').update('service-report:'+report.id).digest().readUInt32BE(0) % 2147483646)+1;
  const existing=await findReport(sheets,spreadsheetId,report.id);
  if(existing){if(submissionKey(existing)!==submissionKey(report)){const e=new Error('Το δελτίο έχει ήδη καταχωρηθεί με διαφορετικά στοιχεία.');e.status=409;throw e;}return existing;}
  const summary=reportSummary(report);
  const json=JSON.stringify(report);
  if(json.length>45000)throw new Error('Report too large');
  const row=[summary.id,summary.number,summary.date,summary.customer,summary.serial,summary.ticketId,summary.technician,summary.createdAt,json];
  const cells=values=>({values:values.map(value=>({userEnteredValue:{stringValue:String(value||'')}}))});
  // Write header only if missing. A concurrent write writes identical values.
  const header=await sheets.spreadsheets.values.get({spreadsheetId,range:TITLE+'!A1:I1'});
  if(!header.data.values?.[0]?.length)await sheets.spreadsheets.values.update({spreadsheetId,range:TITLE+'!A1:I1',valueInputOption:'RAW',requestBody:{values:[HEADER]}});
  else if(JSON.stringify(header.data.values[0])!==JSON.stringify(HEADER))throw new Error('Unexpected reports sheet schema');
  try{
    await sheets.spreadsheets.batchUpdate({spreadsheetId,requestBody:{requests:[
      {createDeveloperMetadata:{developerMetadata:{metadataId,metadataKey:'ServiceReport',metadataValue:report.id,location:{sheetId:id},visibility:'DOCUMENT'}}},
      {appendCells:{sheetId:id,rows:[cells(row)],fields:'userEnteredValue'}}
    ]}},{retry:false});
    return report;
  }catch(e){
    // If the server committed but the reply was lost, reconcile with the original ID.
    const committed=await findReport(sheets,spreadsheetId,report.id);
    if(committed&&submissionKey(committed)===submissionKey(report))return committed;
    if(committed){const conflict=new Error('Το δελτίο έχει ήδη καταχωρηθεί με διαφορετικά στοιχεία.');conflict.status=409;throw conflict;}
    throw e;
  }
}
