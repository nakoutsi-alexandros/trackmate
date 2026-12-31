import {createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
const env={...process.env,NEXT_TELEMETRY_DISABLED:'1',VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'outlook-email-pilot',OUTLOOK_PILOT_ADMIN_PASSWORD:'fixture-password-not-a-real-secret',OUTLOOK_PILOT_ENABLED:'true',OUTLOOK_PILOT_TENANT_ID:'11111111-1111-1111-1111-111111111111',OUTLOOK_PILOT_CLIENT_ID:'22222222-2222-2222-2222-222222222222',OUTLOOK_PILOT_CLIENT_SECRET:'fixture-not-secret',OUTLOOK_PILOT_SHEET_ID:'fixture-sheet',GOOGLE_SHEET_ID:'fixture-sheet',OUTLOOK_PILOT_MAILBOX:'support@example.test',OUTLOOK_PILOT_TEST_SENDER:'tester@example.test',OUTLOOK_PILOT_ADMIN_USERNAME:'pilot',OUTLOOK_PILOT_TOKEN_KEY:Buffer.alloc(32,7).toString('base64'),COOKIE_SECRET:'fixture-not-a-real-cookie-secret-0000',GOOGLE_SERVICE_ACCOUNT_KEY:'fixture',OUTLOOK_PILOT_ORIGIN:'https://fixture-preview.vercel.app',OUTLOOK_PILOT_AUTO_UNTIL:new Date(Date.now()+3600000).toISOString(),CRON_SECRET:'fixture-not-a-real-scheduler-secret-0000'};
const child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p','3100','-H','127.0.0.1'],{env,stdio:'inherit'});
const base='http://127.0.0.1:3100';
function cookie(username, role) { const p=Buffer.from(JSON.stringify({v:1,username,fullName:username,role,credentialVersion:'a'.repeat(43),iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,maxExp:Math.floor(Date.now()/1000)+7200})).toString('base64url'); return `trackmate_session=${p}.${createHmac('sha256',env.COOKIE_SECRET).update(p).digest('base64url')}`; }
async function chk(path, options, expected) { const r=await fetch(base+path,{redirect:'manual',...options}); console.log(`${path}: HTTP ${r.status}`); assert.equal(r.status,expected); return r; }
try {
 for(let i=0;i<30;i++){try{await fetch(base+'/login');break}catch{if(i===29)throw Error('server not reachable');await new Promise(r=>setTimeout(r,200));}}
 await chk('/outlook-pilot',{},307);
 await chk('/api/outlook-pilot',{},401);
 const login=(username,password)=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
 await chk('/api/auth/login',login('pilot','bad'),401);
 const logged=await chk('/api/auth/login',login('pilot',env.OUTLOOK_PILOT_ADMIN_PASSWORD),200); assert.equal((await logged.json()).redirect,'/outlook-pilot'); assert.match(logged.headers.get('set-cookie'),/trackmate_session=/);
 await chk('/api/outlook-pilot',{headers:{cookie:cookie('pilot','viewer')}},403);
 await chk('/api/outlook-pilot',{headers:{cookie:cookie('other','admin')}},403);
 await chk('/api/outlook-pilot/start',{method:'POST',headers:{cookie:cookie('pilot','admin'),origin:'https://untrusted.example.test','Content-Type':'application/json'},body:'{}'},403);
 await chk('/api/outlook-pilot/run',{method:'POST'},401);
 const r=await chk('/outlook-pilot',{headers:{cookie:cookie('pilot','admin')}},200); assert.match(await r.text(),/Σύνδεση με Outlook/);
 console.log('HTTP smoke checks passed (no real Microsoft or Google calls).');
} finally {child.kill('SIGTERM');}
