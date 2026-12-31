import { createSnapshot, emptyReport, reportSummary } from './serviceReportsCore.mjs';

const DAY = 86400000;
const DATE_OFFSET = (n,now) => new Date(now.getTime()+n*DAY).toISOString().slice(0,10);
const ISO_OFFSET = (n,now) => new Date(now.getTime()+n*DAY).toISOString();
const timestamp = (date = new Date()) => date.toLocaleString('el-GR',{timeZone:'Europe/Athens'});
const TEXT = value => String(value??'').trim();
const key = value => TEXT(value).toLowerCase();
const same = (a,b) => key(a)===key(b);
const copy = value => JSON.parse(JSON.stringify(value));
const ITEM_ACTIONS = ['Καινούριο Μηχάνημα','Εισαγωγή για επισκευή','Αποστολή σε κατάστημα','Αποστολή στα κεντρικά','Διαγράφηκε'];
const TICKET_STATES = ['Νέο','Ελλιπές','Σε εξέλιξη','Κλειστό'];
const REQUIRED = ['store','address','postalCode','contactName','contactPhone','problem'];
const STORES = ['TEST Κατάστημα Άλφα','TEST Κατάστημα Βήτα','TEST Κατάστημα Γάμμα','TEST Εργαστήριο Δέλτα'];
const userLabel = 'Δοκιμαστικός τεχνικός';
const fixtures = {
  model: ['TEST-CD5','TEST-CD7','TEST-CDS','TEST-CD5','TEST-CD7','TEST-POS'],
  serial:['TEST-001','TEST-002','TEST-003','TEST-004','TEST-005','TEST-006'],
};
function movement(index,action,store,offset,now,other={}) {
  return {serialNumber:fixtures.serial[index],model:fixtures.model[index],action,store,date:DATE_OFFSET(offset,now),timestamp:timestamp(new Date(now.getTime()+DAY*offset)),category:index===5?"McDonald's":'CashDro',user:userLabel,notes:'TEST Κίνηση επίδειξης',problem:'',...other};
}
function demoTicket(ticketId,status,index,problem,offset,now,extra={}){
  const s=index%3, store=STORES[s];
  const record={ticketId,status,threadId:'demo-'+ticketId,lastMessageId:'demo-msg-'+ticketId,from:`test-${s+1}@example.invalid`,store,subject:'TEST Αίτημα υποστήριξης',serialNumber:fixtures.serial[index],model:fixtures.model[index],problem,missing:'',lastMessage:'Δοκιμαστικό μήνυμα — δεν προέρχεται από πραγματικό πελάτη.',createdAt:ISO_OFFSET(offset,now),updatedAt:ISO_OFFSET(offset,now),notes:'',updatedBy:userLabel,contactName:`TEST Υπεύθυνος ${s+1}`,contactPhone:'0000000000',address:`TEST Οδός ${s+1}`,postalCode:'00000',ip:'',courier:'',storeRemarks:'',logLinks:[],assignee:'',priority:'Κανονική',nextAction:'',...extra};
  const missing=REQUIRED.filter(f=>!TEXT(record[f]));record.missing=missing.join(',');if(missing.length&&record.status==='Νέο')record.status='Ελλιπές';return record;
}
function outlookRecord(n,state,index,reason,now,extra={}){
  const t=demoTicket('TEST-MAIL-'+n,'Νέο',index,'TEST Δεν ανταποκρίνεται το μηχάνημα',-n/12,now,extra);
  return {key:'TEST-MAIL-'+n,state,reason,subject:`TEST Αίτημα email ${n}`,receivedAt:t.createdAt,from:t.from,fields:Object.fromEntries(['store','address','postalCode','contactName','contactPhone','serialNumber','problem','model'].map(f=>[f,t[f]])),...extra};
}
export function makeDemoState(now = new Date()){
  const movements=[
    movement(0,ITEM_ACTIONS[0],'',-29,now),movement(0,ITEM_ACTIONS[2],STORES[0],-20,now),movement(0,ITEM_ACTIONS[1],STORES[0],-11,now,{problem:'TEST Μη αποδοχή χαρτονομισμάτων'}),
    movement(1,ITEM_ACTIONS[0],'',-3,now),movement(2,ITEM_ACTIONS[0],'',-27,now),movement(2,ITEM_ACTIONS[2],STORES[2],-9,now),
    movement(3,ITEM_ACTIONS[1],STORES[0],-1,now,{problem:'TEST Έλεγχος επικοινωνίας'}),movement(4,ITEM_ACTIONS[3],STORES[1],-7,now),movement(5,ITEM_ACTIONS[2],STORES[1],-5,now),
  ];
  const stores=STORES.map((name,i)=>({name,phone:i===3?'':'0000000000',address:`TEST Οδός ${i+1}`,vat:'000000000',contract:i<3?'yes':'no',contractStart:DATE_OFFSET(-180,now),contractEnd:DATE_OFFSET([28,12,180,0][i],now)}));
  const tickets=[demoTicket('TEST-1001','Νέο',0,'TEST Δεν δέχεται χαρτονομίσματα',-0.12,now),demoTicket('TEST-1002','Νέο',2,'TEST Μηχάνημα εκτός σύνδεσης',-1,now,{contactPhone:'',postalCode:''}),demoTicket('TEST-1003','Σε εξέλιξη',3,'TEST Πρόβλημα επικοινωνίας',-2,now,{assignee:userLabel,priority:'Υψηλή',nextAction:'TEST Έλεγχος καλωδίωσης'}),demoTicket('TEST-1004','Κλειστό',1,'TEST Ολοκληρώθηκε έλεγχος',-8,now)];
  const report=createSnapshot({id:'c0ffeed0-1223-4123-aabb-000000000001',details:{...emptyReport(userLabel),customer:STORES[0],address:'TEST Οδός 1',contact:'TEST Υπεύθυνος 1',phone:'0000000000',product:fixtures.model[0],serial:fixtures.serial[0],ticketId:'TEST-1001',problem:'TEST Δοκιμή δελτίου',work:'TEST Έλεγχος καταγραφής',date:DATE_OFFSET(-2,now),start:'09:00',end:'09:30',signerCustomer:'TEST Υπεύθυνος 1'},signatures:{technician:[[[10,10],[40,50],[100,20]]],customer:[[[8,15],[50,70],[120,30]]]},confirmed:true},{username:'test-tech',fullName:userLabel},ISO_OFFSET(-2,now));
  return {version:1,movements,stores,tickets,notes:{'TEST-001':[{note:'TEST Απαιτείται έλεγχος αισθητήρα',createdAt:timestamp(now),createdBy:userLabel}]},parts:[{code:'TEST-PART-01',description:'TEST Αισθητήρας',category:'CashDro'},{code:'TEST-PART-02',description:'TEST Καλώδιο',category:'CashDro'},{code:'TEST-PART-03',description:'TEST Τροφοδοτικό',category:"McDonald's"}],machineParts:{'TEST-001':[{code:'TEST-PART-01',description:'TEST Αισθητήρας',partSerial:'TEST-PART-SERIAL',machineModel:fixtures.model[0],createdAt:timestamp(now),createdBy:userLabel}]},items:fixtures.model.filter((m,i,a)=>a.indexOf(m)===i).map(code=>({code,description:'TEST Μοντέλο επίδειξης',category:code==='TEST-POS'?"McDonald's":'CashDro'})),links:{},access:{'TEST-001':{ipAccess:'χρειάζεται αίτημα',ipNote:'TEST Μη πραγματική πρόσβαση',updatedAt:timestamp(now),updatedBy:userLabel}},trash:[],outlook:[outlookRecord(1,'ready',2,'',now),outlookRecord(2,'review',3,'unexpected_body',now),outlookRecord(3,'linked',0,'reply_or_forward',now,{ticketId:'TEST-1001'}),outlookRecord(4,'non_ticket',4,'',now,{subject:'TEST Γενική ενημέρωση'})],lastSync:ISO_OFFSET(-1/24/12,now),reports:[report],nextTicket:1005};
}
const result=(status,body)=>({status,body});
const ok=body=>result(200,body);
const error=(status,message)=>result(status,{error:message});
const success=()=>ok({success:true});
function inventory(state){const newest=new Map();for(const m of state.movements)if(m.serialNumber)newest.set(key(m.serialNumber),m);return [...newest.values()].filter(m=>m.action!=='Διαγράφηκε');}
function currentMovement(state,serial){return [...state.movements].reverse().find(x=>same(x.serialNumber,serial));}
function reportList(state){return state.reports.map(reportSummary).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));}
function outlookState(state){const counts=Object.fromEntries(['review','ready','pending','created','linked','non_ticket'].map(s=>[s,state.outlook.filter(r=>r.state===s).length]));return {demo:true,counts,records:state.outlook,connected:true,needsReconnect:false,busy:false,lastSync:state.lastSync,cursor:state.lastSync,lastResult:{ok:true},autoCreate:false,writeEnabled:true,scheduleEnabled:false};}
function matchingTicket(state,id){return state.tickets.find(t=>same(t.ticketId,id));}
function patchTicket(t,body,user,now){
  const fields=['status','from','store','subject','serialNumber','model','problem','notes','contactName','contactPhone','address','postalCode','ip','courier','storeRemarks','assignee','priority','nextAction','nextActionAt','assignedTo','assigneeUsername','assignedToName','dueAt','dueDate'];
  if(body.expectedStatus!==undefined&&body.expectedStatus!==t.status)return error(409,'Η κατάσταση του ticket έχει αλλάξει.');
  if(body.status!==undefined&&!TICKET_STATES.includes(body.status))return error(400,'Μη έγκυρη κατάσταση');
  if(body.priority!==undefined&&!['Χαμηλή','Κανονική','Υψηλή','Επείγουσα'].includes(body.priority))return error(400,'Μη έγκυρη προτεραιότητα');
  if(TEXT(body.assignee).length>120||TEXT(body.nextAction).length>500)return error(400,'Πολύ μεγάλο πεδίο');
  for(const name of fields)if(Object.hasOwn(body,name))t[name]=TEXT(body[name]);
  if(body.addLogLink){const url=TEXT(body.addLogLink.url||body.addLogLink);if(url&&/^https?:\/\//i.test(url))t.logLinks.push({url,createdAt:now.toISOString(),createdBy:user.fullName});}
  t.missing=REQUIRED.filter(f=>!TEXT(t[f])).join(',');if(t.status==='Νέο'||t.status==='Ελλιπές')t.status=t.missing?'Ελλιπές':'Νέο';t.updatedAt=now.toISOString();t.updatedBy=user.fullName;return ok({ticket:t});
}
function tombstone(state,removed,now){const batchId=`TEST-TRASH-${now.getTime()}-${state.trash.length}`;const first=removed[0];state.trash.push({batchId,serialNumber:first.serialNumber,model:first.model,store:first.store,deletedAt:timestamp(now),deletedBy:userLabel,items:removed,rows:removed.length});}
// Pure fixture dispatcher. No provider SDK, fetch, file or environment access.
// The only caller is the gated client adapter. Unknown routes never fall through.
export function dispatchDemo(state,path,method='GET',body={},user={username:'test-tech',fullName:userLabel,role:'admin'},now=new Date(),origin='https://example.invalid'){
  const url=new URL(path,origin), route=url.pathname.replace(/^\/api\//,'');
  const read=method==='GET';if(!read&&user.role==='viewer')return error(403,'Δεν έχεις δικαίωμα αλλαγών');
  const serial=TEXT(body.serialNumber), savedBy=user.fullName||user.username||userLabel;
  if(route==='version'&&read)return ok({version:'trackmate-redesign-demo'});
  if(route==='inventory'&&read){const s=url.searchParams.get('serial'),p=url.searchParams.get('store');if(s||p)return ok({history:[...state.movements].reverse().filter(m=>s?same(m.serialNumber,s):same(m.store,p))});return ok(url.searchParams.get('all')?{inventory:inventory(state),movements:state.movements}:{inventory:inventory(state)});}
  if(route==='stores'){
    if(read)return ok({stores:state.stores.map(s=>s.name),storeDetails:state.stores});
    const name=TEXT(body.name);if(!name)return error(400,'Λείπει το όνομα');
    const old=state.stores.find(s=>same(s.name,body.originalName||name));
    if(method==='POST'&&old)return error(409,'Το κατάστημα υπάρχει ήδη');
    if(method==='PUT'&&!old)return error(404,'Το κατάστημα δεν βρέθηκε');
    if(!['POST','PUT'].includes(method))return error(405,'Μη έγκυρη ενέργεια');
    const store=Object.fromEntries(['name','phone','address','vat','contract','contractStart','contractEnd'].map(f=>[f,TEXT(body[f])]));
    if(old){for(const m of state.movements)if(same(m.store,old.name))m.store=name;Object.assign(old,store);}else state.stores.push(store);return success();
  }
  if(route==='items'&&read)return ok({items:state.items});
  if(route==='notes'){
    if(read)return ok({notes:state.notes});if(method!=='POST'||!serial||!TEXT(body.note))return error(400,'Λείπουν στοιχεία σημείωσης');
    (state.notes[serial]??=[]).unshift({note:TEXT(body.note),createdAt:timestamp(now),createdBy:savedBy});return success();
  }
  if(route==='parts'){
    if(read)return ok({parts:state.parts,machineParts:state.machineParts});
    if(!serial||!TEXT(body.code))return error(400,'Λείπουν στοιχεία ανταλλακτικού');
    if(method==='POST'){const part={code:TEXT(body.code),description:TEXT(body.description),partSerial:TEXT(body.partSerial),machineModel:TEXT(body.machineModel),createdAt:timestamp(now),createdBy:savedBy};(state.machineParts[serial]??=[]).unshift(part);return ok({success:true,part});}
    if(method==='DELETE'){state.machineParts[serial]=(state.machineParts[serial]||[]).filter(p=>!(p.code===body.code&&p.createdAt===body.createdAt));return success();}
  }
  if(route==='log-links'){
    if(read)return ok({links:state.links});if(method!=='POST'||!serial||!TEXT(body.url))return error(400,'Λείπει ο σύνδεσμος');
    const link={url:TEXT(body.url),createdAt:timestamp(now),createdBy:savedBy,machineModel:TEXT(body.machineModel)};(state.links[serial]??=[]).unshift(link);return ok({success:true,link});
  }
  if(route==='access'){
    if(read)return ok({access:state.access});if(method!=='POST'||!serial)return error(400,'Λείπει σειριακός');
    const access={ipAccess:TEXT(body.ipAccess),ipNote:TEXT(body.ipNote),updatedAt:timestamp(now),updatedBy:savedBy};state.access[serial]=access;return ok({success:true,access});
  }
  if(route==='scan'&&method==='POST'){
    // Never read image or invoke AI. Explicitly identify as fake scan.
    return ok({serialNumber:'TEST-SCAN-NEW',model:'TEST-CD5',confidence:'high',isDemo:true,message:'Δοκιμαστική αναγνώριση χωρίς AI'});
  }
  if(route==='log'&&method==='POST'){
    const action=TEXT(body.action);if(!serial||!ITEM_ACTIONS.includes(action))return error(400,'Λείπουν στοιχεία κίνησης');
    const current=currentMovement(state,serial);
    if(['Αποστολή σε κατάστημα','Αποστολή στα κεντρικά'].includes(action)&&current?.action!=='Καινούριο Μηχάνημα')return error(409,'Το μηχάνημα δεν είναι διαθέσιμο για αποστολή');
    const entry={serialNumber:serial,action,model:TEXT(body.model),store:TEXT(body.store),date:TEXT(body.date)||DATE_OFFSET(0,now),problem:TEXT(body.problem),notes:TEXT(body.notes),timestamp:timestamp(now),user:savedBy,category:TEXT(body.category)||'CashDro'};
    state.movements.push(entry);return ok({success:true,movement:entry});
  }
  if(route==='warehouse'){
    const current=currentMovement(state,serial);if(!current)return error(404,'Το μηχάνημα δεν βρέθηκε');
    if(method==='PATCH'){
      if(TEXT(body.newSerial)&&!same(serial,body.newSerial)){
        if(currentMovement(state,body.newSerial))return error(409,'Το serial υπάρχει ήδη');
        for(const m of state.movements)if(same(m.serialNumber,serial))m.serialNumber=TEXT(body.newSerial);
        for(const map of [state.notes,state.machineParts,state.links,state.access])if(map[serial]){map[TEXT(body.newSerial)]=map[serial];delete map[serial];}
      }
      if(body.newStore!=null)current.store=TEXT(body.newStore);if(body.newDate!=null)current.date=TEXT(body.newDate);return success();
    }
    if(method==='DELETE'){
      if(body.deleteAll){const removed=state.movements.filter(m=>same(m.serialNumber,serial));tombstone(state,removed,now);state.movements=state.movements.filter(m=>!same(m.serialNumber,serial));}
      else state.movements.push({...current,action:'Διαγράφηκε',timestamp:timestamp(now),date:DATE_OFFSET(0,now)});return success();
    }
  }
  if(route==='movement'&&method==='DELETE'){
    const idx=state.movements.findIndex(m=>same(m.serialNumber,serial)&&m.timestamp===body.timestamp&&m.action===body.action);if(idx<0)return error(404,'Η κίνηση δεν βρέθηκε');tombstone(state,state.movements.splice(idx,1),now);return success();
  }
  if(route==='trash'){
    if(read)return ok({items:state.trash});const idx=state.trash.findIndex(i=>i.batchId===body.batchId);if(idx<0)return error(404,'Η εγγραφή δεν βρέθηκε');
    if(method==='POST')state.movements.push(...state.trash[idx].items);
    if(!['POST','DELETE'].includes(method))return error(405,'Μη έγκυρη ενέργεια');state.trash.splice(idx,1);return success();
  }
  if(route==='tickets/form-link'&&read)return error(403,'Τα links προς πελάτες απενεργοποιούνται στη δοκιμή.');
  if(route==='tickets'){
    if(read)return ok({tickets:[...state.tickets].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))});
    const t=matchingTicket(state,body.ticketId);if(!t)return error(404,'Το ticket δεν βρέθηκε');
    if(method==='PATCH')return patchTicket(t,body,user,now);
    if(method==='DELETE'){state.tickets=state.tickets.filter(r=>r!==t);return success();}
  }
  if(route==='outlook-live/start'&&method==='POST')return result(409,{code:'demo_connection',error:'Η πραγματική σύνδεση Outlook απενεργοποιείται στη δοκιμή.'});
  if(route==='outlook-live'){
    if(read)return ok(outlookState(state));
    if(method==='POST'&&body.action==='sync'){state.lastSync=now.toISOString();return success();}
    if(method==='POST'&&body.action==='decide'){
      const r=state.outlook.find(x=>same(x.key,body.key));if(!r||!['review','ready','non_ticket'].includes(r.state))return result(409,{code:'invalid_decision'});
      if(body.decision==='non_ticket')r.state='non_ticket';
      else if(body.decision==='retry')r.state=r.fields?.problem?'ready':'review';
      else if(body.decision==='link'){const t=matchingTicket(state,body.ticketId)||state.tickets.find(t=>t.serialNumber&&same(t.serialNumber,r.fields.serialNumber));if(!t)return result(409,{code:'invalid_decision'});r.state='linked';r.ticketId=t.ticketId;}
      else if(body.decision==='ticket'&&r.fields?.problem&&r.reason!=='reply_or_forward'){
        const t=demoTicket(`TEST-${state.nextTicket++}`,'Νέο',0,r.fields.problem,0,now,{...r.fields,subject:r.subject,from:r.from});state.tickets.unshift(t);r.state='created';r.ticketId=t.ticketId;
      }else return result(400,{code:'invalid_decision'});return success();
    }
  }
  if(route==='service-reports'&&['admin','editor'].includes(user.role)){
    if(read){const id=url.searchParams.get('id');if(id){const report=state.reports.find(r=>r.id===id);return report?ok({report}):error(404,'Το δελτίο δεν βρέθηκε');}return ok({mode:'stored',reports:reportList(state),demo:true});}
    if(method==='POST'){try{const report=createSnapshot(body,user,now.toISOString());const existing=state.reports.find(r=>r.id===report.id);if(existing){if(JSON.stringify(existing.details)!==JSON.stringify(report.details)||JSON.stringify(existing.signatures)!==JSON.stringify(report.signatures))return error(409,'Υπάρχει άλλο δελτίο με το ίδιο ID.');return ok({report:existing});}state.reports.unshift(report);return ok({report});}catch(e){return error(400,e.message);}}
  }
  return error(403,'Η ενέργεια δεν υποστηρίζεται στα απομονωμένα δοκιμαστικά δεδομένα.');
}

export function serializeDemoState(state){
  const {reports,...safe}=state;
  // Signed snapshots & their handwriting are memory-only even in this demo.
  return JSON.stringify(safe);
}
export function restoreDemoState(raw,now=new Date()){
  const initial=makeDemoState(now);
  if(!raw)return initial;
  try {const saved=JSON.parse(raw);if(saved?.version!==1||!Array.isArray(saved.tickets)||!Array.isArray(saved.movements)||!Array.isArray(saved.stores))return initial;return {...initial,...saved,reports:initial.reports};}catch{return initial;}
}
