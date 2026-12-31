import { isPasswordHash,verifyPassword } from './authPassword.mjs';
import {validRole,sessionSecret} from './authSession.mjs';
import {redesignDemoRequested,redesignDemoActive} from './redesignDemoGate.mjs';
export const validUsername=v=>typeof v==='string'&&v.trim().length>0&&v.length<=256;
export function accountIdentity(account){
  if(!account||!validUsername(account.username)||!['true','yes','1','ναι'].includes(String(account.active||'').trim().toLowerCase()))return null;
  const role=String(account.role||'').trim().toLowerCase();if(!validRole(role)||!isPasswordHash(account.password))return null;
  return {username:account.username,fullName:String(account.fullName||account.username).slice(0,256),role};
}
export function findAccount(accounts,username){
  const matches=accounts.filter(a=>validUsername(a.username)&&a.username.trim().toLowerCase()===username.trim().toLowerCase());
  // Duplicate case-insensitive identities are ambiguous; fail closed.
  return matches.length===1?matches[0]:null;
}
export async function authenticateAccount(accounts,username,password){
  const account=validUsername(username)?findAccount(accounts,username):null;
  const user=accountIdentity(account);
  const matched=await verifyPassword(password,user?account.password:null);
  return matched?user:null;
}
export function demoAccount(env){
  if(!redesignDemoRequested(env))return null;
  if(!redesignDemoActive(env)||!sessionSecret(env)||!validUsername(env.REDESIGN_DEMO_USERNAME)||!isPasswordHash(env.REDESIGN_DEMO_PASSWORD_HASH))return {status:503,error:'Λείπουν ρυθμίσεις ασφαλούς δοκιμαστικής σύνδεσης.'};
  return {user:{username:env.REDESIGN_DEMO_USERNAME,fullName:'Δοκιμαστικός διαχειριστής',role:'admin'}};
}
export async function demoLogin(env,username,password){
  const configuration=demoAccount(env);if(!configuration||!configuration.user)return configuration;
  const {user}=configuration;
  const matched=await verifyPassword(password,env.REDESIGN_DEMO_PASSWORD_HASH);
  if(!validUsername(username)||username.trim().toLowerCase()!==user.username.trim().toLowerCase()||!matched)return {status:401,error:'Λάθος username ή password'};
  return {user};
}
