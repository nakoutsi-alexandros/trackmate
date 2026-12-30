import { pilotConfig, requirePilotAdmin, requireOrigin, PilotSheet, runSync, noStore, respondError } from '../../../lib/outlookPilot';
export default async function handler(req,res) {
  noStore(res);
  try {
    const c=pilotConfig(); requirePilotAdmin(req,c);
    if(req.method==='GET') return res.status(200).json(await new PilotSheet(c).status());
    if(req.method!=='POST') return res.status(405).end();
    requireOrigin(req,c);
    if(req.body?.action==='sync') return res.status(200).json(await runSync(c));
    if(req.body?.action==='decide') return res.status(200).json(await new PilotSheet(c).decide(req.body.ticketId,req.body.decision));
    if(req.body?.action==='disconnect') {
      const store=new PilotSheet(c); await store.withLock(()=>store.saveState(null));
      return res.status(200).json({success:true});
    }
    return res.status(400).json({error:'Μη έγκυρη ενέργεια.'});
  }catch(e){return respondError(res,e);}
}
