import { serialize } from 'cookie';
import { pilotConfig, requireOrigin, requirePilotAdmin, PilotSheet, noStore, respondError } from '../../../lib/outlookPilot';
import { makeAuthorization, STATE_COOKIE } from '../../../lib/outlookPilotCore.mjs';
export default async function handler(req,res) {
  noStore(res); if(req.method!=='POST') return res.status(405).end();
  try {
    const c=pilotConfig(), username=requirePilotAdmin(req,c); requireOrigin(req,c);
    await new PilotSheet(c).metadata();
    const auth=makeAuthorization(c,username);
    res.setHeader('Set-Cookie',serialize(STATE_COOKIE,auth.cookie,{httpOnly:true,secure:c.origin.startsWith('https:'),sameSite:'lax',path:'/api/outlook-pilot',maxAge:600}));
    return res.status(200).json({url:auth.url});
  }catch(e){return respondError(res,e);}
}
