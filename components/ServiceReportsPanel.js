import {useCallback,useEffect,useRef,useState} from 'react';
import {emptyReport,coverageOptions,locationOptions,normalizeDetails,normalizeSubmission,createSnapshot,reportSummary,searchKey,POINT_LIMIT} from '../lib/serviceReportsCore.mjs';
import {printReport} from '../lib/serviceReportsPrint.mjs';
import {saveUnsignedDraft,readUnsignedDraft,clearUnsignedDraft,restoreUnsignedDraft,fieldsFromTicket,hasUnsignedChanges} from '../lib/serviceReportDraft.mjs';
import {demoFetch as fetch,REDESIGN_DEMO_VISIBLE} from '../lib/redesignDemoClient';

export const REPORTS_VISIBLE=process.env.NEXT_PUBLIC_SERVICE_REPORTS_ENABLED==='true'||process.env.NEXT_PUBLIC_VERCEL_ENV==='preview'||process.env.NODE_ENV==='development';
const SAMPLE_TICKETS=[{ticketId:'TEST-001',store:'Δοκιμαστικό κατάστημα',address:'Δοκιμαστική οδός 1',contactName:'Δοκιμαστικός υπεύθυνος',contactPhone:'0000000000',serialNumber:'TEST-SN-001',model:'CashDro 5',problem:'Το μηχάνημα δεν δέχεται χαρτονομίσματα.'}];
const SAMPLE_MACHINES=[{serialNumber:'TEST-SN-001',model:'CashDro 5',store:'Δοκιμαστικό κατάστημα'}];
const SAMPLE_STORES=[{name:'Δοκιμαστικό κατάστημα',address:'Δοκιμαστική οδός 1',phone:'0000000000'}];
const initialSignatures=()=>({technician:[],customer:[]});
const emptyPart=()=>({code:'',description:'',quantity:'1',price:'',discount:'0'});
const canonicalDateTime=(type,value)=>{
  const raw=String(value||'').trim();
  if(type==='date'){
    const match=raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return match?match[3]+'-'+match[2].padStart(2,'0')+'-'+match[1].padStart(2,'0'):raw;
  }
  const match=raw.match(/^(\d{1,2}):(\d{2})$/);
  return match?match[1].padStart(2,'0')+':'+match[2]:raw;
};

