import type { IncomingMessage, ServerResponse } from 'node:http';
import handleExpressRequest from '../../../_handler.js';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return handleExpressRequest(req, res);
}
