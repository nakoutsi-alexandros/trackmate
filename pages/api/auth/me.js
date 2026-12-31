import {getUsers} from '../../../lib/sheets';
import {getSessionFromRequest,setAuthCookie,clearAuthCookie,credentialVersion} from '../../../lib/auth';
import {demoAccount,findAccount,accountIdentity} from '../../../lib/authAccounts.mjs';
import {pilotLogin} from '../../../lib/outlookPilotLogin.mjs';
const reject=res=>{clearAuthCookie(res);return res.status(401).json({error:'Not authenticated'});};
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  const session=getSessionFromRequest(req);if(!session)return reject(res);
  try{
    let user,credential;
    const demo=demoAccount(process.env);
    if(demo){user=demo.user;credential=process.env.REDESIGN_DEMO_PASSWORD_HASH;}
    else{
      const pilot=pilotLogin(process.env,process.env.OUTLOOK_PILOT_ADMIN_USERNAME,process.env.OUTLOOK_PILOT_ADMIN_PASSWORD);
      if(pilot){user=pilot.user;credential=process.env.OUTLOOK_PILOT_ADMIN_PASSWORD;}
      else if(process.env.NODE_ENV==='development'&&!process.env.VERCEL_ENV&&process.env.TRACKMATE_LOCAL_DEV_AUTH==='true'&&session.username==='dev'){user={username:'dev',fullName:'Dev User',role:'admin'};credential='local-dev-only';}
      else{const account=findAccount(await getUsers(),session.username);user=accountIdentity(account);credential=account?.password;}
    }
    // Account disable, password reset and role change stop renewal; do not extend stale rights.
    if(!user||user.username!==session.username||user.role!==session.role||credentialVersion(user.username,credential)!==session.credentialVersion)return reject(res);
    setAuthCookie(res,user.username,user.fullName,user.role,session.credentialVersion,session);
    return res.status(200).json({user});
  }catch{console.error('Session renewal service failed');return res.status(503).json({error:'Η σύνδεση δεν επιβεβαιώθηκε. Δοκιμάστε ξανά.'});}
}
