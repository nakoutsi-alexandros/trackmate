// Pure helpers shared by Node API routes and Edge middleware.
export const SESSION_IDLE_SECONDS=2*60*60; // a copied token is valid at most two hours
export const SESSION_ABSOLUTE_SECONDS=7*24*60*60;
export const validRole=role=>['admin','editor','viewer'].includes(role);
export const unixNow=()=>Math.floor(Date.now()/1000);
export function sessionSecret(env){
  const secret=env.COOKIE_SECRET;
  if(typeof secret==='string'&&secret.length>=32)return secret;
  if(env.NODE_ENV==='development'&&!env.VERCEL_ENV)return 'development-only-secret-not-for-production-1234';
  return null; // No known default in Preview or Production.
}
export function sessionClaims(user,previous=null,now=unixNow()){
  const maxExp=previous?previous.maxExp:now+SESSION_ABSOLUTE_SECONDS;
  return {v:1,username:user.username,fullName:user.fullName,role:user.role,credentialVersion:user.credentialVersion,iat:now,exp:Math.min(now+SESSION_IDLE_SECONDS,maxExp),maxExp};
}
export function validSessionClaims(data,now=unixNow()){
  return !!data&&data.v===1&&typeof data.username==='string'&&data.username.length>0&&data.username.length<=256&&typeof data.fullName==='string'&&data.fullName.length<=256&&validRole(data.role)&&typeof data.credentialVersion==='string'&&/^[A-Za-z0-9_-]{43}$/.test(data.credentialVersion)&&Number.isSafeInteger(data.iat)&&Number.isSafeInteger(data.exp)&&Number.isSafeInteger(data.maxExp)&&data.iat<=now+30&&data.exp>now&&data.exp>data.iat&&data.maxExp>=data.exp&&data.exp-data.iat<=SESSION_IDLE_SECONDS&&data.maxExp-data.iat<=SESSION_ABSOLUTE_SECONDS;
}
export const publicUser=s=>({username:s.username,fullName:s.fullName,role:s.role});
