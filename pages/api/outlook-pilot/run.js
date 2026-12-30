import { pilotConfig, runSync, noStore, respondError } from '../../../lib/outlookPilot';
import { requireScheduledPilot } from '../../../lib/outlookPilotCore.mjs';
// Vercel Schedules invokes this independently of browser sessions. The preview
// branch, 24-hour deadline and secret must all match before touching any data.
export default async function handler(req,res) {
  noStore(res); if(req.method!=='POST') return res.status(405).end();
  try {
    requireScheduledPilot(req.headers);
    const c=pilotConfig();
    const result=await runSync(c);
    return res.status(200).json({ok:true,...result});
  } catch(e){return respondError(res,e);}
}
