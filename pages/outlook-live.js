import Head from 'next/head';
import {useEffect,useState} from 'react';
const LABELS={pending:'Σε αναμονή ανάγνωσης',review:'Προς έλεγχο',ready:'Έτοιμο για ticket',created:'Δημιουργήθηκε',non_ticket:'Δεν είναι ticket',linked:'Συνδέθηκε'};
const FIELDS={store:'Κατάστημα',address:'Διεύθυνση',postalCode:'ΤΚ',contactName:'Υπεύθυνος',contactPhone:'Τηλέφωνο',serialNumber:'Σειριακός',problem:'Πρόβλημα'};
const errors={disabled:'Η λειτουργία δεν είναι ενεργή.',unauthorized:'Δεν επιτρέπεται η πρόσβαση.',configuration:'Λείπει η ρύθμιση παραγωγής.',busy:'Υπάρχει ενεργός ή εκκρεμής συγχρονισμός.',reconnect:'Απαιτείται επανασύνδεση με Outlook.',graph_retry:'Το Outlook δεν είναι προσωρινά διαθέσιμο.',invalid_decision:'Η ενέργεια δεν επιτρέπεται για αυτό το μήνυμα.'};
export default function OutlookLive(){
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[filter,setFilter]=useState('review');
  async function load(){try{const r=await fetch('/api/outlook-live',{cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(errors[d.code]||'Δεν ήταν δυνατή η φόρτωση.');setData(d);setError('');}catch(e){setError(e.message);}}
  useEffect(()=>{load();},[]);
  async function action(kind,payload={}){
    setBusy(true);setError('');
    try{
      const r=await fetch('/api/outlook-live'+(kind==='connect'?'/start':''),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:kind,...payload})});
      const d=await r.json();if(!r.ok)throw Error(errors[d.code]||'Η ενέργεια απέτυχε.');
      if(kind==='connect'){location.assign(d.url);return;}await load();
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const time=t=>t?new Date(t).toLocaleString('el-GR'):'—';
  return <><Head><title>TrackMate · Outlook</title><meta name="robots" content="noindex,nofollow"/></Head>
  <main><a href="/?tab=tickets">← Tickets</a><h1>Εισερχόμενα Outlook</h1>
   <section><p>Τα email εισάγονται χωρίς AI. Αμφίβολα αιτήματα και απαντήσεις παραμένουν προς έλεγχο.</p>
   <p><b>{data?.needsReconnect?'Χρειάζεται επανασύνδεση':data?.connected?'Συνδεδεμένο':'Μη συνδεδεμένο'}</b> {data?.autoCreate?'· Αυτόματη δημιουργία ενεργή':data?.writeEnabled?'· Δημιουργία μόνο μετά από έλεγχο':'· Μόνο ουρά, χωρίς εγγραφή tickets'}</p>
   <p>Τελευταίος επιτυχής έλεγχος: {time(data?.lastSync)} · Ελεγμένα έως: {time(data?.cursor)}</p>
   {data?.lastResult?.ok===false&&<p role="alert">{errors[data.lastResult.code]||'Ο τελευταίος έλεγχος απέτυχε.'}</p>}
   <button disabled={busy||!data||data.busy} onClick={()=>action('connect')}>{data?.connected?'Επανασύνδεση':'Σύνδεση Outlook'}</button>
   <button disabled={busy||!data?.connected||data?.busy} onClick={()=>action('sync')}>Έλεγχος νέων email</button>
   <button disabled={busy} onClick={load}>Ανανέωση</button>
   {error&&<p role="alert">{error}</p>}</section>
   <section><h2>Ουρά email</h2><p>Εμφανίζονται έως 200 τελευταίες καταχωρήσεις. Όλες παραμένουν στο αρχείο εισαγωγής.</p>
    {Object.entries(LABELS).map(([v,label])=><button key={v} aria-pressed={filter===v} onClick={()=>setFilter(v)}>{label} ({data?.counts?.[v]||0})</button>)}
    {data?.records?.filter(r=>r.state===filter).map(r=><article key={r.key}><h3>{r.subject||'(Χωρίς θέμα)'}</h3>
      <p>{r.from} · {time(r.receivedAt)} {r.ticketId&&'· '+r.ticketId}</p>
      {Object.entries(FIELDS).filter(([k])=>r.fields?.[k]).map(([k,label])=><p key={k}><b>{label}:</b> {r.fields[k]}</p>)}
      {r.reason==='reply_or_forward'&&<p>Απάντηση ή προώθηση: ελέγξτε το αρχικό ticket.</p>}
      {['unexpected_body','message_unavailable'].includes(r.reason)&&<p>Το μήνυμα χρειάζεται χειροκίνητο έλεγχο στο Outlook.</p>}
      {['review','ready','non_ticket'].includes(r.state)&&<div>
        {data?.writeEnabled&&r.fields?.problem&&r.reason!=='reply_or_forward'&&<button disabled={busy} onClick={()=>action('decide',{key:r.key,decision:'ticket'})}>Δημιουργία ticket</button>}
        <button disabled={busy} onClick={()=>action('decide',{key:r.key,decision:'link'})}>Σύνδεση με υπάρχον ticket</button>
        <button disabled={busy} onClick={()=>action('decide',{key:r.key,decision:'non_ticket'})}>Δεν είναι ticket</button>
        <button disabled={busy} onClick={()=>action('decide',{key:r.key,decision:'retry'})}>Νέος έλεγχος</button>
      </div>}
    </article>)}
    {!data?.records?.some(r=>r.state===filter)&&<p>Δεν υπάρχουν καταχωρήσεις σε αυτήν την κατηγορία.</p>}
   </section>
  </main><style jsx>{`main{font:15px/1.5 system-ui,sans-serif;max-width:980px;margin:auto;padding:20px;color:#23243b}section,article{background:#fff;border:1px solid #e6e2f0;border-radius:12px;padding:15px;margin:12px 0;overflow-wrap:anywhere}button{border:1px solid #c8c0dc;background:#fff;border-radius:8px;padding:8px 12px;margin:4px;cursor:pointer}button[aria-pressed=true]{background:#6941c6;color:white}button:disabled{opacity:.5}p{white-space:pre-wrap}[role=alert]{color:#a03928}`}</style></>;
}
