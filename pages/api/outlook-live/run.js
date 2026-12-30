import {requireLiveScheduler} from '../../../lib/outlookIntakeCore.mjs';
import {syncLive,noStore,liveError} from '../../../lib/outlookIntake';
export const config={maxDuration:60};
export default async function handler(req,res){
  noStore(res);if(req.method!=='POST')return res.status(405).end();
  try{const c=requireLiveScheduler(req.headers);return res.status(200).json(await syncLive(c));}
  catch(e){return liveError(res,e);}
}
