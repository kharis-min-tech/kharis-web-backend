import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyWhere,
  parseLimit,
  parseOrder,
  parseRow,
  parseStoragePaths,
  parseView,
  parseWhere,
  resourceFor,
} from '../src/modules/studio/studio.data.rules.js';
import { databaseError } from '../src/modules/studio/studio.data.service.js';
import { mediaTypes } from '../src/modules/site/site.rules.js';

const BRANCH = '3f1c2a7e-8b4d-4c1e-9a2b-1d2e3f4a5b6c';

test('only listed studio tables and operations are allowed', () => {
  assert.equal(resourceFor('events', 'upsert').table, 'events');
  assert.equal(resourceFor('app_config').key, 'key');
  assert.equal(resourceFor('app_config', 'update').key, 'key');
  assert.throws(() => resourceFor('app_config', 'delete'), /can't delete/);
  assert.throws(() => resourceFor('studio_users'), /Unknown studio resource/);
  assert.throws(() => resourceFor('toString'), /Unknown studio resource/);
  // Removed: the studio has no newsletter page, and `authenticated` has no DML
  // grant on the table, so the allowlist entry could only ever have failed.
  assert.throws(() => resourceFor('newsletter_subscribers'), /Unknown studio resource/);
  assert.throws(() => resourceFor('contact_messages', 'upsert'), /can't upsert/);
  assert.throws(() => resourceFor('branches', 'delete'), /can't delete/);
});

test('filters become eq, in, is null and the media branch match', () => {
  const media = resourceFor('media');
  assert.deepEqual(parseWhere(media, { owner_type: 'branch-gallery', branch_id: null }), [
    { column: 'owner_type', op: 'eq', value: 'branch-gallery' },
    { column: 'branch_id', op: 'is', value: null },
  ]);
  assert.deepEqual(parseWhere(resourceFor('events'), { branch_id: [BRANCH] }), [
    { column: 'branch_id', op: 'in', value: [BRANCH] },
  ]);
  assert.deepEqual(parseWhere(media, { branch: BRANCH }), [
    { column: 'branch', op: 'branch', value: BRANCH },
  ]);
  assert.throws(() => parseWhere(media, { branch: 'x),id.neq.0' }), /branch id/);
  assert.throws(() => parseWhere(media, { password: 'x' }), /Can't filter/);
  assert.throws(() => parseWhere(media, { url: { nested: true } }), /Can't filter/);
  assert.throws(() => parseWhere(media, { owner_id: { nested: true } }), /must be text/);
  assert.throws(() => parseWhere(media, {}, { required: true }), /at least one filter/);
});

test('site contents can be saved conditionally on the version that was read', () => {
  const config = resourceFor('app_config', 'update');
  const stamp = '2026-12-05T04:00:00.000Z';
  assert.deepEqual(parseWhere(config, { key: 'site_contents_kp2', updatedAt: stamp }), [
    { column: 'key', op: 'eq', value: 'site_contents_kp2' },
    { column: 'updatedAt', op: 'jsonUpdatedAt', value: stamp },
  ]);
  // Fractional seconds are optional; anything that is not a timestamp is refused,
  // so the value cannot smuggle a filter of its own into the ->> comparison.
  assert.doesNotThrow(() => parseWhere(config, { updatedAt: '2026-12-05T04:00:00Z' }));
  for (const bad of ['', 'now()', '2026-12-05', 'eq.x', 7, null, {}]) {
    assert.throws(() => parseWhere(config, { updatedAt: bad }), /ISO timestamp/);
  }
  // Only app_config declares it.
  assert.throws(() => parseWhere(resourceFor('events'), { updatedAt: stamp }), /Can't filter/);
});

test('the updatedAt filter reads the timestamp out of the stored JSON', () => {
  const calls = [];
  const query = new Proxy({}, {
    get: (_target, method) => (...args) => {
      calls.push([method, ...args]);
      return query;
    },
  });
  const stamp = '2026-12-05T04:00:00.000Z';
  applyWhere(query, parseWhere(resourceFor('app_config'), {
    key: 'site_contents_kharis',
    updatedAt: stamp,
  }));
  assert.deepEqual(calls, [
    ['eq', 'key', 'site_contents_kharis'],
    ['eq', 'value->>updatedAt', stamp],
  ]);
});

test('applyWhere maps each filter onto the Supabase query', () => {
  const calls = [];
  const query = new Proxy({}, {
    get: (_target, method) => (...args) => {
      calls.push([method, ...args]);
      return query;
    },
  });
  applyWhere(query, parseWhere(resourceFor('media'), {
    owner_type: 'branch-video',
    owner_id: [BRANCH],
    branch_id: null,
    branch: BRANCH,
  }));
  assert.deepEqual(calls, [
    ['eq', 'owner_type', 'branch-video'],
    ['in', 'owner_id', [BRANCH]],
    ['is', 'branch_id', null],
    ['or', `branch_id.eq.${BRANCH},owner_id.eq.${BRANCH}`],
  ]);
});

test('rows only carry writable fields', () => {
  const events = resourceFor('events');
  assert.deepEqual(parseRow(events, { title: 'Prayer night' }), { title: 'Prayer night' });
  assert.throws(() => parseRow(events, { title: 'x', created_by: 'me' }), /Unknown events field: created_by/);
  assert.throws(() => parseRow(resourceFor('contact_messages'), { message: 'edited' }), /Unknown/);
  assert.throws(() => parseRow(events, {}), /empty/);
  assert.throws(() => parseRow(events, []), /must be an object/);
});

test('order, limit, view and storage paths are checked', () => {
  const branches = resourceFor('branches');
  assert.deepEqual(parseOrder(branches, '-sort_order'), { column: 'sort_order', ascending: false });
  assert.equal(parseOrder(branches, undefined), null);
  assert.throws(() => parseOrder(branches, 'contact_email'), /Can't sort/);
  assert.equal(parseLimit(undefined), 1000);
  assert.equal(parseLimit(5000), 1000);
  assert.throws(() => parseLimit(0), /whole number/);
  // The picker needs the workspace: a website admin may only choose a branch
  // of the website they run, and the studio can't tell without it.
  assert.equal(parseView(branches, 'options'), 'id, name, is_active, workspace');
  assert.deepEqual(parseWhere(branches, { workspace: 'kp2' }), [
    { column: 'workspace', op: 'eq', value: 'kp2' },
  ]);
  assert.equal(parseView(resourceFor('events')), '*');
  assert.throws(() => parseView(branches, '*, studio_users(*)'), /Unknown branches view/);
  assert.deepEqual(parseStoragePaths(['branches/a.jpg']), ['branches/a.jpg']);
  assert.throws(() => parseStoragePaths(['../secret']), /Invalid file path/);
  assert.throws(() => parseStoragePaths([]), /1 to 50/);
});

test('database errors become safe messages', () => {
  assert.equal(databaseError({ code: '42501', message: 'policy x on table y' }).status, 403);
  assert.equal(databaseError({ code: '23505', message: 'branches_slug_key' }).status, 409);
  assert.equal(databaseError({ code: '22P02' }).status, 400);
  const unknown = { code: 'XX000', message: 'boom' };
  assert.equal(databaseError(unknown), unknown);
});

test('site media types are limited to public ones', () => {
  assert.deepEqual(mediaTypes('branch-gallery, branch-video'), ['branch-gallery', 'branch-video']);
  assert.deepEqual(mediaTypes(undefined), ['branch-gallery', 'branch-video', 'department-video']);
  assert.throws(() => mediaTypes('branch-venue'), /ownerType/);
});

test('a versioned row can be filtered by the updated_at the caller read', () => {
  const events = resourceFor('events', 'update');
  assert.deepEqual(parseWhere(events, { updated_at: '2026-12-08T01:02:03.123456+00:00' }), [
    { column: 'updated_at', op: 'eq', value: '2026-12-08T01:02:03.123456+00:00' },
  ]);
  // However PostgREST spelled it. Postgres parses the string, so the offset
  // and the fraction do not have to come back in the same shape.
  for (const value of [
    '2026-12-08T01:02:03Z',
    '2026-12-08T01:02:03.1Z',
    '2026-12-08 01:02:03.123456+00',
    '2026-12-08T01:02:03+01:00',
  ]) {
    assert.deepEqual(parseWhere(events, { updated_at: value }), [
      { column: 'updated_at', op: 'eq', value },
    ]);
  }
});

test('updated_at has to be a timestamp, and only versioned rows have one', () => {
  const events = resourceFor('events', 'update');
  assert.throws(() => parseWhere(events, { updated_at: 'now()' }), /must be a timestamp/);
  assert.throws(() => parseWhere(events, { updated_at: '' }), /must be a timestamp/);
  assert.throws(() => parseWhere(events, { updated_at: 1 }), /must be a timestamp/);
  // Not every table carries the column, and filtering by one that is not there
  // is a 500 from Postgres rather than a refusal, so it is refused here.
  assert.throws(
    () => parseWhere(resourceFor('media'), { updated_at: '2026-12-08T01:02:03Z' }),
    /Can't filter media by updated_at/,
  );
  assert.throws(
    () => parseWhere(resourceFor('contact_messages'), { updated_at: '2026-12-08T01:02:03Z' }),
    /Can't filter contact_messages by updated_at/,
  );
});

test('updated_at is a version to read back, never a field the studio writes', () => {
  for (const name of [
    'events', 'news', 'testimonies', 'visitors', 'daily_entries', 'daily_messages', 'branches',
  ]) {
    const resource = resourceFor(name, 'update');
    assert.ok(resource.filters.includes('updated_at'), `${name} should be filterable by version`);
    assert.throws(
      () => parseRow(resource, { updated_at: '2026-12-08T01:02:03Z' }),
      /Unknown .* field: updated_at/,
      `${name} must not let the caller set its own version`,
    );
  }
});

test('a version filter becomes a plain equality on the update', () => {
  const calls = [];
  const query = { eq: (column, value) => (calls.push([column, value]), query) };
  applyWhere(query, parseWhere(resourceFor('events', 'update'), {
    id: '3f1c2a7e-8b4d-4c1e-9a2b-1d2e3f4a5b6c',
    updated_at: '2026-12-08T01:02:03.123456+00:00',
  }));
  assert.deepEqual(calls, [
    ['id', '3f1c2a7e-8b4d-4c1e-9a2b-1d2e3f4a5b6c'],
    ['updated_at', '2026-12-08T01:02:03.123456+00:00'],
  ]);
});
