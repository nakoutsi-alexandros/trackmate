import { useEffect, useState } from 'react';
import Head from 'next/head';

const LABELS={store:'Κατάστημα',address:'Διεύθυνση',postalCode:'Τ.Κ.',contactName:'Υπεύθυνος',contactPhone:'Τηλέφωνο',serialNumber:'Σειριακός',problem:'Πρόβλημα',ip:'IP',courier:'Μεταφορική',storeRemarks:'Παρατηρήσεις'};
const ERRORS={invalid_state:'Η σύνδεση έληξε. Δοκιμάστε ξανά.',token_error:'Η Microsoft δεν ολοκλήρωσε τη σύνδεση. Ελέγξτε την καταχώριση και την έγκριση της εφαρμογής.',reconnect:'Χρειάζεται νέα σύνδεση.',configuration:'Λείπουν ρυθμίσεις της δοκιμαστικής έκδοσης.',busy:'Υπάρχει ενεργός ή εκκρεμής συγχρονισμός.',storage_error:'Πρόβλημα στην αποθήκευση της σύνδεσης.',wrong_sheet:'Η σύνδεση επιτρέπεται μόνο στο δοκιμαστικό φύλλο.'};
async function request(path='',body) {
  const res=await fetch(`/api/outlook-pilot${path}`,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  const data=await res.json().catch(()=>({})); if(!res.ok) throw new Error(data.error||'Προσωρινό σφάλμα.'); return data;
}
export default function OutlookPilot() {
  const [status,setStatus]=useState(null), [busy,setBusy]=useState(false), [error,setError]=useState(''), [notice,setNotice]=useState('');
  const load=async()=>{try{setStatus(await request());}catch(e){setError(e.message);}};
  useEffect(()=>{const q=new URLSearchParams(location.search); if(q.has('connected'))setNotice('Η σύνδεση καταχωρίστηκε. Στείλτε τώρα ένα νέο δοκιμαστικό email.'); if(q.has('error'))setError(ERRORS[q.get('error')]||'Η σύνδεση δεν ολοκληρώθηκε.'); if(location.search)window.history.replaceState(null,'','/outlook-pilot'); load();},[]);
  async function action(kind,details={}){setBusy(true);setError('');setNotice('');try{
    if(kind==='connect'){const r=await request('/start',{}); location.assign(r.url); return;}
    const r=await request('',{action:kind,...details});
    setNotice(kind==='disconnect'?'Η αποθηκευμένη σύνδεση αφαιρέθηκε.':kind==='decide'?`Η καταχώρηση μετακινήθηκε: ${r.status}.`:`${r.created} νέα tickets · ${r.review??0} προς έλεγχο · ${r.nonTicket??0} δεν είναι ticket · ${r.duplicates} ήδη καταχωρισμένα · ${r.incomplete} ελλιπή · ${r.ignored} εκτός δοκιμής`);
  }catch(e){setError(e.message);}finally{await load();setBusy(false);}}
  const connected=status?.connected&&!status.needsReconnect;
  const [view,setView]=useState('tickets');
  const records=status?.[view]??[];
  const card=(t)=><article key={t.ticketId} className="ticket"><div className="ticketTop"><strong>{t.subject}</strong><span className={t.status==='Νέο'?'new':'missing'}>{t.status}</span></div><p className="small">{new Date(t.receivedAt).toLocaleString('el-GR')} · {t.ticketId}</p><dl>{Object.entries(LABELS).map(([field,label])=><div key={field}><dt>{label}</dt><dd>{t[field]||'—'}</dd></div>)}</dl>{t.missing && t.status!=='Δεν είναι ticket'&&<p className="error">Λείπουν: {t.missing.split(', ').map(k=>LABELS[k]||k).join(', ')}</p>}
    {view!=='tickets'&&<div className="actions"><button disabled={busy||status.busy} onClick={()=>action('decide',{ticketId:t.ticketId,decision:'ticket'})}>Δημιουργία δοκιμαστικού ticket</button>{view==='queue'?<button className="secondary" disabled={busy||status.busy} onClick={()=>action('decide',{ticketId:t.ticketId,decision:'non_ticket'})}>Δεν είναι ticket</button>:<button className="secondary" disabled={busy||status.busy} onClick={()=>action('decide',{ticketId:t.ticketId,decision:'review'})}>Προς έλεγχο</button>}</div>}
    </article>;
  return <><Head><title>TrackMate · Δοκιμή Outlook</title><meta name="robots" content="noindex,nofollow"/><meta name="viewport" content="width=device-width, initial-scale=1"/></Head>
    <main className="pilot">
      <header><a href="/?tab=tickets">← Tickets</a><span>ΔΟΚΙΜΑΣΤΙΚΗ ΕΚΔΟΣΗ</span></header>
      <section className="panel"><h1>Σύνδεση με Outlook</h1><p>Μόνο ανάγνωση. Εισάγονται αποκλειστικά νέα email από τον δοκιμαστικό αποστολέα με <b>[TEST]</b> οπουδήποτε ή <b>- TEST</b> στο τέλος του θέματος (πεζά ή κεφαλαία). Το υπόλοιπο θέμα και το σώμα μπορούν να είναι σε φυσικό κείμενο. Η ταξινόμηση γίνεται με κανόνες, χωρίς AI. Κάθε επιτρεπόμενο δοκιμαστικό email καταχωρίζεται είτε ως ticket, είτε προς έλεγχο, είτε ως άσχετο. Απαντήσεις και προωθήσεις αγνοούνται. Τα πραγματικά tickets δεν επηρεάζονται.</p>
      <div className="status"><span className={connected?'dot green':'dot'} />{connected?'Συνδεδεμένο':status?.needsReconnect?'Χρειάζεται νέα σύνδεση':status?'Δεν έχει συνδεθεί':'Έλεγχος ρυθμίσεων…'}</div>
      {status?.connectedAt && <p className="small">Μόνο μηνύματα που ελήφθησαν μετά τη σύνδεση.</p>}
      {status?.lastSync && <p className="small">Τελευταίος επιτυχής έλεγχος: {new Date(status.lastSync).toLocaleString('el-GR')}</p>}
      {status?.lastResult?.ok===false && <p className="small">Τελευταίος έλεγχος: {ERRORS[status.lastResult.code]||'Δεν ολοκληρώθηκε.'}</p>}
      {status?.lastResult?.ok && <p className="small">Τελευταίο αποτέλεσμα: {status.lastResult.created} νέα tickets, {status.lastResult.review??0} προς έλεγχο, {status.lastResult.nonTicket??0} άσχετα, {status.lastResult.duplicates} ήδη καταχωρισμένα, {status.lastResult.incomplete} ελλιπή, {status.lastResult.ignored??0} εκτός δοκιμής.</p>}
      {status?.lastResult?.ignoredReasons && <p className="small">Αιτίες: {status.lastResult.ignoredReasons.unmarked} χωρίς δοκιμαστική σήμανση, {status.lastResult.ignoredReasons.reply} απαντήσεις/προωθήσεις, {status.lastResult.ignoredReasons.scope} εκτός επιτρεπόμενου πεδίου.</p>}
      <div className="actions"><button disabled={busy||!status||status.busy} onClick={()=>action('connect')}>{connected?'Επανασύνδεση Outlook':'Σύνδεση με Outlook'}</button><button disabled={busy||!connected||status.busy} className="secondary" onClick={()=>action('sync')}>Έλεγχος νέων email</button><button disabled={busy||!status?.connected||status.busy} className="secondary" onClick={()=>action('disconnect')}>Αποσύνδεση</button><button className="secondary" disabled={busy} onClick={load}>Ανανέωση κατάστασης</button></div>
      {status?.busy&&<p className="small">Υπάρχει ενεργός ή εκκρεμής συγχρονισμός.</p>}
      {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}
      </section>
      <section className="panel"><h2>Δοκιμαστική εισαγωγή email</h2>
      <div className="tabs" role="group" aria-label="Κατηγορία email">{[['tickets','Tickets'],['queue','Προς έλεγχο'],['nonTickets','Δεν είναι ticket']].map(([key,label])=><button key={key} aria-pressed={view===key} className={view===key?'':'secondary'} onClick={()=>setView(key)}>{label} ({status?.[key]?.length??0})</button>)}</div>
      {view==='queue'&&<p className="small">Αμφίβολα email παραμένουν εδώ μέχρι να επιλέξετε τι θα γίνουν. Δεν δημιουργείται ticket αυτόματα.</p>}
      {view==='nonTickets'&&<p className="small">Τα email που κατατάχθηκαν ως άσχετα διατηρούνται για επανέλεγχο.</p>}
      {status&&records.length===0&&<p>Δεν υπάρχουν καταχωρήσεις σε αυτήν την κατηγορία.</p>}
      {records.map(card)}
      </section>
    </main>
    <style jsx>{`
      .pilot{max-width:920px;margin:0 auto;padding:24px;color:#23243b;font:15px/1.5 system-ui,sans-serif}header{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}header span{font-size:11px;font-weight:800;letter-spacing:1px;color:#9a640b}a{color:#6941c6;text-decoration:none;font-weight:600}.panel{border:1px solid #e6e2f0;border-radius:16px;background:white;padding:22px;margin-bottom:18px;box-shadow:0 6px 26px #25204f08}h1{font-size:24px;margin:0 0 8px}h2{font-size:19px;margin:0 0 12px}p{margin:8px 0}.status{display:flex;align-items:center;gap:8px;font-weight:700;margin:18px 0 6px}.dot{width:10px;height:10px;border-radius:50%;background:#c59b4b}.green{background:#159a69}.small{font-size:13px;color:#697086}.tabs{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}button{background:#6941c6;color:white;border:1px solid transparent;cursor:pointer;padding:9px 14px;border-radius:9px;font-weight:700}.secondary{background:white;border-color:#dad5ea;color:#4a4063}button:disabled{opacity:.5;cursor:default}.error,.notice{border-radius:8px;padding:10px 12px;background:#fff0eb;color:#9c3120}.notice{background:#e8f7ed;color:#146440}.ticket{border:1px solid #e6e2f0;border-radius:12px;padding:15px;margin-top:12px}.ticketTop{display:flex;justify-content:space-between;gap:8px;align-items:center;overflow-wrap:anywhere}.ticketTop span{padding:3px 8px;border-radius:16px;font-size:12px;white-space:nowrap}.new{background:#e9e3ff;color:#5a35b5}.missing{background:#fff0cd;color:#8f5e00}dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:0}dt{font-size:12px;color:#747587;font-weight:700}dd{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:500px){.pilot{padding:12px}.panel{padding:16px}.actions button{width:100%}.ticketTop{align-items:flex-start;flex-direction:column}}
    `}</style>
    <style jsx global>{`body{background:#f6f5fa;margin:0}`}</style>
  </>;
}
