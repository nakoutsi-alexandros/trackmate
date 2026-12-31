// A review Preview must NEVER fall through to real backend credentials.
export const REDESIGN_PREVIEW_BRANCH='trackmate-workspace-redesign';
export const redesignDemoRequested=(env)=>(env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF===REDESIGN_PREVIEW_BRANCH)||env.TRACKMATE_REDESIGN_DEMO==='true'||env.NEXT_PUBLIC_TRACKMATE_REDESIGN_DEMO==='true'||env.TRACKMATE_REDESIGN_LOCAL_DEMO==='true';
export function redesignDemoActive(env){
  if(env.TRACKMATE_REDESIGN_DEMO!=='true'||env.NEXT_PUBLIC_TRACKMATE_REDESIGN_DEMO!=='true')return false;
  if(env.VERCEL_ENV==='preview')return env.VERCEL_GIT_COMMIT_REF===REDESIGN_PREVIEW_BRANCH;
  // Deliberate local smoke test; unavailable in a Vercel deployment.
  return !env.VERCEL_ENV&&env.TRACKMATE_REDESIGN_LOCAL_DEMO==='true';
}
