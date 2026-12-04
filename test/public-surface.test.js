import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test-service-role';
process.env.SUPABASE_ANON_KEY ??= 'test-anon';

const { limitForms, clientKey } = await import('../src/config/rate-limit.js');

function fakeReq(headers = {}) {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return { get: (name) => lower[name.toLowerCase()], socket: {} };
}

function fakeRes() {
  const res = {
    statusCode: null,
    headers: {},
    body: null,
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  return res;
}

test('the caller is identified by the Cloudflare header first', () => {
  assert.equal(clientKey(fakeReq({ 'CF-Connecting-IP': '1.2.3.4' })), '1.2.3.4');
  assert.equal(clientKey(fakeReq({ 'X-Forwarded-For': '5.6.7.8, 9.9.9.9' })), '5.6.7.8');
  assert.equal(clientKey(fakeReq()), 'unknown');
});

test('a caller may submit a form ten times a minute, then is refused', async () => {
  const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
  const req = fakeReq({ 'CF-Connecting-IP': ip });

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    let passed = false;
    await limitForms(req, fakeRes(), () => { passed = true; });
    assert.equal(passed, true, `attempt ${attempt} should be allowed`);
  }

  const res = fakeRes();
  let passed = false;
  await limitForms(req, res, () => { passed = true; });
  assert.equal(passed, false, 'the eleventh should not reach the handler');
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers['Retry-After'], '60');
});

test('one caller being throttled does not affect another', async () => {
  const busy = fakeReq({ 'CF-Connecting-IP': '198.51.100.1' });
  for (let attempt = 0; attempt < 11; attempt += 1) {
    await limitForms(busy, fakeRes(), () => {});
  }
  let passed = false;
  await limitForms(fakeReq({ 'CF-Connecting-IP': '198.51.100.2' }), fakeRes(), () => { passed = true; });
  assert.equal(passed, true);
});

test('public reads name their columns instead of selecting everything', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/modules/site/site.repository.js', import.meta.url), 'utf8');
  // The leading dot matters: the file's own comment names the old call.
  assert.ok(!/\.select\('\*/.test(source), "no public read may use a wildcard select");
  assert.ok(source.includes('BRANCH_FIELDS'), 'branches name their columns');
  assert.ok(source.includes('.limit(MAX_ROWS)'), 'public lists are bounded');
});

test('CORS refuses every origin when none is configured', async () => {
  const source = await (await import('node:fs/promises'))
    .readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  // The old form passed `undefined` to cors(), which means allow anything.
  assert.ok(!/cors\(config\.corsOrigins\.length \? \{ origin: config\.corsOrigins \} : undefined\)/.test(source));
  assert.ok(source.includes('config.corsOrigins.length ? config.corsOrigins : false'));
});

test('nothing reachable without a password uses the privileged client', async () => {
  const { readFile } = await import('node:fs/promises');
  const publicModules = [
    '../src/modules/site/site.repository.js',
    '../src/modules/forms/form.repository.js',
  ];
  for (const path of publicModules) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.ok(
      /import \{ supabasePublic/.test(source),
      `${path} must use the public client`,
    );
    assert.ok(
      !/import \{ supabase \}/.test(source),
      `${path} must not import the service-role client`,
    );
  }
});

test('the forms ask for nothing back, because anon may not read them', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(
    new URL('../src/modules/forms/form.repository.js', import.meta.url), 'utf8',
  );
  // anon has INSERT but no SELECT on contact_messages, visitors, quiz_results.
  // Strip comments first: the file explains the rule using the same words.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\.insert\([^)]*\)\s*\.select\(/.test(code), 'the insert must not select back');
  assert.ok(!code.includes(".select('id')"), 'no row id is read back');
});

test('both legacy and new Supabase key names are accepted', async () => {
  const load = async (vars) => {
    for (const [k, v] of Object.entries(vars)) process.env[k] = v;
    const mod = await import(`../src/config.js?v=${Math.random()}`);
    for (const k of Object.keys(vars)) delete process.env[k];
    return mod.config.supabase;
  };

  const legacy = await load({
    SUPABASE_SERVICE_ROLE_KEY: 'legacy-secret',
    SUPABASE_ANON_KEY: 'legacy-public',
  });
  assert.equal(legacy.secretKey, 'legacy-secret');
  assert.equal(legacy.publishableKey, 'legacy-public');

  const modern = await load({
    SUPABASE_SECRET_KEY: 'sb_secret_new',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_new',
    SUPABASE_SERVICE_ROLE_KEY: 'legacy-secret',
    SUPABASE_ANON_KEY: 'legacy-public',
  });
  assert.equal(modern.secretKey, 'sb_secret_new', 'the new name wins');
  assert.equal(modern.publishableKey, 'sb_publishable_new', 'the new name wins');
});
