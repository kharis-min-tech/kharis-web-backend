import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { HttpError } from './shared/errors/errors.js';
import { errorResponse } from './shared/middleware/response.js';
import healthRouter from './modules/health.js';
import formRoutes from './modules/forms/form.routes.js';
import siteRoutes from './modules/site/site.routes.js';
import studioRoutes from './modules/studio/studio.routes.js';

export const app = express();
// Filled in by src/index.js under Node; empty on Cloudflare Workers.
export const docsRouter = express.Router();
app.use('/api-docs', docsRouter);
app.disable('x-powered-by');

/**
 * Nothing about this API is meant to be read by a page we did not write, so
 * the headers say so. No referrer leaves with a request, no browser sniffs a
 * JSON body into something executable, and nothing frames a response.
 */
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Frame-Options', 'DENY');
  res.set('Cross-Origin-Resource-Policy', 'same-site');
  next();
});

/**
 * Only the studio calls from a browser; the websites call from their servers
 * and need no CORS at all.
 *
 * An empty CORS_ORIGINS used to mean "allow every origin", so losing one
 * variable silently opened the API to any page on the internet rather than
 * breaking anything a reader would notice. It now means "allow none": the
 * studio stops working, which is the failure you want, because somebody
 * fixes it within the minute.
 */
app.use(cors({ origin: config.corsOrigins.length ? config.corsOrigins : false }));
app.use(express.json({ limit: '100kb' }));

app.use('/health', healthRouter);
// Contact, visit and quiz forms (apps/main and apps/kp2 /api/* proxies).
app.use('/api', formRoutes);
// Public reads for kharis.org and KP2 (apps/main and apps/kp2 siteGet).
app.use('/v1/site', siteRoutes);
// Content Studio accounts and data (apps/content studio-api).
app.use('/v1/studio', studioRoutes);

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json(errorResponse(err.message));
  }
  // Malformed JSON bodies and oversized payloads from express.json().
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
    return res.status(err.status).json(errorResponse(err.type === 'entity.too.large' ? 'Request body is too large' : 'Invalid JSON body'));
  }
  console.error(err);
  // Never forward the raw error: Supabase errors can name tables and columns.
  res.status(500).json({ error: 'Internal server error' });
});
