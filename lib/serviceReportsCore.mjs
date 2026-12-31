export const coverageOptions = ['Συμβόλαιο συντήρησης', 'Εγγύηση', 'Νέα εργασία'];
export const locationOptions = ['Έδρα πελάτη', 'Εργαστήριο'];
export const POINT_LIMIT = 1000;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export const validReportId = id => typeof id === 'string' && UUID.test(id);
export function reportNumber(id, date) {
  return 'DT-' + date.replace(/-/g, '') + '-' + id.replace(/-/g, '').slice(0,16).toUpperCase();
}
export const fields = {
  customer: 200, address: 300, contact: 180, phone: 80, product: 180, serial: 120,
  registry: 120, problem: 3000, technician: 180, work: 4000, remarks: 3000,
  shipment: 180, ticketId: 80, signerCustomer: 180, signerTechnician: 180,
};
export function emptyReport(name = '') {
  return { ...Object.fromEntries(Object.keys(fields).map(k=>[k,''])), technician:name, signerTechnician:name,
    date: new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Athens',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),
    coverage:'Νέα εργασία', location:'Έδρα πελάτη', start:'', end:'', parts:[] };
}
const txt = (v, max) => {
  if(v == null) return '';
  if(typeof v !== 'string' || v.length > max) throw new Error('Μη έγκυρο ή πολύ μεγάλο πεδίο.');
  return v.trim();
};
function dateValid(v) {
  if(typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
const timeValid = v=>typeof v==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function numberField(v, max, empty=false) {
  if(empty&&(v===''||v==null))return null;
  if((typeof v!=='number' && typeof v!=='string') || String(v).trim()==='')throw new Error('Λάθος αριθμός ανταλλακτικού.');
  const n=Number(String(v).replace(',','.'));
  if(!Number.isFinite(n)||n<0||n>max)throw new Error('Μη έγκυρη ποσότητα, τιμή ή έκπτωση.');
  return Math.round(n*100)/100;
}
export function normalizeDetails(input) {
  if(!input || typeof input!=='object' || Array.isArray(input))throw new Error('Λείπουν τα στοιχεία δελτίου.');
  const details=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,txt(input[k],v)]));
  for (const [k,label] of [['customer','Πελάτης'],['product','Είδος προϊόντος'],['problem','Πρόβλημα'],['technician','Τεχνικός'],['work','Εργασίες']]) {
    if(!details[k])throw new Error('Συμπλήρωσε: '+label+'.');
  }
  if(!coverageOptions.includes(input.coverage)||!locationOptions.includes(input.location))throw new Error('Επίλεξε κάλυψη και τόπο εργασίας.');
  if(!dateValid(input.date)||!timeValid(input.start)||!timeValid(input.end)||input.end<input.start)throw new Error('Έλεγξε ημερομηνία και ώρες (λήξη μετά την έναρξη).');
  if(!Array.isArray(input.parts)||input.parts.length>25)throw new Error('Μέχρι 25 γραμμές ανταλλακτικών/υπηρεσιών ανά δελτίο.');
  const parts=input.parts.map(p=>{
    if(!p||typeof p!=='object')throw new Error('Μη έγκυρο ανταλλακτικό.');
    const code=txt(p.code,80), description=txt(p.description,200);
    if(!description)throw new Error('Συμπλήρωσε την περιγραφή κάθε ανταλλακτικού ή υπηρεσίας.');
    const quantity=numberField(p.quantity,10000), price=numberField(p.price,1000000,true), discount=numberField(p.discount||0,100);
    if(quantity<=0)throw new Error('Η ποσότητα πρέπει να είναι πάνω από μηδέν.');
    const value=price===null?null:Math.round(quantity*price*100)/100;
    return {code,description,quantity,price,discount,value,total:value===null?null:Math.round(value*(100-discount))/100};
  });
  return {...details,coverage:input.coverage,location:input.location,date:input.date,start:input.start,end:input.end,parts};
}
export function normalizeSignature(strokes) {
  if(!Array.isArray(strokes)||strokes.length<1||strokes.length>50)throw new Error('Απαιτούνται και οι δύο υπογραφές.');
  let count=0,length=0;
  const signature=strokes.map(stroke=>{
    if(!Array.isArray(stroke)||stroke.length<1)throw new Error('Μη έγκυρη υπογραφή.');
    return stroke.map((p,i)=>{
      if(++count>POINT_LIMIT||!Array.isArray(p)||p.length!==2||!p.every(Number.isInteger)||p[0]<0||p[0]>600||p[1]<0||p[1]>200)throw new Error('Μη έγκυρη ή πολύ μεγάλη υπογραφή.');
      if(i)length+=Math.hypot(p[0]-stroke[i-1][0],p[1]-stroke[i-1][1]);
      return [p[0],p[1]];
    });
  });
  if(length<15)throw new Error('Η υπογραφή πρέπει να σχεδιαστεί στην οθόνη.');
  return signature;
}
export function normalizeSubmission(input) {
  if(!validReportId(input?.id))throw new Error('Μη έγκυρο αναγνωριστικό δελτίου.');
  const details=normalizeDetails(input.details);
  if(!details.signerCustomer||!details.signerTechnician||input.confirmed!==true)throw new Error('Χρειάζονται ονόματα υπογραφόντων και επιβεβαίωση του τελικού δελτίου.');
  return {id:input.id.toLowerCase(),details,signatures:{technician:normalizeSignature(input.signatures?.technician),customer:normalizeSignature(input.signatures?.customer)},confirmed:true};
}
export function createSnapshot(input, user, now = new Date().toISOString()) {
  const clean=normalizeSubmission(input);
  return {...clean,number:reportNumber(clean.id,clean.details.date),createdAt:now,createdBy:user.username||'',createdByName:user.fullName||user.username||'',version:1};
}
export const reportSummary = r=>({id:r.id,number:r.number,date:r.details.date,customer:r.details.customer,serial:r.details.serial,ticketId:r.details.ticketId,technician:r.details.technician,createdAt:r.createdAt});
export const searchKey = value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ς/g,'σ').trim();

export function reportMode(env=process.env) {
  const production=env.VERCEL_ENV==='production';
  const preview=env.VERCEL_ENV==='preview'||env.NODE_ENV==='development'||env.SERVICE_REPORTS_LOCAL_DEMO==='true';
  if(production && env.SERVICE_REPORTS_ENABLED!=='true')return {mode:'disabled'};
  if(!production&&!preview)return {mode:'disabled'};
  const id=production?env.SERVICE_REPORTS_SHEET_ID:env.SERVICE_REPORTS_PREVIEW_SHEET_ID;
  if(!id)return {mode:production?'unavailable':'demo'};
  if([env.GOOGLE_SHEET_ID,env.OUTLOOK_PILOT_SHEET_ID,env.OUTLOOK_LIVE_INTAKE_SHEET_ID,production?env.SERVICE_REPORTS_PREVIEW_SHEET_ID:env.SERVICE_REPORTS_SHEET_ID].includes(id))return {mode:'unavailable'};
  return {mode:production?'stored':'test',id};
}
