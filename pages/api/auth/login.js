import {getUsers} from '../../../lib/sheets';
import {setAuthCookie,credentialVersion} from '../../../lib/auth';
import {pilotLogin} from '../../../lib/outlookPilotLogin.mjs';
import {authenticateAccount,findAccount,demoLogin,validUsername} from '../../../lib/authAccounts.mjs';
import {validPassword} from '../../../lib/authPassword.mjs';
import {sessionSecret} from '../../../lib/authSession.mjs';
const error=(res,status,message)=>res.status(status).json({error:message});
function loggedIn(res,user,credential,redirect){
  setAuthCookie(res,user.username,user.fullName,user.role,credentialVersion(user.username,credential));
  return res.status(200).json({success:true,user,...(redirect?{redirect}:{})});
}
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  if(req.method!=='POST')return error(res,405,'Method not allowed');
  if(!sessionSecret(process.env))return error(res,503,'Λείπει η ρύθμιση ασφαλούς σύνδεσης.');
  try{
    const {username,password}=req.body||{};
    if(!validUsername(username)||!validPassword(password))return error(res,400,'Συμπληρώστε έγκυρο username και password');
    // Demo request fails closed, never falls through to production credentials.
    const demo=await demoLogin(process.env,username,password);
    if(demo)return demo.user?loggedIn(res,demo.user,process.env.REDESIGN_DEMO_PASSWORD_HASH):error(res,demo.status,demo.error);
    const pilot=pilotLogin(process.env,username,password);
    if(pilot)return pilot.user?loggedIn(res,pilot.user,process.env.OUTLOOK_PILOT_ADMIN_PASSWORD,'/outlook-pilot'):error(res,pilot.status,pilot.error);
    if(process.env.NODE_ENV==='development'&&!process.env.VERCEL_ENV&&process.env.TRACKMATE_LOCAL_DEV_AUTH==='true'&&username==='dev'&&password==='dev')return loggedIn(res,{username:'dev',fullName:'Dev User',role:'admin'},'local-dev-only');
    const accounts=await getUsers();
    const user=await authenticateAccount(accounts,username,password);
    if(!user)return error(res,401,'Λάθος username ή password');
    return loggedIn(res,user,findAccount(accounts,username).password);
  }catch{
    // Do not log request bodies, passwords, user rows or provider errors.
    console.error('Authentication service failed');return error(res,500,'Σφάλμα διακομιστή');
  }
}
