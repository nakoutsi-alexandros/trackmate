import {parse,serialize} from 'cookie';
import {liveConfig,requireLiveAdmin,connectLive,noStore,LIVE_COOKIE,PilotError} from '../../../lib/outlookIntake';
import {validateAuthorization} from '../../../lib/outlookPilotCore.mjs';
export default async function handler(req,res){
  noStore(res);if(req.method!=='GET')return res.status(405).end();
  try{
    const c=liveConfig(),username=requireLiveAdmin(req,c);
    res.setHeader('Set-Cookie',serialize(LIVE_COOKIE,'',{httpOnly:true,secure:true,sameSite:'lax',path:'/api/outlook-live',maxAge:0}));
    const verifier=validateAuthorization(c,parse(req.headers.cookie||'')[LIVE_COOKIE],req.query.state,username);
    if(req.query.error||typeof req.query.code!=='string')throw new PilotError('token_error',400);
    await connectLive(c,req.query.code,verifier);
    return res.redirect(303,'/outlook-live?connected=1');
  }catch(e){return res.redirect(303,'/outlook-live?error='+encodeURIComponent(e instanceof PilotError?e.code:'storage_error'));}
}
