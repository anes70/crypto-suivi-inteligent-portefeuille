import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';

test('Vercel catch-all forwards API requests to the existing Express routes', async () => {
  const previousVercel = process.env.VERCEL;
  process.env.VERCEL = '1';

  try {
    const { default: handler } = await import('./[...path]');
    const server = createServer((req, res) => {
      void handler(req, res);
    });

    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    try {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const response = await fetch(`http://127.0.0.1:${address.port}/api/config/status`);
      assert.equal(response.status, 200);

      const payload = await response.json() as Record<string, unknown>;
      assert.equal(typeof payload.basePublicRpc, 'string');
      assert.equal(typeof payload.solanaPublicRpc, 'string');
      assert.equal(typeof payload.geminiConfigured, 'boolean');
      assert.equal(typeof payload.groqConfigured, 'boolean');
    } finally {
      server.close();
      await once(server, 'close');
    }
  } finally {
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
  }
});
