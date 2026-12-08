import { badRequest, notfound } from '../../shared/errors/errors.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Date.prototype.toISOString, which is what the studio stores.
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
// A timestamptz as PostgREST hands it back, which is what a versioned row's
// `updated_at` is compared against. Postgres parses the string, so the exact
// spelling of the offset does not have to match what was read.
const ROW_VERSION = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)?$/;
const MAX_LIMIT = 1000;
const MAX_IN = 500;

/**
 * Tables Content Studio may use, the fields it may write, and what it may filter
 * and sort by. Row Level Security still decides which rows each account can touch.
 *   ops: list, count, insert, upsert, update, delete
 *   key: primary key used by /:resource/:id (default id)
 *   versioned: the row carries `updated_at`, so the studio can save it
 *     conditionally on the value it read and be refused rather than
 *     overwrite someone. Adds `updated_at` to the filters; never a column,
 *     since a database trigger is what sets it.
 */
export const RESOURCES = {
  events: {
    table: 'events',
    versioned: true,
    ops: ['list', 'count', 'upsert', 'update', 'delete'],
    columns: [
      'id', 'title', 'description', 'location', 'branch_id', 'branch_name', 'start_time',
      'end_time', 'category', 'recurrence', 'recurrence_days', 'recurrence_until', 'sites',
      'is_featured', 'image_url', 'workspace',
    ],
    filters: ['id', 'workspace', 'branch_id'],
    orders: ['start_time'],
  },
  sermons: {
    table: 'sermons',
    ops: ['list', 'count', 'upsert', 'update', 'delete'],
    columns: [
      'id', 'title', 'speaker', 'date', 'series', 'description', 'video_url', 'audio_url',
      'thumbnail', 'published',
    ],
    filters: ['id'],
    orders: ['date'],
  },
  news: {
    table: 'news',
    versioned: true,
    ops: ['list', 'count', 'upsert', 'update', 'delete'],
    columns: ['id', 'workspace', 'title', 'body', 'image', 'published'],
    filters: ['id', 'workspace'],
    orders: ['created_at'],
  },
  testimonies: {
    table: 'testimonies',
    versioned: true,
    ops: ['list', 'count', 'upsert', 'update', 'delete'],
    columns: [
      'id', 'name', 'branch_name', 'category', 'short_description', 'description', 'image_url',
      'is_anonymous', 'workspace', 'is_featured', 'is_featured_giving', 'is_published',
    ],
    filters: ['id', 'workspace'],
    orders: ['name'],
  },
  visitors: {
    table: 'visitors',
    versioned: true,
    ops: ['list', 'count', 'upsert', 'update', 'delete'],
    columns: ['id', 'name', 'email', 'phone', 'branch_name', 'message'],
    filters: ['id'],
    orders: ['created_at'],
  },
  daily_entries: {
    table: 'daily_entries',
    versioned: true,
    ops: ['list', 'count', 'upsert', 'update', 'delete'],
    columns: ['id', 'workspace', 'kind', 'date', 'title', 'body', 'reference'],
    filters: ['id', 'workspace', 'kind'],
    orders: ['date'],
  },
  daily_messages: {
    table: 'daily_messages',
    versioned: true,
    ops: ['list', 'count', 'upsert', 'update', 'delete'],
    columns: ['id', 'date', 'day', 'workspace', 'sermon_id', 'sermon_title', 'note'],
    filters: ['id'],
    orders: ['date'],
    conflicts: ['date'],
  },
  /*
   * One row per thing, and `value` is the whole thing. Site contents is a
   * single JSON document per website, so two editors saving at once would
   * overwrite each other's pages wholesale -- not just the page they were both
   * looking at.
   *
   * `update` plus the `updatedAt` filter is how that is avoided: the caller
   * says which version it read, the filter matches on the timestamp inside the
   * stored document, and the write lands only if nobody has saved since. One
   * atomic UPDATE, so there is no read-then-write gap to lose a page in.
   */
  app_config: {
    table: 'app_config',
    key: 'key',
    ops: ['list', 'count', 'upsert', 'update'],
    columns: ['key', 'value'],
    filters: ['key', 'updatedAt'],
    orders: [],
  },
  featured_videos: {
    table: 'featured_videos',
    ops: ['list', 'count', 'upsert', 'update', 'delete'],
    columns: ['id', 'workspace', 'title', 'video_url', 'published'],
    filters: ['id', 'workspace'],
    orders: [],
  },
  contact_messages: {
    table: 'contact_messages',
    ops: ['list', 'count', 'update', 'delete'],
    columns: ['status'],
    filters: ['id', 'workspace', 'status'],
    orders: ['created_at'],
  },
  branches: {
    table: 'branches',
    versioned: true,
    ops: ['list', 'count', 'insert', 'update'],
    columns: [
      'name', 'slug', 'subtitle', 'short_description', 'description', 'hero_image_url',
      'pastor_name', 'pastor_role', 'pastor_image_url', 'pastor_bio', 'contact_email',
      'contact_phone', 'instagram', 'giving_link', 'sort_order', 'is_active', 'workspace',
    ],
    // workspace: so the studio can count a website's branches, and scope a
    // branch picker to the website the editor actually runs.
    filters: ['id', 'slug', 'workspace'],
    orders: ['sort_order', 'name'],
    views: { full: '*, venues(*), services(*)', options: 'id, name, is_active, workspace' },
  },
  venues: {
    table: 'venues',
    ops: ['list', 'insert', 'update', 'delete'],
    columns: [
      'branch_id', 'name', 'address_line1', 'address_line2', 'city', 'postcode', 'country',
      'latitude', 'longitude', 'parking_info', 'public_transport_info', 'is_active',
    ],
    filters: ['id', 'branch_id'],
    orders: [],
  },
  services: {
    table: 'services',
    ops: ['list', 'insert', 'update', 'delete'],
    columns: [
      'branch_id', 'name', 'type', 'day', 'start_time', 'description', 'sort_order', 'is_active',
      'venue_id',
    ],
    filters: ['id', 'branch_id'],
    orders: ['sort_order'],
  },
  media: {
    table: 'media',
    ops: ['list', 'count', 'insert', 'update', 'delete'],
    columns: [
      'owner_type', 'owner_id', 'branch_id', 'storage_path', 'url', 'folder', 'sort_order',
    ],
    filters: ['id', 'owner_type', 'owner_id', 'branch_id', 'branch'],
    orders: ['sort_order'],
  },
};

