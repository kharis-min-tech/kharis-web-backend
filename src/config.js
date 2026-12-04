// Every environment variable the API reads, in one place. Secrets are read
// here and nowhere else, so nothing below can accidentally echo them.

const env = process.env;

const list = (value) => (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  port: env.PORT || 4000,
  corsOrigins: list(env.CORS_ORIGINS),

  /*
   * Two keys, two jobs.
   *
   * Supabase is replacing the legacy JWT keys (`anon`, `service_role`) with
   * `sb_publishable_...` and `sb_secret_...`, with removal announced for late
   * 2026. Both names are read here so the swap is a secret change and a
   * redeploy, not a code change; the new name wins where both are set.
   *
   * `publishableKey` resolves to the `anon` role, which may read the public
   * tables and insert into the three form tables, and nothing else. It is the
   * key the public endpoints use.
   *
   * `secretKey` bypasses Row Level Security entirely. Only studio sign-in
   * checks and account management need it - everything reachable without a
   * password uses the publishable key, so a leak of this one is not a leak of
   * contact_messages and visitors.
   */
  supabase: {
    url: env.SUPABASE_URL,
    secretKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || null,
    publishableKey: env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || null,
    get key() {
      return this.secretKey || this.publishableKey;
    },
    get hasServiceRole() {
      return Boolean(this.secretKey);
    },
    get anonKey() {
      return this.publishableKey;
    },
    workspace: env.SUPABASE_WORKSPACE || null,
  },

  studio: {
    // Invite and password reset emails link back to {url}/set-password.
    url: (env.STUDIO_URL || '').replace(/\/+$/, '') || null,
  },
};
