const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const BASE=process.env.REDESIGN_TEST_BASE||'http://127.0.0.1:3492';
const pass=process.env.DEMO_PASSWORD;
if(!pass)throw new Error('Demo password missing; never use live credentials');
async function run(){
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const ctx=await browser.newContext({viewport:{width:1366,height:900}});
 const page=await ctx.newPage(); const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 function desktop(){return page.locator('.desktop-layout')}
 async function login(){
  await page.goto(BASE+'/login');await page.getByPlaceholder('username').fill('demo');
  await page.locator('input[type=password]').fill(pass);await page.locator('button[type=submit]').click();
  await page.waitForURL(u=>u.pathname==='/');
  await desktop().getByText('Θέλουν προσοχή',{exact:false}).first().waitFor();
  await desktop().getByText('TEST Κατάστημα',{exact:false}).first().waitFor({timeout:15000});
 }
 await login();
 await desktop().getByText('Εκκρεμή email Outlook',{exact:true}).waitFor();console.log('Dashboard prioritized and populated');
 await desktop().getByRole('button',{name:'Μηχανήματα',exact:true}).click();
 await desktop().getByRole('group',{name:'Μηχανήματα'}).waitFor();
 for(const x of ['Αποθήκη','Κινήσεις','Ιστορικό','+ Νέα καταχώρηση'])assert(await desktop().getByRole('group',{name:'Μηχανήματα'}).getByRole('button',{name:x,exact:true}).isVisible());
 const search=desktop().getByRole('searchbox',{name:'Γενική αναζήτηση'});await search.fill('TEST-1001');
 await desktop().getByRole('region',{name:'Αποτελέσματα αναζήτησης'}).getByRole('button',{name:/TEST-1001/}).click();
 const pane=desktop().locator('.tk-panel');await pane.getByText('Χωρίς ανάθεση',{exact:true}).waitFor();
 await pane.getByRole('button',{name:'Ανάλαβέ το'}).click();await pane.getByText('Δοκιμαστικός διαχειριστής',{exact:true}).first().waitFor();
 await pane.getByRole('button',{name:/Επεξεργασία/}).click();
 await pane.getByLabel('Προτεραιότητα').selectOption('Υψηλή');
 await pane.getByLabel('Επόμενη ενέργεια').fill('TEST Έλεγχος επικοινωνίας');
 await pane.getByRole('button',{name:'Αποθήκευση αλλαγών'}).click();
 await pane.getByText('TEST Έλεγχος επικοινωνίας',{exact:true}).waitFor();console.log('Assignment, priority and next action saved');
 await pane.getByRole('button',{name:/Καταχώρηση επισκευής/}).click();await page.waitForURL(u=>u.searchParams.get('tab')==='scan');
 await desktop().getByRole('button',{name:'Tickets',exact:true}).click();await page.waitForURL(u=>u.searchParams.get('tab')==='tickets');
 if(!await pane.getByText('Νέο',{exact:true}).first().isVisible())await desktop().locator('.tk-list').getByRole('button',{name:/TEST-1001/}).click();
 await pane.getByText('Νέο',{exact:true}).first().waitFor();console.log('Opening repair without saving leaves ticket new');
 await pane.getByRole('button',{name:/Καταχώρηση επισκευής/}).click();
 await page.waitForURL(u=>u.searchParams.get('tab')==='scan');
 await desktop().getByRole('button',{name:/Καταχώριση κίνησης/}).click();
 await desktop().getByText('Καταχωρήθηκε!',{exact:true}).waitFor();
 await desktop().getByRole('button',{name:'Tickets',exact:true}).click();
 await page.waitForURL(u=>u.searchParams.get('tab')==='tickets');
 await desktop().locator('.tk-list').getByRole('button',{name:/TEST-1001/}).getByText('Σε εξέλιξη',{exact:true}).waitFor();
 console.log('Saved repair moves ticket to in progress');
 await desktop().getByRole('button',{name:'Πελάτες',exact:true}).click();await desktop().getByText('Καταστήματα και πελάτες',{exact:false}).waitFor();
 await desktop().getByRole('button',{name:'Ρυθμίσεις',exact:true}).click();await desktop().getByText('Σύνδεση Microsoft Outlook',{exact:false}).first().waitFor();
 await page.setViewportSize({width:390,height:844});const mobile=page.locator('.mobile-layout');await mobile.getByRole('button',{name:'Μηχανήματα',exact:true}).click();await mobile.getByRole('group',{name:'Μηχανήματα'}).waitFor();
 assert(await mobile.getByRole('searchbox',{name:'Γενική αναζήτηση'}).isVisible());console.log('Mobile navigation and search available');
 assert.deepEqual(errors,[]);await browser.close();
}
run().catch(e=>{console.error(e);process.exit(1)});
