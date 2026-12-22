import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServerApp } from '../server';

let appPromise: ReturnType<typeof createServerApp> | undefined;

/**
 * Catch-all Vercel Function for the existing Express API routes.
 * The Vite frontend remains a static deployment; this function forwards /api/*
 * requests into the same Express router used by local development.
 */
export default async function handler(req: IncomingMessage, res: ServerResponse) {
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
