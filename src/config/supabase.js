import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

const { url: SUPABASE_URL, key: SUPABASE_KEY } = config.supabase;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  throw new Error('Set SUPABASE_URL and a Supabase key (secret and/or publishable) in .env');
}

/**
 * The privileged client. The secret (service role) key bypasses Row Level
 * Security, so it must never be shipped to a browser, and nothing reachable
 * without a password should use it.
 *
 * What still needs it: checking a studio access token, and the Auth admin API
 * for inviting, resetting and deleting accounts. Those have no equivalent
 * under the publishable key.
 */
export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  { auth: { persistSession: false } },
);

/**
 * The public client, for everything anyone can reach without signing in: the
 * website reads and the three public forms.
 *
 * It resolves to the `anon` role, so Row Level Security is what decides the
 * answer. That is the whole point - these endpoints used the service role,
 * which meant a public, unauthenticated request carried a credential that
 * could read every table in the project, contact_messages and visitors
 * included. The policies already say what anon may see (active branches,
 * published testimonies, and nothing at all in the form tables); this lets
 * them do their job.
 *
 * Null when no publishable key is set, so callers can answer 503 rather than
 * quietly falling back to the privileged client.
 */
export const supabasePublic = config.supabase.publishableKey
  ? createClient(
    SUPABASE_URL,
    config.supabase.publishableKey,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
  : null;

/**
 * A client that acts as the signed-in Content Studio user. It uses the public key
 * plus their access token, so Row Level Security decides what they can read and write.
 * Returns null when no publishable key is set; never falls back to the secret key.
 */
export function supabaseAs(accessToken) {
  if (!config.supabase.publishableKey) return null;
  return createClient(SUPABASE_URL, config.supabase.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

// Rows are shared between the website and the app; this picks the app's rows.
// Leave unset to return every workspace.
export const WORKSPACE = config.supabase.workspace;

export function forWorkspace(query) {
  return WORKSPACE ? query.eq('workspace', WORKSPACE) : query;
}
