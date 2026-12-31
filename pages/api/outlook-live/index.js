import {liveConfig,requireLiveAdmin,requireLiveOrigin,IntakeStore,syncLive,decideLive,noStore,liveError} from '../../../lib/outlookIntake';
export const config={maxDuration:60};
export default async function handler(req,res){
  noStore(res);
  try{
    const c=liveConfig();requireLiveAdmin(req,c);
    if(req.method==='GET')return res.status(200).json(await new IntakeStore(c).status({summary:req.query.summary==='1'}));
    if(req.method!=='POST')return res.status(405).end();
    requireLiveOrigin(req,c);
    if(req.body?.action==='sync')return res.status(200).json(await syncLive(c));
    if(req.body?.action==='decide')return res.status(200).json(await decideLive(c,req.body.key,req.body.decision));
    return res.status(400).json({code:'invalid_decision'});
  }catch(e){return liveError(res,e);}
}