export function resourceFor(name, op) {
  const resource = Object.hasOwn(RESOURCES, name) ? RESOURCES[name] : null;
  if (!resource) throw notfound('Unknown studio resource');
  if (op && !resource.ops.includes(op)) throw badRequest(`Studio can't ${op} ${name}`);
  const merged = { name, key: 'id', views: {}, conflicts: [], versioned: false, ...resource };
  if (merged.versioned) merged.filters = [...merged.filters, 'updated_at'];
  return merged;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isScalar(value) {
  return ['string', 'number', 'boolean'].includes(typeof value);
}

/**
 * Turns { column: value } into filters. A value can be a string, number or boolean
 * (equals), null (is null) or an array (in). `branch` on media matches branch_id or owner_id,
 * and `updatedAt` on app_config matches the timestamp inside the stored JSON.
 */
export function parseWhere(resource, where, { required = false } = {}) {
  if (where == null) where = {};
  if (!isPlainObject(where)) throw badRequest('where must be an object');
  const filters = Object.entries(where).map(([column, value]) => {
    if (!resource.filters.includes(column)) throw badRequest(`Can't filter ${resource.name} by ${column}`);
    if (column === 'branch') {
      if (typeof value !== 'string' || !UUID.test(value)) throw badRequest('branch must be a branch id');
      return { column, op: 'branch', value };
    }
    if (column === 'updated_at') {
      if (typeof value !== 'string' || !ROW_VERSION.test(value)) {
        throw badRequest('updated_at must be a timestamp');
      }
      return { column, op: 'eq', value };
    }
    if (column === 'updatedAt') {
      if (typeof value !== 'string' || !ISO_TIMESTAMP.test(value)) {
        throw badRequest('updatedAt must be an ISO timestamp');
      }
      return { column, op: 'jsonUpdatedAt', value };
    }
    if (value === null) return { column, op: 'is', value: null };
    if (Array.isArray(value)) {
      if (value.length > MAX_IN || !value.every(isScalar)) {
        throw badRequest(`${column} must be a list of up to ${MAX_IN} values`);
      }
      return { column, op: 'in', value };
    }
    if (!isScalar(value)) throw badRequest(`${column} must be text, a number, true/false or null`);
    return { column, op: 'eq', value };
  });
  if (required && !filters.length) throw badRequest('Add at least one filter');
  return filters;
}

export function parseOrder(resource, order) {
  if (order == null || order === '') return null;
  if (typeof order !== 'string') throw badRequest('order must be a column name');
  const descending = order.startsWith('-');
  const column = descending ? order.slice(1) : order;
  if (!resource.orders.includes(column)) throw badRequest(`Can't sort ${resource.name} by ${column}`);
  return { column, ascending: !descending };
}

export function parseLimit(limit) {
  if (limit == null) return MAX_LIMIT;
  const value = Number(limit);
  if (!Number.isInteger(value) || value < 1) throw badRequest('limit must be a whole number above 0');
  return Math.min(value, MAX_LIMIT);
}

export function parseView(resource, view) {
  if (view == null || view === '') return '*';
  if (!Object.hasOwn(resource.views, view)) throw badRequest(`Unknown ${resource.name} view`);
  return resource.views[view];
}

/** Only the resource's writable fields; anything else is rejected so mistakes surface. */
export function parseRow(resource, row) {
  if (!isPlainObject(row)) throw badRequest('row must be an object');
  const unknown = Object.keys(row).filter((column) => !resource.columns.includes(column));
  if (unknown.length) throw badRequest(`Unknown ${resource.name} field: ${unknown.join(', ')}`);
  if (!Object.keys(row).length) throw badRequest('row is empty');
  return row;
}

export function parseConflict(resource, onConflict) {
  if (onConflict == null || onConflict === '') return undefined;
  if (!resource.conflicts.includes(onConflict)) throw badRequest(`Can't upsert ${resource.name} on ${onConflict}`);
  return onConflict;
}

export function parseKey(resource, value) {
  const key = String(value ?? '').trim();
  if (!key || key.length > 200) throw badRequest(`Invalid ${resource.key}`);
  if (resource.key === 'id' && !UUID.test(key)) throw badRequest('Invalid id');
  return key;
}

export function parseBranchId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw badRequest('Invalid branch id');
  return value;
}

/** Paths in the legacy Supabase Storage bucket (older uploads). */
export function parseStoragePaths(paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > 50) {
    throw badRequest('paths must be a list of 1 to 50 file paths');
  }
  return paths.map((path) => {
    const value = typeof path === 'string' ? path.trim() : '';
    if (!value || value.length > 500 || value.includes('..') || value.startsWith('/')) {
      throw badRequest('Invalid file path');
    }
    return value;
  });
}

/** Applies parsed filters to a Supabase query. */
export function applyWhere(query, filters) {
  let next = query;
  for (const filter of filters) {
    if (filter.op === 'eq') next = next.eq(filter.column, filter.value);
    else if (filter.op === 'in') next = next.in(filter.column, filter.value);
    else if (filter.op === 'is') next = next.is(filter.column, null);
    else if (filter.op === 'branch') {
      next = next.or(`branch_id.eq.${filter.value},owner_id.eq.${filter.value}`);
    }
    // ->> reads the key out of the stored JSON as text. The value is checked
    // against ISO_TIMESTAMP first, so nothing here can carry a filter payload.
    else if (filter.op === 'jsonUpdatedAt') next = next.eq('value->>updatedAt', filter.value);
  }
  return next;
}
