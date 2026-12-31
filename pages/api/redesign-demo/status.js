import { getSessionFromRequest, credentialVersion } from '../../../lib/auth';
import { demoAccount } from '../../../lib/authAccounts.mjs';
import { redesignDemoActive } from '../../../lib/redesignDemoGate.mjs';

// This endpoint proves the deployment is an isolated demo to the client.
// Never obtain Google credentials, Outlook tokens, settings or customer data.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') return res.status(405).json({error:'Method not allowed'});
  if (!redesignDemoActive(process.env)) return res.status(403).json({error:'Το δοκιμαστικό περιβάλλον δεν είναι ενεργό.'});
  const session=getSessionFromRequest(req), user=demoAccount(process.env)?.user;
  if (!session || !user || session.username!==user.username || session.role!==user.role || session.credentialVersion!==credentialVersion(user.username,process.env.REDESIGN_DEMO_PASSWORD_HASH)) return res.status(401).json({error:'Απαιτείται δοκιμαστική σύνδεση.'});
  return res.status(200).json({demo:true, user:{username:user.username, fullName:user.fullName, role:user.role}});
}
