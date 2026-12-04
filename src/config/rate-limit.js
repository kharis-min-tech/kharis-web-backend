/**
 * Rate limiting for the public form endpoints.
 *
 * The websites verify Turnstile and throttle in their own /api proxies, but
 * this API answers the internet directly, so anything posting straight at the
 * Worker skipped both and met only a honeypot. These endpoints write rows to
 * the database, so that is somebody else's bill and a mailbox full of noise.
 *
 * Cloudflare's rate limiting binding is the real mechanism: its counters are
 * shared across isolates, which a Map in this process is not. Workers reaches
 * bindings through `cloudflare:workers`, a module Node has no idea about, so
 * it is imported defensively and local development falls back to an in-memory
 * counter. That fallback is deliberately approximate - it exists so `npm run
 * dev` behaves like production, not to defend anything.
 */
let workerEnv = null;
try {
  ({ env: workerEnv } = await import('cloudflare:workers'));
} catch {
  workerEnv = null;
}

const WINDOW_SECONDS = 60;
const MAX_IN_WINDOW = 10;

const hits = new Map();

function allowedLocally(key) {
  const now = Date.now();
  const windowStart = now - WINDOW_SECONDS * 1000;
  const recent = (hits.get(key) ?? []).filter((at) => at > windowStart);
  recent.push(now);
  hits.set(key, recent);
  /* Without a scheduler, old keys are swept whenever the map grows. */
  if (hits.size > 5000) {
    for (const [existing, times] of hits) {
      if (!times.some((at) => at > windowStart)) hits.delete(existing);
    }
  }
  return recent.length <= MAX_IN_WINDOW;
}

/** The caller, as well as we can know them behind Cloudflare. */
export function clientKey(req) {
  return (
    req.get('cf-connecting-ip')
    || req.get('x-forwarded-for')?.split(',')[0]?.trim()
    || req.socket?.remoteAddress
    || 'unknown'
  );
}

/**
 * Express middleware. Answers 429 rather than writing the row. It never fails
 * the request open on an unexpected error from the binding, but it also never
 * takes the API down with it: an error there is logged and the request is let
 * through, because losing every form submission is the worse outcome.
 */
export const limitForms = async (req, res, next) => {
  const key = `form:${clientKey(req)}`;
  try {
    const binding = workerEnv?.FORM_RATE_LIMIT;
    const ok = binding
      ? (await binding.limit({ key })).success
      : allowedLocally(key);
    if (ok) return next();
    res.set('Retry-After', String(WINDOW_SECONDS));
    return res.status(429).json({
      status: false,
      message: 'Too many submissions. Please wait a minute and try again.',
      data: null,
    });
  } catch (error) {
    console.error('Rate limit check failed; allowing the request.', error);
    return next();
  }
};
