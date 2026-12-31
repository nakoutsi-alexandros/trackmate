import { useCallback, useEffect, useRef, useState } from 'react';
import { demoFetch as fetch } from '../lib/redesignDemoClient';

const LABELS = {
  review: 'Προς έλεγχο', ready: 'Έτοιμα για ticket', pending: 'Σε αναμονή',
  created: 'Δημιουργήθηκαν', linked: 'Συνδέθηκαν', non_ticket: 'Δεν είναι ticket',
};
const QUEUE_GROUPS = {
  pending: { label: 'Εκκρεμότητες', states: ['review', 'ready', 'pending'] },
  history: { label: 'Ιστορικό', states: ['created', 'linked', 'non_ticket'] },
};
const queueCount = (counts, states) => states.reduce((sum, state) =>
  sum + (Number.isSafeInteger(counts?.[state]) && counts[state] > 0 ? counts[state] : 0), 0);
const STATUS_CLASS = {
  review: 'st-missing', ready: 'st-new', pending: 'st-progress',
  created: 'st-progress', linked: 'st-closed', non_ticket: 'st-closed',
};
const FIELDS = {
  store: 'Κατάστημα', address: 'Διεύθυνση', postalCode: 'ΤΚ',
  contactName: 'Υπεύθυνος', contactPhone: 'Τηλέφωνο',
  serialNumber: 'Σειριακός', problem: 'Πρόβλημα',
};
const ERRORS = {
  disabled: 'Η λειτουργία δεν είναι ενεργή.',
  unauthorized: 'Δεν επιτρέπεται η πρόσβαση.',
  configuration: 'Λείπει η ρύθμιση παραγωγής.',
  busy: 'Υπάρχει ενεργός ή εκκρεμής συγχρονισμός.',
  reconnect: 'Απαιτείται επανασύνδεση με Outlook.',
  graph_retry: 'Το Outlook δεν είναι προσωρινά διαθέσιμο.',
  invalid_decision: 'Η ενέργεια δεν επιτρέπεται για αυτό το μήνυμα.',
  storage_error: 'Δεν ήταν δυνατή η πρόσβαση στο αρχείο εισαγωγής. Δοκιμάστε ξανά αργότερα.',
  wrong_sheet: 'Το αρχείο εισαγωγής δεν έχει τη σωστή ρύθμιση.',
  token_error: 'Η σύνδεση Microsoft δεν ολοκληρώθηκε. Δοκιμάστε ξανά.',
  demo_connection: 'Η σύνδεση με πραγματικό Outlook δεν επιτρέπεται στη δοκιμή.',
};
const messageFor = (code, fallback) => typeof code === 'string' && Object.hasOwn(ERRORS, code) ? ERRORS[code] : fallback;
const time = value => value ? new Date(value).toLocaleString('el-GR') : '—';

// Home renders desktop and mobile layouts simultaneously. Keep all network
// requests, filters and in-flight locking in one hook, above both layouts.
export function useOutlookLive(active) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('pending');
  const working = useRef(false);

  const read = useCallback(async () => {
    const r = await fetch('/api/outlook-live', { cache: 'no-store' });
    const d = await r.json();
    if (!r.ok) throw Error(messageFor(d.code, 'Δεν ήταν δυνατή η φόρτωση.'));
    setData(d);
  }, []);

  const load = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try { await read(); }
    catch (e) { setError(e.message); }
    finally { working.current = false; setBusy(false); }
  }, [read]);

  useEffect(() => {
    if (active) load();
    else { setData(null); setError(''); }
  }, [active, load]);

  const action = async (kind, payload = {}) => {
    if (!active || working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/outlook-live' + (kind === 'connect' ? '/start' : ''), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: kind, ...payload }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(messageFor(d.code, 'Η ενέργεια απέτυχε.'));
      if (kind === 'connect') { window.location.assign(d.url); return; }
      await read();
    } catch (e) { setError(e.message); }
    finally { working.current = false; setBusy(false); }
  };

  return { data, error, busy, filter, setFilter, load, action };
}

