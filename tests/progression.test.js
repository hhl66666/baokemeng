import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS } from '../src/data/maps.js';
import { SKILLS, STORAGE_KEYS } from '../src/config.js';
import { newRun } from '../src/core/state.js';
import { SaveStore, migrateRun, migrateProfile, validateSave, validProfile } from '../src/core/save.js';
import { DEFAULT_POOL, FRAGMENTS, newProfile, settleProfile, validateLoadout, skinUnlocked, skillUnlocked } from '../src/data/progression.js';
import { legalChoices, choose } from '../src/systems/upgrades.js';
import { canMove, lineClear } from '../src/world/collision.js';
import { spawnEnemy, createEnemyState } from '../src/systems/spawner.js';
import { bossFootprints, insideFootprint } from '../src/systems/boss.js';

function storageWith(values = {}) {
  const data = new Map(Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]));
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}
function win(mapId = 'morning') {
  const run = newRun({ ...newProfile().loadout, mapId });
  run.result = 'win';
  run.materials = 15;
  return run;
}

test('new game starts with only its fixed skill and five distinct base candidates', () => {
  const profile = newProfile(), run = newRun(profile.loadout);
  assert.equal(validateLoadout(profile.loadout, profile), true);
  assert.equal(validProfile(profile), true);
  assert.equal(run.skillLimit, 6);
  assert.deepEqual(run.skills, { foam: 1 });
  assert.equal(run.skillPool.length, 5);
  assert.ok(run.skillPool.every(id => id !== 'foam' && skillUnlocked(profile, id)));
  assert.deepEqual(Object.keys(run.cooldowns).sort(), Object.keys(SKILLS).sort());
});
test('candidate selection requires exactly five different unlocked skills, excluding fixed skill', () => {
  const profile = newProfile(), loadout = profile.loadout;
  for (const pool of [DEFAULT_POOL.slice(1), [...DEFAULT_POOL, 'storm'], ['foam', ...DEFAULT_POOL.slice(1)], Array(5).fill('ice'), ['storm', ...DEFAULT_POOL.slice(1)]]) {
    assert.equal(validateLoadout({ ...loadout, skillPool: pool }, profile), false);
  }
  assert.equal(validateLoadout({ ...loadout, skinId: 'midnight' }, profile), false);
  assert.equal(validateLoadout({ ...loadout, mapId: 'missing' }, profile), false);
});
test('all six selected skills can be acquired but unselected skills never enter upgrade pool', () => {
  const profile = newProfile();
  profile.skillFragments.storm = FRAGMENTS.skillRequired;
  const run = newRun({ ...profile.loadout, skillPool: ['storm', ...DEFAULT_POOL.slice(1)] });
  assert.equal(legalChoices(run).some(choice => choice.id === 'ice'), false);
  for (const id of run.skillPool) {
    run.pending++;
    choose(run, legalChoices(run).find(choice => choice.id === id));
  }
  assert.equal(Object.keys(run.skills).length, 6);
  assert.equal(validateSave(run), true);
  assert.equal(legalChoices(run).filter(choice => choice.type === 'skill').length, 6);
});
test('each store awards its own skin and skill fragments exactly once per run', () => {
  for (const map of Object.values(MAPS)) {
    const run = win(map.id);
    const profile = settleProfile(newProfile(), run);
    assert.equal(profile.skinFragments[map.reward.skin], 3);
    assert.equal(profile.skillFragments[map.reward.skill], 2);
    assert.equal(profile.materials, 15);
    assert.equal(profile.wins, 1);
    assert.equal(validProfile(profile), true);
    assert.deepEqual(settleProfile(profile, run), profile);
  }
});
test('third victory unlocks skin and skill; later drops convert to materials', () => {
  let profile = newProfile();
  for (let i = 0; i < 3; i++) profile = settleProfile(profile, win('rain'));
  assert.equal(skinUnlocked(profile, 'midnight'), true);
  assert.equal(skillUnlocked(profile, 'storm'), true);
  assert.equal(profile.skinFragments.midnight, 9);
  assert.equal(profile.skillFragments.storm, 6);
  assert.deepEqual(profile.receipts.at(-1).unlocked, ['雨夜蓝调', '蒸汽风暴']);
  const fourth = settleProfile(profile, win('rain'));
  assert.equal(fourth.materials - profile.materials, 20);
  assert.equal(fourth.receipts.at(-1).skin.converted, 3);
  assert.equal(fourth.receipts.at(-1).skill.converted, 2);
  assert.equal(validProfile(fourth), true);
});
test('failure and quit retain materials without awarding boss fragments', () => {
  for (const result of ['lose', 'quit']) {
    const run = win();
    run.result = result;
    run.materials = 3;
    const profile = settleProfile(newProfile(), run);
    assert.equal(profile.materials, 3);
    assert.equal(profile.wins, 0);
    assert.equal(profile.skinFragments.sunrise, 0);
    assert.equal(profile.skillFragments.roast, 0);
    assert.equal(profile.receipts[0].skin, null);
  }
});
test('v1 profile migration preserves currency wins and settlement IDs without retrospective fragments', () => {
  const old = { materials: 51, wins: 3, settled: ['old-run'] };
  const profile = migrateProfile(old);
  assert.equal(validProfile(profile), true);
  assert.equal(profile.materials, 51);
  assert.equal(profile.wins, 3);
  assert.deepEqual(profile.settled, ['old-run']);
  assert.equal(profile.skinFragments.sunrise, 0);
  assert.deepEqual(profile.loadout.skillPool, DEFAULT_POOL);
  assert.deepEqual(old, { materials: 51, wins: 3, settled: ['old-run'] });
  assert.equal(validProfile(migrateProfile({ wins: 1 })), false);
});
test('v1 run migration preserves four-slot rules, selected offers and old reward policy', () => {
  const original = win();
  original.version = 1;
  for (const key of ['mapId', 'skinId', 'skillPool', 'skillLimit', 'legacy']) delete original[key];
  for (const key of Object.keys(original.cooldowns)) if (!['foam', 'ice', 'espresso', 'caramel'].includes(key)) delete original.cooldowns[key];
  original.offered = [{ id: 'ice', type: 'skill' }];
  const run = migrateRun(original);
  assert.equal(validateSave(run), true);
  assert.equal(run.skillLimit, 4);
  assert.deepEqual(run.offered, original.offered);
  assert.deepEqual(legalChoices(run).filter(choice => choice.type === 'skill').map(choice => choice.id), ['foam', 'ice', 'espresso', 'caramel']);
  const profile = settleProfile(newProfile(), run);
  assert.equal(profile.materials, 15);
  assert.equal(profile.skinFragments.sunrise, 0);
  delete original.cooldowns.foam;
  assert.equal(validateSave(migrateRun(original)), false);
});
test('older v2 profiles and runs default to Xiaoman when character IDs are absent', () => {
  const profile = newProfile();
  delete profile.loadout.characterId;
  const migratedProfile = migrateProfile(profile);
  assert.equal(migratedProfile.loadout.characterId, 'xiaoman');
  assert.equal(validProfile(migratedProfile), true);
  const run = newRun(profile.loadout);
  delete run.characterId;
  assert.equal(migrateRun(run).characterId, 'xiaoman');
  assert.equal(validateSave(migrateRun(run)), true);
});
test('snapshot persists independently of later homepage configuration', () => {
  const storage = storageWith(), store = new SaveStore(storage, () => {});
  const run = newRun(store.profile.loadout);
  assert.equal(store.persist(run), true);
  assert.equal(store.saveLoadout({ ...store.profile.loadout, mapId: 'garden' }), true);
  const reloaded = new SaveStore(storage, () => {});
  assert.equal(reloaded.savedRun.mapId, 'morning');
  assert.equal(reloaded.profile.loadout.mapId, 'garden');
  assert.deepEqual(reloaded.savedRun.skillPool, DEFAULT_POOL);
});
test('interrupted fragment write is retryable without duplicate payout or lost prior inventory', () => {
  const storage = storageWith(), messages = [];
  const store = new SaveStore(storage, message => messages.push(message));
  const run = win('garden');
  const setItem = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === STORAGE_KEYS.profile) throw new Error('test profile quota');
    setItem(key, value);
  };
  const originalError = console.error;
  console.error = () => {};
  try { assert.equal(store.persist(run), false); } finally { console.error = originalError; }
  assert.equal(store.profile.skinFragments.botanical, 0);
  assert.equal(messages.length, 1);
  storage.setItem = setItem;
  const recovered = new SaveStore(storage, () => {});
  assert.equal(recovered.persist(recovered.savedRun), true);
  assert.equal(recovered.persist(recovered.savedRun), true);
  assert.equal(recovered.profile.skinFragments.botanical, 3);
  assert.equal(recovered.profile.skillFragments.blossom, 2);
});
test('corrupt profile prevents both loadout overwrite and reward overwrite', () => {
  const bad = { ...newProfile(), skinFragments: {} };
  const storage = storageWith({ [STORAGE_KEYS.profile]: bad });
  const store = new SaveStore(storage, () => {});
  const before = storage.getItem(STORAGE_KEYS.profile);
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal(store.saveLoadout(newProfile().loadout), false);
    assert.equal(store.persist(win()), false);
  } finally { console.error = originalError; }
  assert.equal(storage.getItem(STORAGE_KEYS.profile), before);
});
test('v2 validation rejects illegal snapshots without throwing on malformed candidate data', () => {
  for (const patch of [
    { skillPool: {} }, { skillPool: ['ice'] }, { skillPool: [...DEFAULT_POOL.slice(1), 'constructor'] },
    { legacy: true, skillPool: {} }, { mapId: 'constructor' }, { skinId: 'constructor' }, { skillLimit: 7 },
    { skills: { foam: 1, storm: 1 } },
  ]) assert.equal(validateSave({ ...newRun(), ...patch }), false);
});
test('every map has valid spawn, boss spawn, obstacle collision and connected walkable floor', () => {
  const layoutSignatures = new Set();
  for (const map of Object.values(MAPS)) {
    assert.ok(canMove(map.spawn.x, map.spawn.z, 0.38, map));
    assert.ok(canMove(map.bossSpawn.x, map.bossSpawn.z, 0.8, map));
    layoutSignatures.add(JSON.stringify(map.obstacles));
    for (const obstacle of map.obstacles) {
      assert.equal(canMove(obstacle.x, obstacle.z, 0.38, map), false);
      assert.equal(lineClear({ x: obstacle.x - obstacle.w / 2 - 0.5, z: obstacle.z }, { x: obstacle.x, z: obstacle.z }, map), false);
    }
    // 半格网格上的所有合法中心必须连通，验证家具没切断整张战场。
    const points = new Set();
    for (let x = -18; x <= 18; x++) for (let z = -20; z <= 20; z++) {
      if (canMove(x / 2, z / 2, 0.38, map)) points.add(`${x},${z}`);
    }
    const start = `${map.spawn.x * 2},${map.spawn.z * 2}`, queue = [start], visited = new Set(queue);
    for (let i = 0; i < queue.length; i++) {
      const [x, z] = queue[i].split(',').map(Number);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${x + dx},${z + dz}`;
        if (points.has(key) && !visited.has(key)) { visited.add(key); queue.push(key); }
      }
    }
    assert.equal(visited.size, points.size, `${map.id} disconnected floor`);
    const run = newRun({ ...newProfile().loadout, mapId: map.id });
    for (let i = 0; i < 20; i++) spawnEnemy(run, 'bean');
    assert.ok(run.enemies.length > 0);
    assert.ok(run.enemies.every(enemy => canMove(enemy.x, enemy.z, 0.45, map) &&
      Math.hypot(enemy.x - run.player.x, enemy.z - run.player.z) >= 9));
    assert.equal(validateSave(run), true);
  }
  assert.equal(layoutSignatures.size, 3);
});
test('boss patterns have distinct footprints and restore deterministically from target snapshot', () => {
  const counts = [];
  for (const map of Object.values(MAPS)) {
    const run = newRun({ ...newProfile().loadout, mapId: map.id });
    const boss = createEnemyState('boss', 0, -3, map.boss.hp);
    boss.windup = 1;
    boss.direction = { x: 0, z: 3 };
    const footprints = bossFootprints(run, boss);
    counts.push(footprints.length);
    assert.equal(footprints.some(footprint => insideFootprint(run.player, footprint)), true);
    assert.equal(footprints.some(footprint => insideFootprint({ x: 8, z: 9 }, footprint)), false);
    assert.deepEqual(bossFootprints(JSON.parse(JSON.stringify(run)), JSON.parse(JSON.stringify(boss))), footprints);
  }
  assert.deepEqual(counts, [1, 2, 3]);
});
