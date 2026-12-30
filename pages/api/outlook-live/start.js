import {serialize} from 'cookie';
import {liveConfig,requireLiveAdmin,requireLiveOrigin,IntakeStore,noStore,liveError,LIVE_COOKIE} from '../../../lib/outlookIntake';
import {makeAuthorization} from '../../../lib/outlookPilotCore.mjs';
export default async function handler(req,res){
  noStore(res);if(req.method!=='POST')return res.status(405).end();
  try{
    const c=liveConfig(),username=requireLiveAdmin(req,c);requireLiveOrigin(req,c);
    await new IntakeStore(c).metadata();
    const flow=makeAuthorization(c,username);
    res.setHeader('Set-Cookie',serialize(LIVE_COOKIE,flow.cookie,{httpOnly:true,secure:true,sameSite:'lax',path:'/api/outlook-live',maxAge:600}));
    return res.status(200).json({url:flow.url});
  }catch(e){return liveError(res,e);}
}
