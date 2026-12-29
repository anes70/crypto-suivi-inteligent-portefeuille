import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSolanaTokenAmount, solanaTokenAmountProblem } from './solanaTokenAmount';

test('parse les montants Solana JSON string et les entiers sûrs sans arrondi', () => {
  assert.deepEqual(parseSolanaTokenAmount({ amount: '12345678901234567890', decimals: 9 }), { raw: 12345678901234567890n, decimals: 9 });
  assert.deepEqual(parseSolanaTokenAmount({ amount: 12, decimals: '6' }), { raw: 12n, decimals: 6 });
});

test('refuse les montants fractionnaires, imprécis ou les décimales invalides avec une cause exploitable', () => {
  assert.equal(parseSolanaTokenAmount({ amount: 1.5, decimals: 6 }), null);
  assert.equal(parseSolanaTokenAmount({ amount: Number.MAX_SAFE_INTEGER + 1, decimals: 6 }), null);
  assert.equal(parseSolanaTokenAmount({ amount: '1', decimals: 256 }), null);
  assert.equal(parseSolanaTokenAmount({ amount: '1', decimals: '' }), null);
  assert.match(solanaTokenAmountProblem({ amount: 1.5, decimals: 6 }), /amount invalide/);
});
