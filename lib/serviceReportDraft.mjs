import {emptyReport,fields,coverageOptions,locationOptions} from './serviceReportsCore.mjs';

// A single unsigned draft in the same browser tab, never a signed report or authentication data.
export const DRAFT_KEY='trackmate:unsigned-service-report:v1';
export const DRAFT_TTL_MS=12*60*60*1000;
const DRAFT_FIELDS=Object.fromEntries(Object.entries(fields).filter(([k])=>!['signerCustomer','signerTechnician'].includes(k)));
const PART_FIELDS={code:80,description:200,quantity:32,price:32,discount:32};
const MODES=['stored','test','demo'];
const safeString=(v,max)=>{
  if(v==null)return '';
  if((typeof v!=='string'&&typeof v!=='number')||String(v).length>max)throw new Error('Πολύ μεγάλο ή μη έγκυρο πεδίο στο πρόχειρο.');
  return String(v);
};
export function unsignedDraftDetails(input){
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Μη έγκυρο πρόχειρο.');
  const parts=input.parts??[];
  if(!Array.isArray(parts)||parts.length>25)throw new Error('Μέχρι 25 γραμμές στο πρόχειρο.');
  return {...Object.fromEntries(Object.entries(DRAFT_FIELDS).map(([k,max])=>[k,safeString(input[k],max)])),
    date:safeString(input.date,10),start:safeString(input.start,5),end:safeString(input.end,5),
    coverage:coverageOptions.includes(input.coverage)?input.coverage:coverageOptions[2],
    location:locationOptions.includes(input.location)?input.location:locationOptions[0],
    parts:parts.map(p=>{if(!p||typeof p!=='object'||Array.isArray(p))throw new Error('Μη έγκυρη γραμμή πρόχειρου.');
      return Object.fromEntries(Object.entries(PART_FIELDS).map(([k,max])=>[k,safeString(p[k],max)]));})};
}
export function saveUnsignedDraft(storage,owner,mode,input,now=Date.now()){
  if(!storage||typeof owner!=='string'||!owner||!MODES.includes(mode)||!Number.isFinite(now))throw new Error('Δεν είναι διαθέσιμη η προσωρινή αποθήκευση.');
  const entry={version:1,owner,mode,savedAt:now,details:unsignedDraftDetails(input)};
  storage.setItem(DRAFT_KEY,JSON.stringify(entry));
  return entry;
}
export function clearUnsignedDraft(storage){if(storage)storage.removeItem(DRAFT_KEY);}
export function readUnsignedDraft(storage,owner,now=Date.now()){
  if(!storage||typeof owner!=='string'||!owner)return null;
  const raw=storage.getItem(DRAFT_KEY);
  if(!raw)return null;
  try{
    const entry=JSON.parse(raw);
    if(entry?.version!==1||entry.owner!==owner||!MODES.includes(entry.mode)||!Number.isFinite(entry.savedAt)||entry.savedAt>now||now-entry.savedAt>=DRAFT_TTL_MS)throw new Error('Expired or mismatched draft');
    return {version:1,owner,mode:entry.mode,savedAt:entry.savedAt,details:unsignedDraftDetails(entry.details)};
  }catch{clearUnsignedDraft(storage);return null;}
}
export function restoreUnsignedDraft(entry,name=''){
  if(!entry)throw new Error('Δεν βρέθηκε πρόχειρο.');
  return {...emptyReport(name),...unsignedDraftDetails(entry.details),signerCustomer:'',signerTechnician:name};
}
export function fieldsFromTicket(ticket){
  return {ticketId:ticket?.ticketId||'',customer:ticket?.store||'',address:ticket?.address||'',contact:ticket?.contactName||'',phone:ticket?.contactPhone||'',serial:ticket?.serialNumber||'',product:ticket?.model||'',problem:ticket?.problem||ticket?.subject||'',signerCustomer:ticket?.contactName||''};
}
export function hasUnsignedChanges(form,name=''){
  const blank=emptyReport(name);
  // The date defaults to today; changes to date are meaningful as well.
  return JSON.stringify(unsignedDraftDetails(form))!==JSON.stringify(unsignedDraftDetails(blank));
}
