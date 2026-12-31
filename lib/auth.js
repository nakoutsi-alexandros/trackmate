import { serialize, parse } from 'cookie';
import { createHmac, timingSafeEqual } from 'node:crypto';
import {sessionClaims,validSessionClaims,sessionSecret,unixNow,publicUser} from './authSession.mjs';

const COOKIE_NAME='trackmate_session';
const secret=()=>sessionSecret(process.env);
const cookieOptions=()=>({httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/'});
function sign(payload,key){return `${payload}.${createHmac('sha256',key).update(payload).digest('base64url')}`;}
export function verifySessionToken(token,key,now=unixNow()){
  try{
    if(!key||typeof token!=='string'||token.length>4096)return null;
    const dot=token.lastIndexOf('.');if(dot<0)return null;
    const payload=token.slice(0,dot),sig=token.slice(dot+1);
    if(!/^[A-Za-z0-9_-]+$/.test(payload)||!/^[A-Za-z0-9_-]{43}$/.test(sig))return null;
    const expected=createHmac('sha256',key).update(payload).digest('base64url');
    if(!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))return null;
    const data=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
    return validSessionClaims(data,now)?data:null;
  }catch{return null;}
}
export function credentialVersion(username,credential){
  const key=secret();if(!key)throw Error('Session signing secret is not configured');
  return createHmac('sha256',key).update(JSON.stringify(['credential-v1',username,credential])).digest('base64url');
}
export function setAuthCookie(res,username,fullName,role,credentialVersion,previous=null){
  const key=secret();if(!key)throw Error('Session signing secret is not configured');
  const now=unixNow(),claims=sessionClaims({username,fullName,role,credentialVersion},previous,now);
  if(!validSessionClaims(claims,now))throw Error('Invalid session claims');
  const token=sign(Buffer.from(JSON.stringify(claims)).toString('base64url'),key);
  res.setHeader('Set-Cookie',serialize(COOKIE_NAME,token,{...cookieOptions(),maxAge:claims.exp-now}));
}
export function clearAuthCookie(res){res.setHeader('Set-Cookie',serialize(COOKIE_NAME,'',{...cookieOptions(),maxAge:0}));}
export function getSessionFromRequest(req){
  try{return verifySessionToken(parse(req.headers.cookie||'')[COOKIE_NAME],secret());}catch{return null;}
}
export function getUserFromRequest(req){const session=getSessionFromRequest(req);return session?publicUser(session):null;}
