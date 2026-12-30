import { createHash, timingSafeEqual } from 'node:crypto';

// Only the explicitly enabled Outlook pilot Preview can use this login.
// A missing or misconfigured secret fails closed, never falls back to Sheet credentials.
export function pilotLogin(env, username, password) {
  if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== 'outlook-email-pilot' || env.OUTLOOK_PILOT_ENABLED !== 'true') return null;
  const admin = String(env.OUTLOOK_PILOT_ADMIN_USERNAME || '').trim().toLowerCase();
  const secret = env.OUTLOOK_PILOT_ADMIN_PASSWORD || '';
  if (!admin || secret.length < 20 || secret.length > 512 || !env.OUTLOOK_PILOT_SHEET_ID ||
      env.OUTLOOK_PILOT_SHEET_ID !== env.GOOGLE_SHEET_ID || (env.COOKIE_SECRET || '').length < 32) {
    return { status: 503, error: 'Λείπουν ρυθμίσεις δοκιμαστικής σύνδεσης.' };
  }
  const hash = value => createHash('sha256').update(value, 'utf8').digest();
  const valid = typeof username === 'string' && username.length <= 256 && typeof password === 'string' && password.length <= 512 &&
    username.trim().toLowerCase() === admin && timingSafeEqual(hash(password), hash(secret));
  if (!valid) return { status: 401, error: 'Λάθος username ή password' };
  return { user: { username: admin, fullName: 'Outlook Pilot Admin', role: 'admin' } };
}
