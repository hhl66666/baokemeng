import test from 'node:test';
import assert from 'node:assert/strict';
import { newRun, addXp, xpNeeded } from '../src/core/state.js';
import { validateSave } from '../src/core/save.js';
import { legalChoices, choose, offerChoices } from '../src/systems/upgrades.js';
import { canMove, move, lineClear } from '../src/world/collision.js';

test('new run has a valid persistent state', () => {
  assert.equal(validateSave(newRun()), true);
  assert.equal(validateSave({ version: 1 }), false);
  const run = newRun();
  run.cooldowns.foam = NaN;
  assert.equal(validateSave(run), false);
});
test('movement slides along obstacles without entering furniture', () => {
  assert.equal(canMove(-7.3, -1), false);
  const p = { x: -5.3, z: -1 };
  move(p, -0.5, 0.2);
  assert.equal(p.x, -5.3);
  assert.equal(p.z, -0.8);
  assert.equal(lineClear({ x: -5, z: -1 }, { x: -9, z: -1 }), false);
});
test('experience queues every level without dropping surplus', () => {
  const run = newRun();
  addXp(run, xpNeeded(1) + xpNeeded(2) + 3);
  assert.equal(run.level, 3);
  assert.equal(run.pending, 2);
  assert.equal(run.xp, 3);
});
test('upgrades enforce levels and pending choices', () => {
  const run = newRun();
  assert.throws(() => choose(run, legalChoices(run)[0]));
  run.pending = 1;
  choose(run, legalChoices(run).find(c => c.id === 'foam'));
  assert.equal(run.skills.foam, 2);
  assert.equal(run.pending, 0);
});
test('evolutions require both level-five skills and cannot repeat', () => {
  const run = newRun();
  run.skills.foam = 5;
  run.skills.ice = 4;
  assert.equal(legalChoices(run).some(c => c.id === 'snow'), false);
  run.skills.ice = 5;
  run.pending = 1;
  choose(run, legalChoices(run).find(c => c.id === 'snow'));
  assert.equal(legalChoices(run).some(c => c.id === 'snow'), false);
});
test('completed builds offer explicit heal fallback only', () => {
  const run = newRun();
  run.skills = { foam: 5, ice: 5, espresso: 5, caramel: 5, matcha: 5, cocoa: 5 };
  run.passives = { haste: 3, area: 3, pickup: 3 };
  run.evolutions = ['snow', 'pulse'];
  run.pending = 1;
  run.player.hp = 95;
  assert.equal(legalChoices(run).length, 0);
  choose(run, { type: 'heal' });
  assert.equal(run.player.hp, 100);
});
test('persisted offers use current definitions instead of saved presentation fields', () => {
  const run = newRun();
  run.offered = [{ id: 'ice', type: 'skill', name: '<script>old data</script>', level: 99 }];
  const [choice] = offerChoices(run);
  assert.equal(choice.name, '冰晶环');
  assert.equal(choice.level, 1);
});
test('invalid saved timer and unsupported skill IDs cannot enter simulation', () => {
  const run = newRun();
  run.spawnClock = -0.01;
  assert.equal(validateSave(run), false);
  run.spawnClock = 0;
  run.skills.constructor = 1;
  assert.equal(validateSave(run), false);
});
