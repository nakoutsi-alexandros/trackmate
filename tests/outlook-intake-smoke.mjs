import {createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
const base='http://127.0.0.1:3101';
const env={...process.env,NEXT_TELEMETRY_DISABLED:'1',VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',OUTLOOK_LIVE_ENABLED:'true',OUTLOOK_LIVE_TENANT_ID:'11111111-1111-1111-1111-111111111111',OUTLOOK_LIVE_CLIENT_ID:'22222222-2222-2222-2222-222222222222',OUTLOOK_LIVE_CLIENT_SECRET:'fixture-not-secret',OUTLOOK_LIVE_INTAKE_SHEET_ID:'fixture-intake',OUTLOOK_LIVE_INTAKE_SHEET_TITLE:'Fixture Production Intake',GOOGLE_SHEET_ID:'fixture-tickets',OUTLOOK_LIVE_MAILBOX:'support@example.test',OUTLOOK_LIVE_ADMIN_USERNAME:'ops',OUTLOOK_LIVE_TOKEN_KEY:Buffer.alloc(32,7).toString('base64'),COOKIE_SECRET:'fixture-not-a-real-cookie-secret-0000',GOOGLE_SERVICE_ACCOUNT_KEY:'fixture',OUTLOOK_LIVE_STORAGE_CREDENTIALS:'fixture',OUTLOOK_LIVE_ORIGIN:'https://fixture.example.test',OUTLOOK_LIVE_SCHEDULE_ENABLED:'true',OUTLOOK_LIVE_SCHEDULER_SECRET:'fixture-not-a-real-scheduler-secret-0000',OUTLOOK_LIVE_WRITE_ENABLED:'false',OUTLOOK_LIVE_AUTO_CREATE:'false'};
const p=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p','3101','-H','127.0.0.1'],{env,stdio:'inherit'});
function cookie(username,role){const data=Buffer.from(JSON.stringify({v:1,username,fullName:username,role,credentialVersion:'a'.repeat(43),iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,maxExp:Math.floor(Date.now()/1000)+7200})).toString('base64url');return 'trackmate_session='+data+'.'+createHmac('sha256',env.COOKIE_SECRET).update(data).digest('base64url');}
async function chk(path,options,status){const r=await fetch(base+path,{redirect:'manual',...options});assert.equal(r.status,status,path);console.log(path+': HTTP '+r.status);return r;}
try{
 for(let i=0;i<30;i++){try{await fetch(base+'/login');break;}catch{if(i===29)throw Error('server not reachable');await new Promise(r=>setTimeout(r,200));}}
 await chk('/api/outlook-live',{},401);
 await chk('/api/outlook-live?summary=1',{},401);
 await chk('/api/outlook-live?summary=1',{headers:{cookie:cookie('ops','viewer')}},403);
 await chk('/api/outlook-live',{headers:{cookie:cookie('ops','viewer')}},403);
 await chk('/api/outlook-live',{headers:{cookie:cookie('stranger','admin')}},403);
 await chk('/api/outlook-live/start',{method:'POST',headers:{cookie:cookie('ops','admin'),origin:'https://wrong.example.test'}},403);
 await chk('/api/outlook-live/run',{method:'POST'},401);
 await chk('/api/outlook-live/run',{method:'GET'},405);
 await chk('/api/outlook-pilot/run',{method:'POST'},404);
 await chk('/outlook-live',{},307);
 const r=await chk('/outlook-live',{headers:{cookie:cookie('ops','admin')}},307);assert.match(r.headers.get('location'),/tab=outlook/);
 await chk('/support',{},200);
 console.log('Production boundary smoke passed without calling Microsoft or Google.');
}finally{p.kill('SIGTERM');}