export function useServiceReports(active,user){
  const [mode,setMode]=useState(null), [reports,setReports]=useState([]),[demoReports,setDemoReports]=useState([]);
  const [view,setView]=useState('new'),[phase,setPhase]=useState('edit'),[form,setForm]=useState(()=>emptyReport()),[signatures,setSignatures]=useState(initialSignatures);
  const [locked,setLocked]=useState(false);
  const [confirmed,setConfirmed]=useState(false),[selected,setSelected]=useState(null),[search,setSearch]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [draft,setDraft]=useState(null),[draftMessage,setDraftMessage]=useState(''),[offlineEdit,setOfflineEdit]=useState(false);
  const id=useRef(null), pending=useRef(false), owner=useRef(null), request=useRef(0), activeDraft=useRef(false), directTicket=useRef(null);
  const canAccess=!!user&&['admin','editor'].includes(user.role);
  const technicianName=()=>['demo','test'].includes(mode)?'Δοκιμαστικός τεχνικός':user?.fullName||user?.username||'';
  const reset=useCallback(name=>{
    id.current=null;activeDraft.current=false;directTicket.current=null;setOfflineEdit(false);setLocked(false);setForm(emptyReport(name||''));setPhase('edit');setSignatures(initialSignatures());setConfirmed(false);setSelected(null);setError('');setView('new');setDraftMessage('');
  },[]);
  const clearDraft=useCallback(()=>{
    try{clearUnsignedDraft(window.sessionStorage);setDraft(null);activeDraft.current=false;setDraftMessage('Το πρόχειρο διαγράφηκε από αυτή την καρτέλα.');return true;}
    catch{setDraftMessage('Δεν ήταν δυνατή η διαγραφή του πρόχειρου από τον browser.');return false;}
  },[]);
  useEffect(()=>{
    const key=canAccess?user.username:null;
    if(owner.current!==key){
      if(owner.current&&!key)clearDraft();
      owner.current=key;request.current++;setMode(null);setReports([]);setDemoReports([]);setDraft(null);reset(user?.fullName||user?.username);
      if(key){try{setDraft(readUnsignedDraft(window.sessionStorage,key));}catch{setDraftMessage('Η προσωρινή αποθήκευση δεν είναι διαθέσιμη στον browser.');}}
    }
  },[user?.username,user?.fullName,canAccess,reset,clearDraft]);
  const saveDraft=()=>{
    if(!canAccess||locked||pending.current||phase==='saved')return false;
    const draftMode=mode||draft?.mode;
    if(!draftMode){setDraftMessage('Δεν είναι διαθέσιμη η προσωρινή αποθήκευση.');return false;}
    try{
      const previous=readUnsignedDraft(window.sessionStorage,user.username);
      if(previous&&!activeDraft.current&&!window.confirm('Να αντικατασταθεί το προηγούμενο πρόχειρο στην ίδια καρτέλα;'))return false;
      setDraft(saveUnsignedDraft(window.sessionStorage,user.username,draftMode,form));activeDraft.current=true;
      setDraftMessage('Το πρόχειρο αποθηκεύτηκε σε αυτή την καρτέλα, χωρίς ονόματα υπογραφόντων ή υπογραφές. Θυμήσου να ολοκληρώσεις την οριστική καταχώρηση.');return true;
    }catch(e){setDraftMessage(e.message||'Δεν αποθηκεύτηκε το πρόχειρο.');return false;}
  };
  const needsReplacementConfirmation=()=>{if(phase==='saved')return false;let changed=true;try{changed=hasUnsignedChanges(form,technicianName());}catch{}return (phase==='sign'||changed||signatures.customer.length||signatures.technician.length)&&!window.confirm('Η τρέχουσα εργασία δεν έχει καταχωρηθεί οριστικά. Να την αντικαταστήσουμε; Τυχόν υπογραφές δεν θα διατηρηθούν.');};
  const restoreDraft=()=>{
    if(!canAccess||locked||pending.current)return false;
    try{
      const entry=readUnsignedDraft(window.sessionStorage,user.username);
      if(!entry){setDraft(null);setDraftMessage('Το πρόχειρο έχει λήξει ή διαγραφεί.');return false;}
      if(mode&&entry.mode!==mode){clearDraft();setDraftMessage('Το πρόχειρο ανήκε σε διαφορετικό περιβάλλον.');return false;}
      if(needsReplacementConfirmation())return false;
      reset(technicianName());setForm(restoreUnsignedDraft(entry,technicianName()));setDraft(entry);activeDraft.current=true;setOfflineEdit(true);
      setDraftMessage('Το πρόχειρο επανήλθε. Χρειάζεται νέος έλεγχος και υπογραφές.');return true;
    }catch(e){setDraftMessage(e.message||'Δεν φορτώθηκε το πρόχειρο.');return false;}
  };
  const reload=useCallback(async()=>{
    const n=++request.current;
    try{
      const response=await fetch('/api/service-reports',{cache:'no-store'}),data=await response.json();
      if(n!==request.current)return;
      if(response.status===401||response.status===403){clearDraft();reset('');setMode(null);setReports([]);setDemoReports([]);}
      if(!response.ok)throw new Error(data.error||'Δεν φορτώθηκαν τα δελτία.');
      setMode(data.mode);setReports(data.reports||[]);setError('');
    }catch(e){if(n===request.current)setError(e.message||'Δεν φορτώθηκαν τα δελτία.');}
  },[clearDraft,reset]);
  useEffect(()=>{if(active&&canAccess)reload();},[active,canAccess,reload]);
  useEffect(()=>{if(mode&&draft&&mode!==draft.mode){if(activeDraft.current)reset(user?.fullName||user?.username);clearDraft();setDraftMessage('Το πρόχειρο ανήκε σε διαφορετικό περιβάλλον.');}},[mode,draft,clearDraft,reset,user?.fullName,user?.username]);
  useEffect(()=>{if(['demo','test'].includes(mode)&&directTicket.current&&!SAMPLE_TICKETS.some(t=>t.ticketId===directTicket.current)){reset('Δοκιμαστικός τεχνικός');setDraftMessage('Στη δοκιμαστική έκδοση χρησιμοποιούμε μόνο εικονικά δεδομένα.');}},[mode,reset]);
  const update=(key,value)=>{if(locked||pending.current)return;setForm(f=>({...f,[key]:value}));if(key==='signerCustomer'||key==='signerTechnician'){setConfirmed(false);}setError('');};
  const useTicket=t=>{
    if(!t)return;
    setForm(f=>({...f,...fieldsFromTicket(t)}));setError('');
  };
  const useMachine=t=>{if(t)setForm(f=>({...f,serial:t.serialNumber||'',product:t.model||'',customer:t.store||f.customer}));};
  const useStore=t=>{if(t)setForm(f=>({...f,customer:t.name,address:t.address||'',phone:t.phone||''}));};
  const review=()=>{
    if(!mode){setDraftMessage('Απαιτείται επανασύνδεση για έλεγχο και υπογραφές. Αποθήκευσε το πρόχειρο προσωρινά.');return;}
    try{const clean=normalizeDetails({...form,date:canonicalDateTime('date',form.date),start:canonicalDateTime('time',form.start),end:canonicalDateTime('time',form.end)});setForm(clean);setPhase('sign');setSignatures(initialSignatures());setConfirmed(false);setError('');}
    catch(e){setError(e.message);}
  };
  const edit=()=>{if(locked||pending.current)return;setPhase('edit');setSignatures(initialSignatures());setConfirmed(false);setError('');};
  const save=async()=>{
    if(pending.current||!canAccess||!mode)return;
    setError('');
    if(!id.current)id.current=window.crypto.randomUUID();
    let submission;
    try{submission=normalizeSubmission({id:id.current,details:form,signatures,confirmed});}
    catch(e){setError(e.message);return;}
    // A draft bound to this form must not survive final submission: after a network
    // failure the exact in-memory signed request is retried using the same ID.
    // Restoring an old unsigned copy after an uncertain commit could create a duplicate.
    if(activeDraft.current&&!clearDraft()){setError('Διέγραψε πρώτα το τοπικό πρόχειρο για να μην δημιουργηθεί διπλό δελτίο.');return;}
    const savingOwner=owner.current;
    pending.current=true;setBusy(true);setLocked(true);
    try{
      let report;
      if(mode==='demo'){
        report=createSnapshot(submission,{username:'demo',fullName:'Δοκιμή'});
        if(savingOwner!==owner.current)return;setDemoReports(prev=>[report,...prev.filter(r=>r.id!==report.id)]);
      }else{
        const response=await fetch('/api/service-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(submission)});
        const data=await response.json();if(!response.ok)throw new Error(data.error||'Δεν αποθηκεύτηκε.');
        report=data.report;if(savingOwner!==owner.current)return;setReports(prev=>[reportSummary(report),...prev.filter(r=>r.id!==report.id)]);
      }
      if(savingOwner!==owner.current)return;
      setLocked(false);setSelected(report);setView('history');setPhase('saved');setSignatures(initialSignatures());setConfirmed(false);
    }catch(e){if(savingOwner===owner.current)setError(e.message||'Δεν επιβεβαιώθηκε η αποθήκευση. Δοκίμασε ξανά.');}
    finally{pending.current=false;setBusy(false);}
  };
  useEffect(()=>{if(!locked)return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[locked]);
  const open=async reportId=>{
    setError('');setSelected(null);if(mode==='demo'){setSelected(demoReports.find(r=>r.id===reportId)||null);return;}
    setBusy(true);const openingOwner=owner.current;
    try{const r=await fetch('/api/service-reports?id='+encodeURIComponent(reportId),{cache:'no-store'}),data=await r.json();if(!r.ok)throw new Error(data.error);if(openingOwner===owner.current)setSelected(data.report);}
    catch(e){if(openingOwner===owner.current)setError(e.message||'Δεν φορτώθηκε το δελτίο.');}
    finally{setBusy(false);}
  };
  const startNew=()=>{if(locked||pending.current||needsReplacementConfirmation())return false;reset(technicianName());return true;};
  const startNewFromTicket=t=>{if(!canAccess||!t||locked||pending.current||needsReplacementConfirmation())return false;reset(technicianName());if(['demo','test'].includes(mode)){const sample=SAMPLE_TICKETS.find(s=>s.ticketId===t.ticketId);if(!sample){setDraftMessage('Στη δοκιμαστική έκδοση χρησιμοποιούμε μόνο εικονικά δεδομένα.');return true;}t=sample;}directTicket.current=t.ticketId;setForm({...emptyReport(technicianName()),...fieldsFromTicket(t)});return true;};
  const openReport=reportId=>{if(!canAccess||locked||pending.current)return false;setView('history');open(reportId);return true;};
  // Demo must never prefill real staff or client data.
  useEffect(()=>{if(['demo','test'].includes(mode)&&phase==='edit'&&!form.customer&&!form.work)setForm(f=>({...f,technician:'Δοκιμαστικός τεχνικός',signerTechnician:'Δοκιμαστικός τεχνικός'}));},[mode,phase,form.customer,form.work]);
  return {mode,canAccess,view,setView,phase,form,update,useTicket,useMachine,useStore,review,edit,signatures,setSignature:(key,value)=>{if(locked||pending.current)return;setSignatures(s=>({...s,[key]:value}));setConfirmed(false);},confirmed,setConfirmed,save,busy,locked,error,setError,reports:mode==='demo'?demoReports.map(reportSummary):reports,selected,open,openReport,clearSelected:()=>setSelected(null),search,setSearch,startNew,startNewFromTicket,reload,draft,draftMessage,offlineEdit,saveDraft,restoreDraft,clearDraft};
}

function SignaturePad({label,value,onChange,disabled}){
  const ref=useRef(null), drawing=useRef(null), [draft,setDraft]=useState(null);
  const location=e=>{
    const rect=ref.current.getBoundingClientRect();
    return [Math.max(0,Math.min(600,Math.round((e.clientX-rect.left)*600/rect.width))),Math.max(0,Math.min(200,Math.round((e.clientY-rect.top)*200/rect.height)))];
  };
  const down=e=>{
    if(disabled||e.button!==0||drawing.current||value.length>=50||value.flat().length>=POINT_LIMIT)return;
    e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current={id:e.pointerId,points:[location(e)]};setDraft(drawing.current.points);
  };
  const move=e=>{
    if(drawing.current?.id!==e.pointerId)return;
    e.preventDefault();
    let points=drawing.current.points, p=location(e),last=points[points.length-1];
    if(value.flat().length+points.length>=POINT_LIMIT||Math.hypot(p[0]-last[0],p[1]-last[1])<2)return;
    drawing.current.points=[...points,p];setDraft(drawing.current.points);
  };
  const end=e=>{
    if(drawing.current?.id!==e.pointerId)return;
    const points=drawing.current.points;drawing.current=null;setDraft(null);
    if(points.length>1)onChange([...value,points]);
  };
  return <div className="sr-signature"><div className="sr-signature-head"><strong>{label}</strong><button type="button" className="sr-button" disabled={disabled||!value.length} onClick={()=>onChange([])}>Καθαρισμός</button></div>
    <svg ref={ref} viewBox="0 0 600 200" preserveAspectRatio="none" aria-label={label} role="img" className="sr-sign-pad" onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <line x1="20" y1="170" x2="580" y2="170" stroke="#bcc1cc" strokeDasharray="5 6"/>
      {[...value,...(draft?[draft]:[])].map((s,i)=><polyline key={i} points={s.map(p=>p.join(',')).join(' ')} stroke="#182239" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" fill="none"/>)}
    </svg><small>Υπογραφή με δάχτυλο, γραφίδα ή ποντίκι.</small></div>;
}
const fieldLabels={customer:'Επωνυμία / κατάστημα',address:'Διεύθυνση',contact:'Αρμόδιος πελάτη',phone:'Τηλέφωνο',product:'Είδος / μοντέλο',serial:'Σειριακός αριθμός',registry:'Αρ. μητρώου',problem:'Περιγραφή προβλήματος',technician:'Τεχνικός',work:'Είδος εργασιών / τι έγινε',remarks:'Παρατηρήσεις – σχόλια',shipment:'Δελτίο αποστολής / ημερομηνία',ticketId:'Σχετικό ticket',signerCustomer:'Ονοματεπώνυμο πελάτη',signerTechnician:'Ονοματεπώνυμο για την εταιρεία',date:'Ημερομηνία',start:'Έναρξη εργασίας',end:'Λήξη εργασίας',coverage:'Κάλυψη',location:'Τόπος εργασίας'};
function DateTimeField({k,value,onChange,type,required,disabled}){
  const [manual,setManual]=useState(false), native=useRef(null);
  const label=fieldLabels[k]+(required?' *':'');
  const canonical=canonicalDateTime(type,value);
  const dateMatch=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const typed=type==='date'&&dateMatch?dateMatch[3]+'/'+dateMatch[2]+'/'+dateMatch[1]:value||'';
  const nativeValue=type==='date'?( /^\d{4}-\d{2}-\d{2}$/.test(canonical)&&Number.isFinite(Date.parse(canonical))&&new Date(canonical).toISOString().slice(0,10)===canonical?canonical:'' ):( /^([01]\d|2[0-3]):[0-5]\d$/.test(canonical)?canonical:'' );
  const pick=()=>{
    const el=native.current;
    if(!el)return;
    try{if(typeof el.showPicker==='function'){el.showPicker();return;}}catch{}
    el.focus();
  };
  return <div className="sr-field sr-date-field">
    <span>{label}</span>
    <div className="sr-date-row">
      {manual?<input aria-label={label} type="text" inputMode="text" placeholder={type==='date'?'ΗΗ/ΜΜ/ΕΕΕΕ':'ΩΩ:ΛΛ (24ωρο)'} maxLength={type==='date'?10:5} disabled={disabled} required={required} value={typed} onChange={e=>onChange(k,e.target.value)}/>:<><input aria-label={label} ref={native} type={type} required={required} disabled={disabled} value={nativeValue} onChange={e=>onChange(k,e.target.value)}/><button type="button" className="sr-button sr-pick" aria-label={(type==='date'?'Άνοιγμα ημερολογίου: ':'Άνοιγμα ρολογιού: ')+fieldLabels[k]} disabled={disabled} onClick={pick}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{type==='date'?<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></>:<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>}</svg><span>Επιλογή</span></button></>}
    </div>
    <button type="button" className="sr-mode" disabled={disabled} aria-label={(manual?'Επιλογή: ':'Πληκτρολόγηση: ')+fieldLabels[k]} onClick={()=>setManual(v=>!v)}>{manual?'Επιλογή από '+(type==='date'?'ημερολόγιο':'ρολόι'):'Χειροκίνητη πληκτρολόγηση'}</button>
  </div>;
}
function Field({k,value,onChange,type='text',required=false,wide=false,options,disabled=false}){
  if(type==='date'||type==='time')return <DateTimeField {...{k,value,onChange,type,required,disabled}}/>;
  const label=fieldLabels[k]+(required?' *':'');
  return <label className={'sr-field'+(wide?' sr-wide':'')}><span>{label}</span>{options?<select aria-label={label} disabled={disabled} value={value||''} onChange={e=>onChange(k,e.target.value)}>{options.map(v=><option key={v}>{v}</option>)}</select>:type==='textarea'?<textarea aria-label={label} disabled={disabled} rows={3} value={value||''} onChange={e=>onChange(k,e.target.value)} required={required}/>:<input aria-label={label} disabled={disabled} type={type} value={value||''} onChange={e=>onChange(k,e.target.value)} required={required}/>}</label>;
}
function Section({title,children}){return <section className="sr-card"><h3>{title}</h3>{children}</section>;}
function Details({data}){
  const get=(k)=>data[k]||'—';
  return <div className="sr-details">
    {[
      ['Στοιχεία πελάτη',['customer','address','contact','phone','coverage']],
      ['Προϊόν και πρόβλημα',['product','serial','registry','ticketId','problem']],
      ['Επίσκεψη και εργασίες',['date','location','technician','start','end','work','remarks','shipment']]
    ].map(([title,keys])=><Section key={title} title={title}><dl className="sr-grid">{keys.map(k=><div key={k} className={['problem','work','remarks'].includes(k)?'sr-wide':''}><dt>{fieldLabels[k]}</dt><dd>{get(k)}</dd></div>)}</dl></Section>)}
    <Section title="Ανταλλακτικά & υπηρεσίες">{!data.parts.length?<p className="sr-muted">Δεν καταχωρήθηκαν ανταλλακτικά.</p>:data.parts.map((p,i)=><div className="sr-part-summary" key={i}><strong>{p.description}</strong><span>{p.code||'—'} · Ποσότητα {p.quantity}{p.total!==null?' · Τελική αξία '+p.total.toFixed(2)+' €':''}</span></div>)}</Section>
  </div>;
}
export default function ServiceReportsPanel({model:m,tickets,inventory,stores}){
  const demo=['demo','test'].includes(m.mode),testVisible=demo||REDESIGN_DEMO_VISIBLE,ticketChoices=demo?SAMPLE_TICKETS:tickets,machineChoices=demo?SAMPLE_MACHINES:inventory,storeChoices=demo?SAMPLE_STORES:stores;
  const [lookup,setLookup]=useState('');
  useEffect(()=>{setLookup('');},[m.phase]);
  const scrollToVisible=(selector)=>{const el=[...document.querySelectorAll(selector)].find(e=>e.getClientRects().length);el?.scrollIntoView({block:'start',behavior:'smooth'});};
  useEffect(()=>{if(m.error)scrollToVisible('.sr-error');},[m.error]);
  useEffect(()=>{scrollToVisible('.sr-shell');},[m.phase,m.view,m.selected?.id]);
  const input=(k,options={})=><Field disabled={m.busy||m.locked} key={k} k={k} value={m.form[k]} onChange={m.update} {...options}/>;
  const part=(i,k,v)=>m.update('parts',m.form.parts.map((p,n)=>n===i?{...p,[k]:v}:p));
  const filtered=m.reports.filter(r=>searchKey([r.customer,r.number,r.serial,r.ticketId,r.technician].join(' ')).includes(searchKey(m.search)));
  return <div className="sr-shell">
    <header className="sr-header"><div><div className="sr-kicker">ΤΕΧΝΙΚΗ ΕΞΥΠΗΡΕΤΗΣΗ</div><h2>Δελτία εξυπηρέτησης</h2><p>Επισκέψεις, εργασίες και υπογραφές σε ένα σημείο.</p></div></header>
    {!m.canAccess?<p className="sr-card">Η ενότητα είναι διαθέσιμη μόνο στο εξουσιοδοτημένο προσωπικό.</p>:<>
      {testVisible&&<div className="sr-notice"><b>ΔΟΚΙΜΑΣΤΙΚΗ ΕΚΔΟΣΗ</b> • Μόνο εικονικά στοιχεία και δοκιμαστικές υπογραφές. {REDESIGN_DEMO_VISIBLE?'Το πρόχειρο μένει προσωρινά στην καρτέλα. Τα νέα υπογεγραμμένα δοκιμαστικά δελτία διατηρούνται μόνο στη μνήμη και χάνονται με ανανέωση. Μην καταχωρείς πραγματικά στοιχεία ή υπογραφές.':m.mode==='demo'?'Τα δελτία μένουν προσωρινά στη σελίδα και χάνονται με ανανέωση.':'Αποθηκεύονται σε ανεξάρτητο δοκιμαστικό χώρο, όχι στα κανονικά δεδομένα.'}</div>}
      <nav className="sr-tabs" aria-label="Δελτία"><button aria-pressed={m.view==='new'} onClick={()=>m.phase==='saved'?m.startNew():m.setView('new')} disabled={m.busy}>+ Νέο δελτίο</button><button aria-pressed={m.view==='history'} onClick={()=>m.setView('history')} disabled={m.busy}>Ιστορικό <span>{m.reports.length}</span></button></nav>
      {m.error&&<div className="sr-error" role="alert">{m.error}{m.locked&&<p>Για να αποφύγουμε διπλοεγγραφή, το δελτίο μένει κλειδωμένο μέχρι να επιβεβαιωθεί η ίδια καταχώρηση. Μην ανανεώσεις ή κλείσεις την καρτέλα.</p>}</div>}
      {m.view==='new'&&<section className="sr-card sr-draft"><div><strong>Πρόχειρο δελτίου</strong><p className="sr-muted">Προσωρινή αποθήκευση για ανανέωση σε αυτή την καρτέλα (έως 12 ώρες, όχι σε κοινόχρηστο υπολογιστή). Δεν αποθηκεύονται υπογραφές ή επιβεβαίωση. Κλείσιμο καρτέλας ή αποσύνδεση μπορεί να διαγράψει το πρόχειρο.</p></div>
        <div className="sr-draft-actions">{(m.mode||m.offlineEdit)&&m.phase!=='saved'&&<button type="button" className="sr-button" disabled={m.busy||m.locked} onClick={m.saveDraft}>Αποθήκευση πρόχειρου</button>}{m.draft&&<><button type="button" className="sr-button" disabled={m.busy||m.locked} onClick={m.restoreDraft}>Επαναφορά πρόχειρου</button><button type="button" className="sr-button" disabled={m.busy||m.locked} onClick={m.clearDraft}>Διαγραφή πρόχειρου</button></>}</div>
        {m.draft&&<small>Τελευταία προσωρινή αποθήκευση: {new Date(m.draft.savedAt).toLocaleString('el-GR')}</small>}{m.draftMessage&&<p className="sr-draft-status" role="status">{m.draftMessage}</p>}</section>}
      {!m.mode&&!m.offlineEdit?<div className="sr-card"><p>{m.error?'Η ενότητα δεν είναι διαθέσιμη προσωρινά.':'Φόρτωση δελτίων…'}</p><button className="sr-button" onClick={m.reload}>Ανανέωση</button></div>:m.view==='new'?(m.phase==='edit'?<>
        <Section title="1. Πελάτης και μηχάνημα"><div className="sr-lookup"><label className="sr-field"><span>Αναζήτηση για αυτόματη συμπλήρωση</span><input value={lookup} placeholder="Κατάστημα, serial ή αριθμός ticket" onChange={e=>setLookup(e.target.value)}/></label>
          {lookup.trim()&&<div className="sr-matches">{ticketChoices.filter(t=>searchKey([t.ticketId,t.store,t.serialNumber].join(' ')).includes(searchKey(lookup))).slice(0,6).map(t=><button key={t.ticketId} className="sr-button" onClick={()=>{m.useTicket(t);setLookup('');}}>Ticket {t.ticketId} · {t.store}</button>)}
          {machineChoices.filter(t=>searchKey([t.serialNumber,t.store,t.model].join(' ')).includes(searchKey(lookup))).slice(0,6).map(t=><button key={t.serialNumber} className="sr-button" onClick={()=>{m.useMachine(t);setLookup('');}}>Μηχάνημα {t.serialNumber} · {t.store}</button>)}
          {storeChoices.filter(t=>searchKey(t.name).includes(searchKey(lookup))).slice(0,6).map(t=><button key={t.name} className="sr-button" onClick={()=>{m.useStore(t);setLookup('');}}>Κατάστημα {t.name}</button>)}</div>}
          <small>Ή συμπλήρωσε τα στοιχεία χειροκίνητα.</small></div>
          <div className="sr-grid">{input('customer',{required:true})}{input('address')}{input('contact')}{input('phone',{type:'tel'})}{input('product',{required:true})}{input('serial')}{input('registry')}{input('ticketId')}{input('coverage',{options:coverageOptions})}{input('problem',{type:'textarea',required:true,wide:true})}</div>
        </Section>
        <Section title="2. Επίσκεψη και εργασίες"><div className="sr-grid">{input('date',{type:'date',required:true})}{input('location',{options:locationOptions})}{input('technician',{required:true})}{input('start',{type:'time',required:true})}{input('end',{type:'time',required:true})}{input('work',{type:'textarea',required:true,wide:true})}</div></Section>
        <Section title="3. Ανταλλακτικά και υπηρεσίες"><p className="sr-muted">Προαιρετικά. Η τιμή/έκπτωση δεν απαιτούνται όταν δεν υπάρχει χρέωση.</p>
          {m.form.parts.map((p,i)=><div key={i} className="sr-part"><div className="sr-part-head"><strong>Γραμμή {i+1}</strong><button className="sr-button" onClick={()=>m.update('parts',m.form.parts.filter((_,n)=>n!==i))}>Αφαίρεση</button></div><div className="sr-grid">{[['code','Κωδικός'],['description','Περιγραφή'],['quantity','Ποσότητα'],['price','Τιμή (€)'],['discount','Έκπτωση (%)']].map(([key,label])=><label key={key} className="sr-field"><span>{label}</span><input value={p[key]??''} inputMode={['quantity','price','discount'].includes(key)?'decimal':'text'} onChange={e=>part(i,key,e.target.value)}/></label>)}</div></div>)}
          <button className="sr-button" disabled={m.form.parts.length>=25} onClick={()=>m.update('parts',[...m.form.parts,emptyPart()])}>+ Προσθήκη γραμμής</button>
        </Section>
        <Section title="4. Παρατηρήσεις"><div className="sr-grid">{input('remarks',{wide:true,type:'textarea'})}{input('shipment',{wide:true})}</div></Section>
        {!m.mode&&<div className="sr-notice">Λειτουργία χωρίς σύνδεση: μπορείς να επεξεργαστείς και να αποθηκεύσεις το πρόχειρο. <button className="sr-button" onClick={m.reload}>Επανέλεγχος σύνδεσης</button></div>}
        <button className="sr-primary" disabled={!m.mode} onClick={m.review}>Έλεγχος στοιχείων και υπογραφές →</button>
      </>:<>
        <div className="sr-review"><strong>Έλεγχος πριν την υπογραφή</strong><p>Επιβεβαίωσε ότι τα στοιχεία είναι σωστά. Διόρθωση των στοιχείων του δελτίου ακυρώνει τις υπάρχουσες υπογραφές.</p><button className="sr-button" disabled={m.busy||m.locked} onClick={m.edit}>← Διόρθωση στοιχείων</button></div>
        <Details data={m.form}/>
        <Section title="5. Υπογραφές"><p className="sr-muted">Συμπλήρωσε τα ονόματα πριν ή μετά την υπογραφή. Αν αλλάξει ο υπογράφων, καθάρισε την αντίστοιχη υπογραφή.</p><div className="sr-grid">
          {input('signerTechnician',{required:true})}{input('signerCustomer',{required:true})}
          <SignaturePad label="Υπογραφή για την εταιρεία" value={m.signatures.technician} onChange={v=>m.setSignature('technician',v)} disabled={m.busy||m.locked}/>
          <SignaturePad label="Υπογραφή πελάτη" value={m.signatures.customer} onChange={v=>m.setSignature('customer',v)} disabled={m.busy||m.locked}/>
        </div><label className="sr-confirm"><input type="checkbox" checked={m.confirmed} disabled={m.busy||m.locked} onChange={e=>m.setConfirmed(e.target.checked)}/> Επιβεβαιώνουμε το περιεχόμενο του δελτίου, τα ονόματα και τις αντίστοιχες υπογραφές.</label></Section>
        <p className="sr-muted">Με την έναρξη οριστικής καταχώρησης διαγράφεται το αντίστοιχο πρόχειρο για αποφυγή διπλοεγγραφής. Αν αποτύχει η σύνδεση, κράτησε την καρτέλα ανοιχτή και ξαναδοκίμασε.</p>
        <button className="sr-primary" disabled={m.busy||!m.confirmed||!m.signatures.technician.length||!m.signatures.customer.length} onClick={m.save}>{m.busy?'Αποθήκευση…':'Οριστική καταχώρηση δελτίου'}</button>
      </>):<>
        {m.selected?<><div className="sr-review"><strong>{m.selected.number} · {testVisible?'Δοκιμαστικό':'Υπογεγραμμένο'}</strong><div className="sr-actions"><button className="sr-button" onClick={m.clearSelected}>← Ιστορικό</button><button className="sr-primary" onClick={()=>{try{printReport(m.selected,testVisible);}catch(e){m.setError(e.message);}}}>Εκτύπωση / PDF</button></div></div><Details data={m.selected.details}/><Section title="Υπογεγραμμένο δελτίο"><div className="sr-grid">{['technician','customer'].map(k=><div key={k} className="sr-signature"><strong>{k==='technician'?m.selected.details.signerTechnician:m.selected.details.signerCustomer}</strong><svg className="sr-sign-pad" viewBox="0 0 600 200">{m.selected.signatures[k].map((s,i)=><polyline key={i} points={s.map(p=>p.join(',')).join(' ')} stroke="#182239" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round"/>)}</svg></div>)}</div></Section></>:
        <><div className="sr-actions"><input className="sr-search" placeholder="Αναζήτηση πελάτη, δελτίου, serial ή ticket" aria-label="Αναζήτηση δελτίων" value={m.search} onChange={e=>m.setSearch(e.target.value)}/><button className="sr-button" onClick={m.reload}>↻ Ανανέωση</button></div>{m.busy?<p className="sr-card">Φόρτωση…</p>:filtered.length===0?<div className="sr-card sr-muted">Δεν υπάρχουν δελτία που να ταιριάζουν.</div>:filtered.map(r=><button className="sr-history-row" key={r.id} onClick={()=>m.open(r.id)}><div><strong>{r.customer}</strong><small>{r.number} · {r.date}{r.serial?' · '+r.serial:''}</small><small>{r.technician}{r.ticketId?' · '+r.ticketId:''}</small></div><span>Υπογεγραμμένο →</span></button>)}</>}
      </>}
    </>}
    <style jsx global>{`
      .sr-shell{max-width:980px;margin:0 auto;padding:10px 0 32px;min-width:0;color:var(--t1);font:inherit}
      .sr-header{display:flex;justify-content:space-between;margin-bottom:16px}.sr-kicker{font-size:10px;letter-spacing:.13em;color:var(--acc);font-weight:800}.sr-header h2{font-size:24px;margin:4px 0}.sr-header p,.sr-muted,.sr-shell small{color:var(--t3);font-size:12px;line-height:1.55}.sr-notice,.sr-error,.sr-review{padding:14px;border:1px solid var(--border2);border-radius:12px;background:var(--glass);margin:12px 0;font-size:13px;line-height:1.6}.sr-notice{border-color:var(--og);color:var(--orange)}.sr-error{border-color:var(--rg);color:var(--red)}.sr-review p{color:var(--t3);margin-bottom:10px}.sr-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:5px;border:1px solid var(--border);background:var(--bg2);border-radius:12px;margin:14px 0}.sr-tabs button,.sr-button,.sr-primary{font:inherit;font-size:13px;font-weight:650;cursor:pointer;border:1px solid var(--border2);border-radius:9px;color:var(--t1);background:var(--glass);padding:10px 13px}.sr-tabs button{border-color:transparent}.sr-tabs button[aria-pressed=true]{background:var(--glow2);color:var(--acc);border-color:var(--border2)}.sr-tabs span{margin-left:7px;color:var(--t3)}.sr-button:hover{border-color:var(--acc)}.sr-primary{display:inline-block;background:var(--acc2);color:white;border-color:transparent;padding:12px 16px}.sr-primary:disabled,.sr-button:disabled,.sr-tabs button:disabled{opacity:.5;cursor:default}
      .sr-card{background:var(--glass);border:1px solid var(--border);border-radius:13px;padding:16px;margin:0 0 12px;min-width:0}.sr-card h3{font-size:15px;margin-bottom:14px;color:var(--t1)}.sr-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}.sr-wide{grid-column:1/-1}.sr-field{display:flex;flex-direction:column;gap:6px;min-width:0}.sr-field span,.sr-details dt{color:var(--t3);font-size:12px;font-weight:600}.sr-field input,.sr-field textarea,.sr-field select,.sr-search{box-sizing:border-box;min-width:0;width:100%;padding:11px 12px;border:1px solid var(--border2);border-radius:9px;background:var(--bg3);color:var(--t1);font:inherit;font-size:14px;outline:none}.sr-field input:focus,.sr-field textarea:focus,.sr-search:focus{border-color:var(--acc)}.sr-field textarea{resize:vertical}.sr-lookup{padding:0 0 14px;margin-bottom:14px;border-bottom:1px solid var(--border)}.sr-matches{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.sr-matches button{text-align:left;overflow-wrap:anywhere;max-width:100%}.sr-part{border:1px solid var(--border);border-radius:10px;padding:12px;margin:12px 0}.sr-part-head,.sr-signature-head,.sr-actions{display:flex;align-items:center;gap:8px;justify-content:space-between;margin-bottom:9px}.sr-actions .sr-search{flex:1}.sr-details dd{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;margin-top:3px}.sr-part-summary{display:flex;flex-direction:column;font-size:13px;gap:4px;padding:8px;border-bottom:1px solid var(--border)}.sr-part-summary span{color:var(--t3)}
      .sr-draft{display:flex;flex-direction:column;gap:8px}.sr-draft-actions{display:flex;flex-wrap:wrap;gap:8px}.sr-draft-status{font-size:12px;line-height:1.55;color:var(--acc)}
      .sr-date-row{display:flex;gap:6px;align-items:stretch;min-width:0}.sr-date-row input{flex:1;min-width:0;width:0}.sr-date-row .sr-pick{flex:none;padding:9px 10px;white-space:nowrap;display:flex;align-items:center;gap:4px}.sr-pick span{color:inherit}.sr-mode{align-self:flex-start;border:0;background:none;color:var(--acc);padding:3px 0;font:inherit;font-size:12px;cursor:pointer;text-decoration:underline;text-underline-offset:2px}.sr-mode:disabled{opacity:.5;cursor:default}
      .sr-signature{min-width:0}.sr-sign-pad{width:100%;display:block;aspect-ratio:3/1;background:#fff;border:1px solid #adb4c1;border-radius:9px;touch-action:none;user-select:none;cursor:crosshair}.sr-confirm{display:flex;align-items:flex-start;gap:8px;margin-top:16px;font-size:13px;line-height:1.5}.sr-confirm input{margin-top:3px;accent-color:var(--acc2)}.sr-history-row{width:100%;text-align:left;background:var(--glass);border:1px solid var(--border);border-radius:12px;color:var(--t1);padding:14px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;cursor:pointer;font:inherit}.sr-history-row div{display:flex;flex-direction:column;gap:4px;min-width:0;overflow-wrap:anywhere}.sr-history-row span{color:var(--green);font-size:11px;flex-shrink:0}.sr-history-row:hover{border-color:var(--acc)}
      @media(max-width:600px){.sr-shell{padding:4px 0 24px}.sr-header h2{font-size:21px}.sr-card{padding:13px}.sr-grid{grid-template-columns:1fr}.sr-primary{width:100%}.sr-actions{flex-wrap:wrap}.sr-actions .sr-search{flex-basis:100%}.sr-history-row{align-items:flex-start}.sr-field input,.sr-field select,.sr-field textarea,.sr-search{font-size:16px}}
    `}</style>
  </div>;
}
