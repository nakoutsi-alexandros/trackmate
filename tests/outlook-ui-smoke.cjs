const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
// Run only against the isolated local fixture build; never against a deployed site.
const base = 'http://127.0.0.1:3479';
const sample = { connected:true, needsReconnect:false, cursor:'2026-12-30T09:00:00Z', lastSync:'2026-12-30T09:05:00Z', autoCreate:false, writeEnabled:false, busy:false, counts:{review:1,ready:1}, records:[{key:'a'.repeat(64),state:'review',subject:'Δοκιμή υποστήριξης',from:'fixture@example.invalid',receivedAt:'2026-12-30T09:03:00Z',reason:'reply_or_forward',fields:{store:'Δοκιμαστικό κατάστημα',problem:'Το CashDro δεν δέχεται χαρτονομίσματα.'}},{key:'b'.repeat(64),state:'ready',subject:'Δοκιμή πλήρους αίτησης',from:'fixture@example.invalid',receivedAt:'2026-12-30T09:04:00Z',fields:{store:'Δοκιμαστικό 2',problem:'Πρόβλημα ελέγχου'}}]};
const user = role => ({username:'fixture',fullName:'Test User',role});
const cookie = role => { const p=Buffer.from(JSON.stringify(user(role))).toString('base64url'); return p+'.'+createHmac('sha256','dev-only-insecure-secret-change-me').update(p).digest('base64url'); };
(async()=>{
 const browser=await chromium.launch({headless:true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {})});
 async function setup(role,viewport){
  const ctx=await browser.newContext({viewport,serviceWorkers:'block'}); await ctx.addCookies([{name:'trackmate_session',value:cookie(role),url:base}]);
  const page=await ctx.newPage(); const calls=[]; const errors=[]; let statusFail=false; let summaryCounts={review:2,ready:1,pending:1,created:9,linked:8,non_ticket:12};
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==base) return route.abort();
   if(!u.pathname.startsWith('/api/')) return route.continue();
   calls.push([req.method(),u.pathname,req.postData()]);
   const res = x=>route.fulfill({status:200,json:x});
   if(u.pathname==='/api/auth/me')return res({user:user(role)});
   if(u.pathname==='/api/outlook-live'){
    if(req.method()==='POST')return res({success:true});
    if(u.searchParams.get('summary')==='1')return res({counts:summaryCounts});
    if(statusFail)return route.fulfill({status:503,json:{code:'storage_error'}});
    return res(sample);
   }
   if(u.pathname==='/api/outlook-live/start')return res({url:base+'/?tab=outlook&connected=1'});
   if(u.pathname==='/api/tickets')return res({tickets:[{ticketId:'TM-0042',store:'Fixture ticket',subject:'Fixture',problem:'Test',status:'Νέο',createdAt:'2026-12-30T09:00:00Z'}]});
   if(u.pathname==='/api/inventory')return res({inventory:[],movements:[]});
   if(u.pathname==='/api/version')return res({version:'fixture'});
   return res({});
  });
  return {ctx,page,calls,errors,fail:()=>statusFail=true, setCounts:counts=>summaryCounts=counts};
 }
 try {
  const d=await setup('admin',{width:1440,height:900});
  const p=d.page, layout=p.locator('.desktop-layout');
  await p.goto(base+'/outlook-live?connected=1'); await p.waitForURL('**/?tab=outlook&connected=1');
  await layout.getByText('Συνδεδεμένο',{exact:true}).waitFor();
  assert.equal(d.calls.filter(x=>x[1]==='/api/outlook-live'&&x[0]==='GET').length,1);
  assert(!d.calls.some(x=>x[1]==='/api/inventory'),'Outlook deep link triggered inventory');
  assert(await layout.locator('.sb-item.active').innerText().then(x=>x.includes('Tickets')));
  assert.equal(await layout.getByRole('button',{name:'Δημιουργία ticket',exact:true}).count(),0);
  assert(await layout.getByText('Δοκιμαστικό κατάστημα',{exact:true}).isVisible());
  await layout.getByRole('button',{name:/Έτοιμα για ticket/}).click(); await layout.getByText('Δοκιμή πλήρους αίτησης',{exact:true}).waitFor();
  await layout.getByRole('button',{name:/Έλεγχος νέων email/}).click(); await p.waitForTimeout(300);
  assert.equal(d.calls.filter(x=>x[1]==='/api/outlook-live'&&x[0]==='POST').length,1);
  if (process.env.OUTLOOK_UI_SCREENSHOTS) await p.screenshot({path:process.env.OUTLOOK_UI_SCREENSHOTS+'/outlook-dark.png'});
  await layout.locator('.sb-dark-btn').click(); await p.waitForTimeout(200);
  assert(await layout.evaluate(el=>el.classList.contains('light')));
  if (process.env.OUTLOOK_UI_SCREENSHOTS) await p.screenshot({path:process.env.OUTLOOK_UI_SCREENSHOTS+'/outlook-light.png'});
  d.fail(); await layout.getByRole('button',{name:'↻ Ανανέωση',exact:true}).click(); await layout.getByRole('alert').waitFor();
  assert(await layout.getByText('Δοκιμή πλήρους αίτησης',{exact:true}).isVisible(),'last successful queue lost');
  await layout.getByRole('button',{name:'← Tickets',exact:true}).click(); await p.waitForURL('**/?tab=tickets');
  await layout.getByText('Fixture ticket',{exact:false}).first().waitFor();
  const inboxButton=layout.getByRole('button',{name:/Εισερχόμενα Outlook/});
  await inboxButton.locator('.outlook-waiting-badge').getByText('4',{exact:true}).waitFor();
  assert.equal(d.calls.filter(x=>x[1]==='/api/outlook-live'&&x[0]==='POST').length,1,'badge must not sync');
  d.setCounts({created:10,linked:8,non_ticket:12});
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await inboxButton.locator('.outlook-waiting-badge').waitFor({state:'hidden'});
  d.setCounts({review:1});
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await inboxButton.locator('.outlook-waiting-badge').getByText('1',{exact:true}).waitFor();
  assert.equal(d.errors.length,0,d.errors.join('\n'));
  await d.ctx.close();
  const m=await setup('admin',{width:390,height:844}); const ml=m.page.locator('.mobile-layout');
  await m.page.goto(base+'/?tab=outlook'); await ml.getByText('Συνδεδεμένο',{exact:true}).waitFor();
  assert.equal(m.calls.filter(x=>x[1]==='/api/outlook-live'&&x[0]==='GET').length,1);
  assert(await ml.locator('.mob-nav-btn.active').innerText().then(x=>x.includes('Tickets')));
  assert(await m.page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1),'mobile horizontal page overflow');
  if (process.env.OUTLOOK_UI_SCREENSHOTS) await m.page.screenshot({path:process.env.OUTLOOK_UI_SCREENSHOTS+'/outlook-mobile.png'});
  await ml.getByRole('button',{name:'← Tickets',exact:true}).click();
  await ml.getByRole('button',{name:/Εισερχόμενα Outlook/}).locator('.outlook-waiting-badge').getByText('4',{exact:true}).waitFor();
  assert(await m.page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1),'mobile badge layout overflow');
  assert.equal(m.errors.length,0,m.errors.join('\n')); await m.ctx.close();
  const v=await setup('viewer',{width:1440,height:900});
  await v.page.goto(base+'/?tab=outlook'); await v.page.locator('.desktop-layout').getByText(/Η πρόσβαση στο Outlook είναι διαθέσιμη/).waitFor();
  await v.page.goto(base+'/?tab=tickets');
  await v.page.locator('.desktop-layout').getByText('Fixture ticket',{exact:false}).first().waitFor();
  assert.equal(await v.page.getByRole('button',{name:/Εισερχόμενα Outlook/}).count(),0);
  assert.equal(v.calls.filter(x=>x[1]==='/api/outlook-live').length,0);
  assert.equal(v.errors.length,0,v.errors.join('\n'));
  console.log('PASS desktop/mobile, theme, one status read, no inventory on deep links, filter, single sync, error preservation, Tickets return, pending badge counts/zero/focus/mobile, viewer guard');
  await v.ctx.close();
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
