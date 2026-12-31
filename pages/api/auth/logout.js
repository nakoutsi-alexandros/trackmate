// pages/api/auth/logout.js
// Διαγραφή session cookie

import { clearAuthCookie } from '../../../lib/auth';

export default async function handler(req, res) {
  res.setHeader('Cache-Control','private, no-store');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  clearAuthCookie(res);
  return res.status(200).json({ success: true });
}
