import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

function functionFiles(dir = 'api'): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('_')) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return functionFiles(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

test('the deployment stays within the Vercel Hobby limit of 12 functions', () => {
  assert.ok(functionFiles().length <= 12, functionFiles().join(', '));
});

// Without this rewrite Vercel answers Express routes with a plain-text 404.
test('every /api request without its own function reaches the Express app', () => {
  const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.ok(rewrites.some((r: { source: string; destination: string }) =>
    r.source === '/api/(.*)' && r.destination === '/api/server'));
  assert.ok(existsSync('api/server.ts'));
});
