import { supabasePublic } from '../../config/supabase.js';
import { HttpError } from '../../shared/errors/errors.js';
import { BRANCHES, MEDIA, TESTIMONIES } from '../../shared/utils/table.js';

const MEDIA_FIELDS = 'id, branch_id, owner_id, owner_type, folder, url, sort_order';

/**
 * Everything /v1/site/branches publishes, named.
 *
 * This endpoint is public and unauthenticated, so `select('*')` meant every
 * column of three tables was published the moment it existed - a column added
 * for staff use would have gone out with the next deploy and nobody would
 * have noticed. Listing them makes publishing a decision rather than a
 * default. These are exactly the columns it already served, so nothing
 * changes today; adding one here is now a deliberate act.
 */
const BRANCH_FIELDS = [
  'id', 'slug', 'name', 'subtitle', 'group', 'sort_order', 'is_active', 'workspace',
  'gradient_start', 'gradient_end', 'hero_subtitle', 'hero_image_url', 'short_description',
  'description', 'pastor_name', 'pastor_role', 'pastor_image_url', 'pastor_bio',
  'contact_email', 'contact_phone', 'instagram', 'giving_link',
  'featured_video_title', 'featured_video_url', 'featured_video_thumbnail_url',
  'created_at', 'updated_at',
].join(', ');

const VENUE_FIELDS = [
  'id', 'branch_id', 'name', 'address_line1', 'address_line2', 'city', 'postcode', 'country',
  'latitude', 'longitude', 'parking_info', 'public_transport_info', 'directions_text',
  'is_active', 'created_at',
].join(', ');

const SERVICE_FIELDS = [
  'id', 'branch_id', 'venue_id', 'name', 'type', 'day', 'start_time', 'end_time',
  'description', 'sort_order', 'is_active',
].join(', ');

/** Public reads are unauthenticated, so they are bounded rather than open-ended. */
const MAX_ROWS = 500;

const TESTIMONY_FIELDS = [
  'name',
  'branch_name',
  'category',
  'short_description',
  'description',
  'image_url',
  'is_anonymous',
  'workspace',
  'is_featured',
  'is_featured_giving',
].join(', ');

const EVENT_FIELDS = [
  'id',
  'title',
  'description',
  'location',
  'branch_id',
  'branch_name',
  'start_time',
  'end_time',
  'recurrence',
  'recurrence_days',
  'recurrence_until',
  'is_featured',
  'image_url',
  'category',
  'sites',
  'workspace',
].join(', ');

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

/**
 * Every read below is public, so it runs as `anon` and Row Level Security
 * decides the answer. There is deliberately no fallback to the privileged
 * client: an unauthenticated request should never carry a credential that can
 * read contact_messages.
 */
function db() {
  if (!supabasePublic) {
    throw new HttpError(503, 'Site content needs SUPABASE_PUBLISHABLE_KEY on the API.');
  }
  return supabasePublic;
}

/** Active branches with only their active venues and services. */
function activeBranches() {
  return db()
    .from(BRANCHES)
    .select(`${BRANCH_FIELDS}, venues(${VENUE_FIELDS}), services(${SERVICE_FIELDS})`)
    .eq('is_active', true)
    .eq('venues.is_active', true)
    .eq('services.is_active', true);
}

/** Raw rows, in the same shape the websites read from Supabase. Only public rows. */
export const siteRepository = {
  async branches() {
    return unwrap(
      await activeBranches().order('sort_order', { ascending: true }).limit(MAX_ROWS),
    ) ?? [];
  },

  async branchBySlug(slug) {
    return unwrap(await activeBranches().eq('slug', slug).maybeSingle());
  },

  async media(ownerTypes) {
    return unwrap(
      await db()
        .from(MEDIA)
        .select(MEDIA_FIELDS)
        .in('owner_type', ownerTypes)
        .order('sort_order', { ascending: true })
        .limit(MAX_ROWS),
    ) ?? [];
  },

  async testimonies() {
    const rows = unwrap(
      await db()
        .from(TESTIMONIES)
        .select(TESTIMONY_FIELDS)
        .or('is_published.is.null,is_published.eq.true')
        .limit(MAX_ROWS),
    ) ?? [];
    /* Blanking the name alone still shipped the storyteller's photograph,
       which defeats the point: a face identifies a person more surely than a
       first name does. The branch is left in place - it is where, not who,
       and the sites show it as the location. */
    return rows.map((row) =>
      row.is_anonymous ? { ...row, name: 'Anonymous', image_url: null } : row,
    );
  },

  async events() {
    return unwrap(
      await db()
        .from('events')
        .select(EVENT_FIELDS)
        .order('start_time', { ascending: true })
        .limit(MAX_ROWS),
    ) ?? [];
  },

  async documents() {
    const row = unwrap(
      await db()
        .from('app_config')
        .select('value')
        .eq('key', 'site_documents')
        .maybeSingle(),
    );
    return row?.value ?? {};
  },

  async contents(workspace) {
    const key = workspace === 'kp2' ? 'site_contents_kp2' : 'site_contents_kharis';
    const row = unwrap(
      await db()
        .from('app_config')
        .select('value')
        .eq('key', key)
        .maybeSingle(),
    );
    return row?.value ?? {};
  },
};
