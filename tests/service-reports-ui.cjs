const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createHmac}=require('node:crypto');
const base='http://127.0.0.1:3481';
const user=role=>({username:'fixture',fullName:'Fixture Staff',role});
const token=role=>{const p=Buffer.from(JSON.stringify({...user(role),v:1,credentialVersion:'a'.repeat(43),iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,maxExp:Math.floor(Date.now()/1000)+7200})).toString('base64url');return p+'.'+createHmac('sha256',process.env.COOKIE_SECRET||'fixture-redesign-cookie-secret-for-local-test-only').update(p).digest('base64url');};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 async function setup(role,viewport,touch=false){
  const ctx=await browser.newContext({viewport,serviceWorkers:'block',hasTouch:touch,isMobile:touch});
  await ctx.addCookies([{name:'trackmate_session',value:token(role),url:base}]);
  const page=await ctx.newPage(),errors=[],calls=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==base&&u.protocol!=='about:')return r.abort();
    if(!u.pathname.startsWith('/api/'))return r.continue();
    calls.push(u.pathname);
    if(u.pathname==='/api/service-reports')return r.continue();
    const data=u.pathname==='/api/auth/me'?{user:user(role)}:u.pathname==='/api/inventory'?{inventory:[],movements:[]}:u.pathname==='/api/tickets'?{tickets:[]}:u.pathname==='/api/stores'?{stores:[],storeDetails:[]}:u.pathname==='/api/version'?{version:'fixture'}:{};
    return r.fulfill({status:200,json:data});
  });
  return {ctx,page,errors,calls};
 }
 async function draw(page,pad,touch){
  await pad.scrollIntoViewIfNeeded();const box=await pad.boundingBox();const pts=[[.12,.35],[.35,.72],[.58,.2],[.83,.65]];
  if(touch){
    const cdp=await page.context().newCDPSession(page);
    for(let i=0;i<pts.length;i++)await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x:box.x+box.width*pts[i][0],y:box.y+box.height*pts[i][1]}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
  }else{
    await page.mouse.move(box.x+box.width*pts[0][0],box.y+box.height*pts[0][1]);await page.mouse.down();
    for(const [x,y] of pts.slice(1))await page.mouse.move(box.x+box.width*x,box.y+box.height*y,{steps:8});
    await page.mouse.up();
  }
 }
 try{
  for(const mobile of [false,true]){
   const {ctx,page,errors,calls}=await setup('admin',mobile?{width:390,height:844}:{width:1440,height:900},mobile);
   const layout=page.locator(mobile?'.mobile-layout':'.desktop-layout');
   await page.goto(base+'/?tab=service-reports');await layout.getByText('ΔΟΚΙΜΑΣΤΙΚΗ ΕΚΔΟΣΗ',{exact:true}).waitFor();
   assert(!calls.some(x=>x==='/api/inventory'||x==='/api/tickets'),'Demo deep link accessed unrelated data');
   await layout.getByRole('button',{name:'Έλεγχος στοιχείων και υπογραφές →'}).click();await layout.getByRole('alert').waitFor();
   await layout.getByPlaceholder('Κατάστημα, serial ή αριθμός ticket').fill('TEST-001');await layout.getByRole('button',{name:/Ticket TEST-001/}).click();
   assert.equal(await layout.getByLabel('Επωνυμία / κατάστημα *',{exact:true}).inputValue(),'Δοκιμαστικό κατάστημα');
   // Explicit picker button invokes the native control, manual mode keeps plain text entry.
   const date=layout.getByLabel('Ημερομηνία *',{exact:true}),start=layout.getByLabel('Έναρξη εργασίας *',{exact:true}),end=layout.getByLabel('Λήξη εργασίας *',{exact:true});
   for(const [field,name,type] of [[date,'Ημερομηνία','date'],[start,'Έναρξη εργασίας','time'],[end,'Λήξη εργασίας','time']]){
     assert.equal(await field.getAttribute('type'),type);
     await field.evaluate(el=>{el.showPicker=()=>{el.dataset.pickerOpened='true';};});
     await layout.getByRole('button',{name:(type==='date'?'Άνοιγμα ημερολογίου: ':'Άνοιγμα ρολογιού: ')+name,exact:true}).click();
     assert.equal(await field.getAttribute('data-picker-opened'),'true');
   }
   await date.fill('2026-12-30');await start.fill('10:00');await end.fill('11:00');
   await layout.getByRole('button',{name:'Πληκτρολόγηση: Ημερομηνία',exact:true}).click();
   assert.equal(await date.inputValue(),'30/12/2026');await date.fill('31/12/2026');
   await layout.getByRole('button',{name:'Επιλογή: Ημερομηνία',exact:true}).click();assert.equal(await date.inputValue(),'2026-12-31');
   await layout.getByRole('button',{name:'Πληκτρολόγηση: Έναρξη εργασίας',exact:true}).click();await start.fill('9:30');
   await layout.getByRole('button',{name:'Επιλογή: Έναρξη εργασίας',exact:true}).click();assert.equal(await start.inputValue(),'09:30');
   await layout.getByRole('button',{name:'Πληκτρολόγηση: Λήξη εργασίας',exact:true}).click();await end.fill('11:05');
   await layout.getByRole('button',{name:'Πληκτρολόγηση: Ημερομηνία',exact:true}).click();await date.fill('31/12/2026');
   await layout.getByLabel('Είδος εργασιών / τι έγινε *',{exact:true}).fill('Δοκιμαστική επισκευή');
   await layout.getByRole('button',{name:'+ Προσθήκη γραμμής'}).click();await layout.getByLabel('Περιγραφή',{exact:true}).fill('Δοκιμαστικό ανταλλακτικό');await layout.getByLabel('Τιμή (€)',{exact:true}).fill('15');
   // Explicit temporary draft persists through a same-tab refresh, and signing fields are not serialized.
   await layout.getByRole('button',{name:'Αποθήκευση πρόχειρου',exact:true}).click();
   await layout.getByText('Τελευταία προσωρινή αποθήκευση:',{exact:false}).waitFor();
   const draftRaw=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('trackmate:unsigned-service-report:v1')));
   assert.equal(draftRaw.details.customer,'Δοκιμαστικό κατάστημα');
   for(const forbidden of ['signatures','signerCustomer','signerTechnician','confirmed','id','number'])assert.equal(draftRaw.details[forbidden],undefined);
   await page.reload();await layout.getByRole('button',{name:'Επαναφορά πρόχειρου',exact:true}).waitFor();
   await layout.getByRole('button',{name:'Επαναφορά πρόχειρου',exact:true}).click();
   assert.equal(await layout.getByLabel('Επωνυμία / κατάστημα *',{exact:true}).inputValue(),'Δοκιμαστικό κατάστημα');
   assert.equal(await layout.getByLabel('Είδος εργασιών / τι έγινε *',{exact:true}).inputValue(),'Δοκιμαστική επισκευή');
   assert.equal(await layout.getByLabel('Περιγραφή',{exact:true}).inputValue(),'Δοκιμαστικό ανταλλακτικό');
   if(process.env.REPORTS_UI_SCREENSHOTS){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:process.env.REPORTS_UI_SCREENSHOTS+(mobile?'/mobile-form.png':'/desktop-form.png')});}
   await layout.getByRole('button',{name:'Έλεγχος στοιχείων και υπογραφές →'}).click();await layout.getByText('Έλεγχος πριν την υπογραφή',{exact:true}).waitFor();assert(await layout.getByText('2026-12-31',{exact:true}).isVisible());assert(await layout.getByText('09:30',{exact:true}).isVisible());assert(await layout.getByText('11:05',{exact:true}).isVisible());const customerName=layout.getByLabel('Ονοματεπώνυμο πελάτη *',{exact:true}),techName=layout.getByLabel('Ονοματεπώνυμο για την εταιρεία *',{exact:true});await customerName.fill('');await techName.fill('');
   const a=layout.getByRole('img',{name:'Υπογραφή για την εταιρεία'}),b=layout.getByRole('img',{name:'Υπογραφή πελάτη'});
   await draw(page,a,mobile);await draw(page,b,mobile);
   assert.equal(await a.locator('polyline').count(),1);assert.equal(await b.locator('polyline').count(),1);
   // Sign first, then type both names. Signatures must persist while filling/correcting names.
   await customerName.pressSequentially('Test Customer');await techName.pressSequentially('Test Technician');
   assert.equal(await a.locator('polyline').count(),1);assert.equal(await b.locator('polyline').count(),1);
   const confirm=layout.getByRole('checkbox');await confirm.check();
   await customerName.fill('Test Customer Corrected');assert.equal(await confirm.isChecked(),false);
   assert.equal(await a.locator('polyline').count(),1);assert.equal(await b.locator('polyline').count(),1);
   assert.equal(await layout.getByRole('button',{name:'Οριστική καταχώρηση δελτίου'}).isEnabled(),false);
   await techName.fill('Test Technician Corrected');
   assert.equal(await a.locator('polyline').count(),1);assert.equal(await b.locator('polyline').count(),1);
   await confirm.check();
   if(process.env.REPORTS_UI_SCREENSHOTS)await page.screenshot({path:process.env.REPORTS_UI_SCREENSHOTS+(mobile?'/mobile-sign.png':'/desktop-sign.png')});
   await layout.getByRole('button',{name:'Οριστική καταχώρηση δελτίου'}).click();await layout.getByText('Υπογεγραμμένο δελτίο',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>sessionStorage.getItem('trackmate:unsigned-service-report:v1')),null,'unsigned draft must be cleared on final submission');
   const popupPromise=page.waitForEvent('popup');await layout.getByRole('button',{name:'Εκτύπωση / PDF'}).click();const popup=await popupPromise;
   await popup.getByText('ΔΟΚΙΜΑΣΤΙΚΟ – ΟΧΙ ΓΙΑ ΧΡΗΣΗ ΠΕΛΑΤΗ').waitFor();assert(await popup.getByText('Δοκιμαστική επισκευή',{exact:true}).isVisible());
   if(process.env.REPORTS_UI_SCREENSHOTS&&!mobile){await popup.pdf({path:process.env.REPORTS_UI_SCREENSHOTS+'/report.pdf',format:'A4',printBackground:true});}
   await popup.close();await layout.getByRole('button',{name:'← Ιστορικό'}).click();
   await layout.getByPlaceholder('Αναζήτηση πελάτη, δελτίου, serial ή ticket').fill('test-sn-001');await layout.getByRole('button',{name:/Δοκιμαστικό κατάστημα/}).click();await layout.getByText('Υπογεγραμμένο δελτίο',{exact:true}).waitFor();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow');
   assert.equal(errors.length,0,errors.join('\n'));
   await ctx.close();
  }
  const viewer=await setup('viewer',{width:1200,height:840});await viewer.page.goto(base+'/?tab=service-reports');await viewer.page.locator('.desktop-layout').getByText(/Η ενότητα είναι διαθέσιμη/).waitFor();
  assert.equal(viewer.calls.filter(x=>x==='/api/service-reports').length,0);
  assert.equal((await viewer.ctx.request.get(base+'/api/service-reports')).status(),403);
  const anonymous=await browser.newContext();assert.equal((await anonymous.request.get(base+'/api/service-reports')).status(),401);await anonymous.close();await viewer.ctx.close();
  console.log('PASS desktop and mobile: demo isolation, validation, prefill, visit, parts, draft refresh/restore, signatures (mouse + touch), finalized report, PDF, history search, no overflow, auth');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