// Read only the queue totals while the Tickets view is visible. This does
// not poll Microsoft Graph or create tickets. The scheduler still owns sync.
export function useOutlookBadge(active) {
  const [count, setCount] = useState(null);
  useEffect(() => {
    setCount(null);
    if (!active) return;
    let controller = null;
    let stopped = false;
    const refresh = async () => {
      if (stopped || controller || document.visibilityState === 'hidden') return;
      controller = new AbortController();
      try {
        const response = await fetch('/api/outlook-live?summary=1', {
          cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const {counts} = await response.json();
        if (!counts || typeof counts !== 'object') throw Error();
        const pending = queueCount(counts, QUEUE_GROUPS.pending.states);
        if (!stopped) setCount(pending);
      } catch {
        // Keep the last known total through transient failures; a later
        // successful read will update it.
      } finally { controller = null; }
    };
    refresh();
    const timer = setInterval(refresh, 120_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      stopped = true;
      controller?.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [active]);
  return active ? count : null;
}

export default function OutlookLivePanel({ model, onBack, onSettings, callbackError, authorized }) {
  const { data, error, busy, filter, setFilter, load, action } = model;
  const group = QUEUE_GROUPS[filter];
  const records = data?.records?.filter(r => group.states.includes(r.state)) || [];
  const total = queueCount(data?.counts, group.states);
  const connection = !data ? 'Έλεγχος σύνδεσης' : data.needsReconnect
    ? 'Χρειάζεται επανασύνδεση' : data.connected ? 'Συνδεδεμένο' : 'Μη συνδεδεμένο';
  const connectionClass = data?.connected && !data.needsReconnect ? 'st-new' : 'st-missing';
  const callbackMessage = typeof callbackError === 'string'
    ? messageFor(callbackError, 'Η σύνδεση Microsoft δεν ολοκληρώθηκε.') : '';
  return (
    <div className="fade-in tk-page outlook-page">
      <div className="tk-header outlook-header">
        <div>
          <div className="tk-title">Εισερχόμενα Outlook</div>
          <div className="tk-subtitle">Διαχείριση αιτημάτων υποστήριξης μέσω email</div>
        </div>
        <div className="tk-header-actions">
          <button type="button" className="tk-btn" onClick={onBack}>← Tickets</button>
          {authorized && <button type="button" className="tk-btn" onClick={load} disabled={busy}>↻ Ανανέωση</button>}
        </div>
      </div>
      {!authorized ? <div className="tk-empty">{authorized === null ? 'Φόρτωση…' : 'Η πρόσβαση στο Outlook είναι διαθέσιμη μόνο στον εξουσιοδοτημένο διαχειριστή.'}</div> : <>
        {(error || callbackMessage) && <div className="error-banner" role="alert">⚠️ {error || callbackMessage}</div>}
        <section className="tk-detail outlook-connection" aria-label="Κατάσταση Outlook">
          <div className="tk-detail-head outlook-connection-head">
            <div>
              <div className="tk-detail-id-row"><span className={'tk-status ' + connectionClass}>{connection}</span></div>
              <div className="tk-subtitle">{data?.demo ? 'Δοκιμαστικά δεδομένα · χωρίς πραγματικό Outlook' : data?.autoCreate ? 'Αυτόματη δημιουργία ενεργή' : data?.writeEnabled ? 'Δημιουργία μόνο μετά από έλεγχο' : 'Χωρίς δημιουργία tickets'}</div>
              <div className="tk-subtitle">Τελευταίος επιτυχής έλεγχος: {time(data?.lastSync)}</div>
            </div>
            {onSettings && <button type="button" className="tk-btn" onClick={onSettings}>Ρυθμίσεις Outlook</button>}
          </div>
          {data?.needsReconnect && <div className="tk-missing-banner">Χρειάζεται επανασύνδεση από τις ρυθμίσεις.</div>}
          {data?.busy && <div className="tk-subtitle">Υπάρχει ενεργός ή εκκρεμής συγχρονισμός.</div>}
          {data?.lastResult?.ok === false && <div className="error-banner" role="alert">{messageFor(data.lastResult.code, 'Ο τελευταίος έλεγχος απέτυχε.')}</div>}
        </section>

        <div className="outlook-queue-heading">
          <h2>Ουρά email</h2>
        </div>
        <div className="tk-segment outlook-tabs" role="group" aria-label="Ουρά email">
          {Object.entries(QUEUE_GROUPS).map(([v, item]) => {
            const count = queueCount(data?.counts, item.states);
            return <button type="button" key={v}
              className={'tk-seg ' + (v === 'pending' ? 'st-new' : 'st-closed') + (filter === v ? ' active' : '')}
              aria-pressed={filter === v} disabled={!data} onClick={() => setFilter(v)}>
              <span>{item.label}</span>
              <span className={v === 'pending' && count > 0 ? 'outlook-waiting-badge' : 'outlook-tab-count'}>{data ? count : '—'}</span>
            </button>;
          })}
        </div>
        {data && total > records.length && <p className="outlook-limit">Εμφανίζονται {records.length} από {total} καταχωρήσεις.</p>}
        <div className="outlook-records" aria-live="polite">
          {records.map(r => <article className="tk-detail outlook-record" key={r.key}>
            <div className="tk-detail-head">
              <div className="outlook-record-title">
                <div className="tk-detail-id-row">
                  <span className={'tk-status ' + STATUS_CLASS[r.state]}>{LABELS[r.state]}</span>
                  {r.ticketId && <span className="tk-id">{r.ticketId}</span>}
                </div>
                <h3 className="tk-detail-store">{r.subject || '(Χωρίς θέμα)'}</h3>
                <p className="tk-item-meta">{r.from} · {time(r.receivedAt)}</p>
              </div>
            </div>
            <div className="outlook-fields">
              {Object.entries(FIELDS).filter(([k]) => r.fields?.[k]).map(([k, label]) =>
                <div className={k === 'problem' ? 'outlook-field problem' : 'outlook-field'} key={k}>
                  <span>{label}</span><strong>{r.fields[k]}</strong>
                </div>)}
            </div>
            {r.reason === 'reply_or_forward' && <div className="tk-missing-banner">Απάντηση ή προώθηση: ελέγξτε το αρχικό ticket.</div>}
            {['unexpected_body','message_unavailable'].includes(r.reason) && <div className="tk-missing-banner">Το μήνυμα χρειάζεται χειροκίνητο έλεγχο στο Outlook.</div>}
            {['review','ready','non_ticket'].includes(r.state) && <div className="tk-quick outlook-actions">
              <button type="button" className="tk-btn" disabled={busy || data.busy} onClick={() => action('decide', {key:r.key, decision:'link'})}>Σύνδεση με υπάρχον ticket</button>
              <button type="button" className="tk-btn" disabled={busy || data.busy} onClick={() => action('decide', {key:r.key, decision:'non_ticket'})}>Δεν είναι ticket</button>
              <button type="button" className="tk-btn" disabled={busy || data.busy} onClick={() => action('decide', {key:r.key, decision:'retry'})}>Νέος έλεγχος</button>
              {data.writeEnabled && r.fields?.problem && r.reason !== 'reply_or_forward' &&
                <button type="button" className="tk-btn primary" disabled={busy || data.busy} onClick={() => action('decide', {key:r.key, decision:'ticket'})}>Δημιουργία ticket</button>}
            </div>}
          </article>)}
          {records.length === 0 && <div className="tk-empty">{!data ? (busy ? 'Φόρτωση…' : 'Δεν ήταν δυνατή η φόρτωση της ουράς.') : (filter === 'pending' ? 'Δεν υπάρχουν εκκρεμή email.' : 'Δεν υπάρχουν καταχωρήσεις στο ιστορικό.')}</div>}
        </div>
      </>}
    </div>
  );
}

// Technical controls are deliberately separated from the everyday ticket queue.
export function OutlookTechnicalSettings({ model, authorized, callbackError }) {
  const {data,error,busy,load,action}=model;
  if(!authorized) return null;
  const connection = !data ? 'Έλεγχος σύνδεσης' : data.needsReconnect
    ? 'Χρειάζεται επανασύνδεση' : data.connected ? 'Συνδεδεμένο' : 'Μη συνδεδεμένο';
  const connectionClass = data?.connected && !data.needsReconnect ? 'st-new' : 'st-missing';
  const callbackMessage = typeof callbackError === 'string'
    ? messageFor(callbackError, 'Η σύνδεση Microsoft δεν ολοκληρώθηκε.') : '';
  return <section className="tk-page outlook-page" aria-label="Ρυθμίσεις Outlook">
    <div className="tk-header"><div><h2 className="tk-title">Ρυθμίσεις Outlook</h2><p className="tk-subtitle">Τεχνική διαχείριση σύνδεσης email</p></div><button type="button" className="tk-btn" onClick={load} disabled={busy}>↻ Ανανέωση</button></div>
    {(error || callbackMessage) && <div className="error-banner" role="alert">⚠️ {error || callbackMessage}</div>}
        <section className="tk-detail outlook-connection">
          <div className="tk-detail-head outlook-connection-head">
            <div>
              <div className="tk-detail-id-row"><span className={'tk-status ' + connectionClass}>{connection}</span></div>
              <div className="tk-detail-store">Σύνδεση Microsoft Outlook</div>
              <div className="tk-subtitle">{data?.autoCreate ? 'Αυτόματη δημιουργία ενεργή' : data?.writeEnabled ? 'Δημιουργία μόνο μετά από έλεγχο' : 'Δοκιμαστική λειτουργία · Χωρίς δημιουργία tickets'}</div>
            </div>
            <div className="tk-header-actions">
              <button type="button" className="tk-btn" disabled={busy || !data || data.busy || data.demo} onClick={() => action('connect')}>
                {data?.connected ? 'Επανασύνδεση' : 'Σύνδεση Outlook'}
              </button>
              <button type="button" className="tk-btn primary" disabled={busy || !data?.connected || data?.needsReconnect || data?.busy} onClick={() => action('sync')}>
                {busy ? 'Επεξεργασία…' : '↻ Έλεγχος νέων email'}
              </button>
            </div>
          </div>
          <div className="outlook-timestamps">
            <div><span>Τελευταίος επιτυχής έλεγχος</span><strong>{time(data?.lastSync)}</strong></div>
            <div><span>Ελεγμένα έως</span><strong>{time(data?.cursor)}</strong></div>
          </div>
          {data?.busy && <div className="tk-subtitle">Υπάρχει ενεργός ή εκκρεμής συγχρονισμός.</div>}
          {data?.lastResult?.ok === false && <div className="error-banner" role="alert">{messageFor(data.lastResult.code, 'Ο τελευταίος έλεγχος απέτυχε.')}</div>}
        </section>
    {data?.demo && <div className="tk-missing-banner">ΔΟΚΙΜΗ: ο έλεγχος email προσομοιώνεται. Δεν υπάρχει εξωτερική σύνδεση.</div>}
  </section>;
}
