import test from 'node:test';
import assert from 'node:assert/strict';
import { exportSettings, importSettings } from './settingsBackup';

function memoryStore(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

test('les réglages passent d’un appareil à l’autre, rien d’autre', () => {
  const phone = memoryStore({
    'meridian.sellpct.v1': '[10,20,30]',
    'meridian.targets.v1': '{"BTC":40,"ETH":15,"SOL":35,"OTHER":10}',
    'autre.chose': '"secret"',
  });
  const file = exportSettings(phone);
  assert.ok(!file.includes('secret'));
  const computer = memoryStore();
  assert.equal(importSettings(computer, file), 2);
  assert.equal(computer.map.get('meridian.sellpct.v1'), '[10,20,30]');
});

test('un fichier étranger ou des valeurs invalides sont refusés', () => {
  const store = memoryStore();
  assert.throws(() => importSettings(store, 'abc'));
  assert.throws(() => importSettings(store, '{"data":{}}'));
  assert.throws(() => importSettings(store, JSON.stringify({ app: 'meridian-settings', data: { 'meridian.sellpct.v1': [90, 90, 90], '__proto__x': 1 } })));
  assert.equal(store.map.size, 0);
});
