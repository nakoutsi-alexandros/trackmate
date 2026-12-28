import { pilotConfig, requireSyncSecret, runSync, noStore, respondError } from '../../../lib/outlookPilot';
// Optional external scheduler. No user cookie is accepted as authorization here.
export default async function handler(req,res) {
  noStore(res); if(req.method!=='POST') return res.status(405).end();
  try {const c=pilotConfig(); requireSyncSecret(req,c); return res.status(200).json(await runSync(c));}
  catch(e){return respondError(res,e);}
}
