import { parse, serialize } from 'cookie';
import { pilotConfig, requirePilotAdmin, PilotSheet, exchangeToken, noStore, PilotError } from '../../../lib/outlookPilot';
import { validateAuthorization, STATE_COOKIE } from '../../../lib/outlookPilotCore.mjs';
export default async function handler(req,res) {
  noStore(res); if(req.method!=='GET') return res.status(405).end();
  try {
    const c=pilotConfig(), username=requirePilotAdmin(req,c);
    res.setHeader('Set-Cookie',serialize(STATE_COOKIE,'',{httpOnly:true,secure:c.origin.startsWith('https:'),sameSite:'lax',path:'/api/outlook-pilot',maxAge:0}));
    const cookie=parse(req.headers.cookie||'')[STATE_COOKIE];
    const verifier=validateAuthorization(c,cookie,req.query.state,username);
    if(req.query.error || typeof req.query.code!=='string') throw new PilotError('token_error',400);
    const storage=new PilotSheet(c);
    await storage.withLock(async()=>{
      const tokens=await exchangeToken(c,{grant_type:'authorization_code',code:req.query.code,redirect_uri:c.redirect,code_verifier:verifier});
      if(!tokens.refreshToken) throw new PilotError('token_error',503);
      await storage.saveState({refreshToken:tokens.refreshToken,connectedAt:new Date().toISOString(),needsReconnect:false,lastSync:null,lastResult:null});
    });
    return res.redirect(303,'/outlook-pilot?connected=1');
  } catch(e) {const code=e instanceof PilotError?e.code:'storage_error';return res.redirect(303,`/outlook-pilot?error=${encodeURIComponent(code)}`);}
}
