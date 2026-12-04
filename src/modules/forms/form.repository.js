import { supabasePublic } from '../../config/supabase.js';
import { HttpError } from '../../shared/errors/errors.js';
import { BRANCHES } from '../../shared/utils/table.js';

/**
 * The three public forms, as `anon`.
 *
 * These endpoints are open to the internet, so they used to be the clearest
 * argument against the service role key: a credential that bypasses Row Level
 * Security, reachable by anyone who can POST. The `anon` role may INSERT into
 * contact_messages, visitors and quiz_results and may read none of them, so a
 * leak here can add a row and cannot read a single message.
 *
 * That policy is why the insert asks for nothing back. anon has no SELECT on
 * these tables, so `.select('id')` would be refused outright - the row id is
 * not something a form submitter needs to know anyway.
 */
function db() {
  if (!supabasePublic) {
    throw new HttpError(503, 'Forms need SUPABASE_PUBLISHABLE_KEY on the API.');
  }
  return supabasePublic;
}

export const formRepository = {
  async branches() {
    const { data, error } = await db()
      .from(BRANCHES)
      .select('id, name, workspace, contact_email')
      .eq('is_active', true);

    if (error) throw error;
    return data ?? [];
  },

  async insert(table, row) {
    const { error } = await db().from(table).insert(row);
    if (error) throw error;
    return { id: null };
  },
};
