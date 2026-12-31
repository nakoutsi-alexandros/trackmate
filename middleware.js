// HMAC verification + expiry and role validation also at the Edge boundary.
import {NextResponse} from 'next/server';
import {sessionSecret,validSessionClaims} from './lib/authSession.mjs';
import {redesignDemoRequested,redesignDemoActive} from './lib/redesignDemoGate.mjs';
const COOKIE_NAME='trackmate_session';
const runtime=()=>({COOKIE_SECRET:process.env.COOKIE_SECRET,NODE_ENV:process.env.NODE_ENV,VERCEL_ENV:process.env.VERCEL_ENV,VERCEL_GIT_COMMIT_REF:process.env.VERCEL_GIT_COMMIT_REF,TRACKMATE_REDESIGN_DEMO:process.env.TRACKMATE_REDESIGN_DEMO,NEXT_PUBLIC_TRACKMATE_REDESIGN_DEMO:process.env.NEXT_PUBLIC_TRACKMATE_REDESIGN_DEMO,TRACKMATE_REDESIGN_LOCAL_DEMO:process.env.TRACKMATE_REDESIGN_LOCAL_DEMO});
function decode(value){const b64=value.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length/4)*4,'=')),c=>c.charCodeAt(0));}
async function isValidToken(token,env){
  try{
    const secret=sessionSecret(env);if(!secret||typeof token!=='string'||token.length>4096)return false;
    const dot=token.lastIndexOf('.');if(dot<0)return false;
    const payload=token.slice(0,dot),sig=token.slice(dot+1);
    if(!/^[A-Za-z0-9_-]+$/.test(payload)||!/^[A-Za-z0-9_-]{43}$/.test(sig))return false;
    const encoder=new TextEncoder();
    const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
    if(!(await crypto.subtle.verify('HMAC',key,decode(sig),encoder.encode(payload))))return false;
    return validSessionClaims(JSON.parse(new TextDecoder().decode(decode(payload))));
  }catch{return false;}
}
const AUTH_PUBLIC=new Set(['/api/auth/login','/api/auth/logout','/api/auth/me']);
const PUBLIC=new Set(['/login',...AUTH_PUBLIC,'/api/tickets/inbound','/api/tickets/request','/api/outlook-pilot/run','/api/outlook-live/run','/support','/request','/icon-192-v2.png','/favicon-v2.png']);
const denied=(error,status)=>NextResponse.json({error},{status,headers:{'Cache-Control':'private, no-store'}});
export async function middleware(request){
  const {pathname}=request.nextUrl;
  // Even an accidentally misconfigured demo may never reach the provider APIs.
  const env=runtime();
  if(redesignDemoRequested(env)&&pathname.startsWith('/api/')){
    if(!AUTH_PUBLIC.has(pathname)&&!(pathname==='/api/redesign-demo/status'&&redesignDemoActive(env)))return denied('Μόνο δοκιμαστικά δεδομένα σε αυτή την έκδοση.',403);
  }
  if(pathname.startsWith('/_next/')||pathname.startsWith('/favicon')||pathname.startsWith('/static/'))return NextResponse.next();
  if(PUBLIC.has(pathname))return NextResponse.next();
  const cookie=request.cookies.get(COOKIE_NAME);
  if(!cookie||!(await isValidToken(cookie.value,env))){
    if(pathname.startsWith('/api/'))return denied(cookie?'Session expired':'Not authenticated',401);
    const login=new URL('/login',request.url);if(cookie)login.searchParams.set('expired','1');return NextResponse.redirect(login);
  }
  return NextResponse.next();
}
export const config={matcher:['/((?!_next/static|_next/image|favicon.ico).*)']};
