import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

// Every Express route needs a matching Vercel function file under api/,
// otherwise Vercel answers with a plain-text 404 ("The page could not be found").
function functionPatterns(dir = 'api', prefix = '/api'): RegExp[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('_')) return [];
    if (entry.isDirectory()) return functionPatterns(join(dir, entry.name), `${prefix}/${entry.name}`);
    if (!entry.name.endsWith('.ts') || entry.name.endsWith('.test.ts')) return [];
    const route = `${prefix}/${entry.name.slice(0, -3)}`.replace(/\[[^\]]+\]/g, '[^/]+');
    return [new RegExp(`^${route}$`)];
  });
}

test('every /api route of server.ts is exposed as a Vercel function', () => {
  const source = readFileSync('server.ts', 'utf8');
  const routes = [...source.matchAll(/app\.(?:get|post|put|patch|delete)\(\s*['"](\/api\/[^'"]+)['"]/g)].map((m) => m[1]);
  assert.ok(routes.length > 10, 'route extraction failed');
  const patterns = functionPatterns();
  const missing = [...new Set(routes)].filter((route) => !patterns.some((pattern) => pattern.test(route)));
  assert.deepEqual(missing, []);
});
