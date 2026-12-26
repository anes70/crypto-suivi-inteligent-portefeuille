import type { IncomingMessage, ServerResponse } from 'node:http';
import handleExpressRequest from './_handler.js';

// Single function for every Express route: the Hobby plan allows 12 functions at most.
// vercel.json rewrites /api/* here and req.url keeps the original path.
export default function handler(req: IncomingMessage, res: ServerResponse) {
  return handleExpressRequest(req, res);
}
