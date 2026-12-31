import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {hashPassword,verifyPassword,isPasswordHash} from '../lib/authPassword.mjs';
import {authenticateAccount,accountIdentity,demoLogin,demoAccount} from '../lib/authAccounts.mjs';
import {redesignDemoActive,redesignDemoRequested} from '../lib/redesignDemoGate.mjs';
import {sessionClaims,validSessionClaims,SESSION_IDLE_SECONDS,SESSION_ABSOLUTE_SECONDS,sessionSecret} from '../lib/authSession.mjs';
import {verifySessionToken,credentialVersion} from '../lib/auth.js';
import {encryptFixtureBackup,decryptFixtureBackup} from '../lib/authBackup.mjs';
const password='synthetic-random-passphrase-not-real';
const one=await hashPassword(password),two=await hashPassword(password);
const now=1700000000,key='fixture-cookie-secret-with-adequate-length';
const user={username:'test-user',fullName:'Test User',role:'editor',credentialVersion:'a'.repeat(43)};
function token(claims){const payload=Buffer.from(JSON.stringify(claims)).toString('base64url');return `${payload}.${createHmac('sha256',key).update(payload).digest('base64url')}`;}
const account={username:user.username,fullName:user.fullName,role:user.role,password:one,active:'yes'};
const env={TRACKMATE_REDESIGN_DEMO:'true',NEXT_PUBLIC_TRACKMATE_REDESIGN_DEMO:'true',VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'trackmate-workspace-redesign',COOKIE_SECRET:key,REDESIGN_DEMO_USERNAME:'preview-fixture',REDESIGN_DEMO_PASSWORD_HASH:one};
test('unique salts and salted scrypt version; only encoded hashes verify',async()=>{
 assert(isPasswordHash(one));assert(isPasswordHash(two));assert.notEqual(one,two);assert.equal(await verifyPassword(password,one),true);assert.equal(await verifyPassword('wrong',one),false);assert.equal(await verifyPassword(password,password),false);assert.equal(await verifyPassword('',one),false);assert.equal(await verifyPassword('x'.repeat(513),one),false);assert.equal(await verifyPassword(password,'scrypt$2$bad$bad'),false);
});
test('account role, identity and legacy plaintext migration are fail closed',async()=>{
 assert.deepEqual(await authenticateAccount([account],'TEST-USER',password),{username:user.username,fullName:user.fullName,role:user.role});
 for(const row of [{...account,password},{...account,active:false},{...account,role:''},{...account,role:'other'}])assert.equal(accountIdentity(row),null);
 assert.equal(await authenticateAccount([{...account,password}],user.username,password),null);
 assert.equal(await authenticateAccount([account,{...account,username:user.username.toUpperCase()}],user.username,password),null);
});
test('preview fixture gate fails closed for wrong branch, incomplete flags or production',async()=>{
 assert.equal(redesignDemoRequested({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'trackmate-workspace-redesign'}),true);
 assert.equal(redesignDemoActive(env),true);
 assert.equal(redesignDemoActive({...env,VERCEL_ENV:'production'}),false);
 assert.equal(redesignDemoActive({...env,VERCEL_GIT_COMMIT_REF:'main'}),false);
 assert.equal(redesignDemoActive({...env,TRACKMATE_REDESIGN_DEMO:'false'}),false);
 assert.equal(redesignDemoActive({...env,VERCEL_ENV:'',TRACKMATE_REDESIGN_LOCAL_DEMO:'true'}),true);
 assert.equal(redesignDemoActive({...env,VERCEL_ENV:''}),false);
 assert.equal(demoAccount({...env,REDESIGN_DEMO_PASSWORD_HASH:password}).status,503);
 assert.equal((await demoLogin({...env,VERCEL_ENV:'production'},'preview-fixture',password)).status,503);
 assert.equal((await demoLogin(env,'wrong',password)).status,401);
 assert.equal((await demoLogin(env,'preview-fixture','wrong')).status,401);
 assert.equal((await demoLogin(env,'preview-fixture',password)).user.role,'admin');
});
test('missing or short production/preview signing secret has no fallback',()=>{
 assert.equal(sessionSecret({NODE_ENV:'production'}),null);assert.equal(sessionSecret({VERCEL_ENV:'preview',NODE_ENV:'development'}),null);assert.equal(sessionSecret({COOKIE_SECRET:'too-short',NODE_ENV:'production'}),null);assert.equal(sessionSecret({COOKIE_SECRET:key,NODE_ENV:'production'}),key);assert(sessionSecret({NODE_ENV:'development'}));
});
test('session expiry is enforced and renewals never move the absolute expiry',()=>{
 const initial=sessionClaims(user,null,now);assert.equal(initial.exp,now+SESSION_IDLE_SECONDS);assert.equal(initial.maxExp,now+SESSION_ABSOLUTE_SECONDS);
 assert(validSessionClaims(initial,now));assert(!validSessionClaims(initial,initial.exp));
 const nearEnd=sessionClaims(user,initial,initial.maxExp-30);assert.equal(nearEnd.maxExp,initial.maxExp);assert.equal(nearEnd.exp,initial.maxExp);
 assert(validSessionClaims(nearEnd,initial.maxExp-30));assert(!validSessionClaims(nearEnd,initial.maxExp));
 for(const value of [{...initial,role:'superadmin'},{...initial,v:0},{...initial,credentialVersion:''},{...initial,iat:now+60},{...initial,exp:initial.maxExp},{...initial,maxExp:initial.maxExp+1},{username:'test-user',role:'admin'}]) assert(!validSessionClaims(value,now));
});
test('Node auth validates HMAC, expiry, claims, old cookies, and key rotation',()=>{
 const claims=sessionClaims(user,null,now),t=token(claims);
 assert.deepEqual(verifySessionToken(t,key,now),claims);assert.equal(verifySessionToken(t,key,claims.exp),null);assert.equal(verifySessionToken(t,key+'rotated',now),null);assert.equal(verifySessionToken(t+'x',key,now),null);assert.equal(verifySessionToken(token({...claims,role:'owner'}),key,now),null);assert.equal(verifySessionToken(token({username:'fixture',role:'admin'}),key,now),null);
});
test('credential version ties session renewal to password reset',()=>{
 const previous=process.env.COOKIE_SECRET;process.env.COOKIE_SECRET=key;
 try{assert.equal(credentialVersion('fixture',one),credentialVersion('fixture',one));assert.notEqual(credentialVersion('fixture',one),credentialVersion('fixture',two));assert.notEqual(credentialVersion('fixture',one),credentialVersion('other',one));}
 finally{if(previous===undefined)delete process.env.COOKIE_SECRET;else process.env.COOKIE_SECRET=previous;}
});
test('backup prototype restores only authenticated synthetic fixture; rejects real, corrupted and wrong key',async()=>{
 const data={environment:'fixture',tickets:[{ticketId:'FAKE-0001',problem:'synthetic only'}]},passphrase='backup-synthetic-test-passphrase';
 const enc=await encryptFixtureBackup(data,passphrase),again=await encryptFixtureBackup(data,passphrase);
 assert.notEqual(enc.salt,again.salt);assert.notEqual(enc.iv,again.iv);assert(!JSON.stringify(enc).includes('FAKE-0001'));assert.deepEqual(await decryptFixtureBackup(enc,passphrase),data);
 await assert.rejects(encryptFixtureBackup({...data,environment:'production'},passphrase),/synthetic fixture/);
 await assert.rejects(decryptFixtureBackup(enc,passphrase+'wrong'));
 const bytes=Buffer.from(enc.ciphertext,'base64url');bytes[0]^=1;await assert.rejects(decryptFixtureBackup({...enc,ciphertext:bytes.toString('base64url')},passphrase));
});
