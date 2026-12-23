import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServerApp } from './_server.js';

let appPromise: ReturnType<typeof createServerApp> | undefined;

/**
 * Shared Express adapter for Vercel's file-system API routes.
 * Vercel's non-Next.js routing supports explicit and single-segment dynamic
 * routes, but not Next.js-style catch-all API files.
 */
export default async function handleExpressRequest(
  req: IncomingMessage,
  res: ServerResponse,
) {
  try {
    appPromise ??= createServerApp();
    const app = await appPromise;
    app(req, res);
  } catch (error) {
    console.error('Meridian API initialization failed:', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Le serveur Meridian n’a pas pu démarrer.' }));
    }
  }
}
