import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { nextTick } from 'vue';
import { Game } from '../src/core/game.js';
import { WorldView } from '../src/world/view.js';
import { validateSave, SaveStore } from '../src/core/save.js';
import { legalChoices } from '../src/systems/upgrades.js';
import { STORAGE_KEYS } from '../src/config.js';
import { MAPS } from '../src/data/maps.js';
import { newRun } from '../src/core/state.js';
import { DEFAULT_POOL, FRAGMENTS } from '../src/data/progression.js';
import { createEnemyState } from '../src/systems/spawner.js';
import { updateSkills } from '../src/systems/combat.js';
import { updateEnemies } from '../src/entities/enemy.js';
import { bossFootprints } from '../src/systems/boss.js';
import { updatePlayer } from '../src/world/player.js';

function eventTarget() {
  const handlers = new Map();
  return {
    addEventListener(name, callback) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(callback);
    },
    removeEventListener(name, callback) { handlers.get(name)?.delete(callback); },
    dispatch(name, event = {}) { for (const callback of handlers.get(name) ?? []) callback(event); },
  };
}
function runtime() {
  const doc = document;
  doc.open();
  doc.write(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
  doc.close();
  const element = id => doc.getElementById(id);
  class Renderer {
    constructor() { this.shadowMap = {}; }
    setPixelRatio() {} setSize() {} render() {}
    dispose() {} forceContextLoss() {}
  }
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const host = {
    ...eventTarget(), innerWidth: 1024, innerHeight: 768, devicePixelRatio: 1,
    localStorage: storage, performance: { now: () => 0 },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  };
  const world = new WorldView(element('world'), { host, doc, Renderer });
  const game = new Game({ doc, host, world });
  game.begin();
  return { game, data, host, doc, storage };
}
test('HUD shows at most two empty skill slots without hiding learned skills', async () => {
  const { game, doc } = runtime();
  const hud = game.hud;
  const run = newRun();
  const skills = doc.getElementById('skills');
  hud.update(run);
  await nextTick();
  assert.equal((skills.innerHTML.match(/class="skill empty"/g) ?? []).length, 2);
  assert.equal(run.skillLimit, 6);
  for (const id of run.skillPool.slice(0, run.skillLimit)) run.skills[id] = 1;
  hud.update(run);
  await nextTick();
  assert.equal((skills.innerHTML.match(/class="skill"/g) ?? []).length, Object.keys(run.skills).length);
  assert.equal((skills.innerHTML.match(/class="skill empty"/g) ?? []).length, Math.min(2, run.skillLimit - Object.keys(run.skills).length));
});
test('Vue HUD renders snapshots, notices, pause and joystick reset', async () => {
  const { game, doc, host } = runtime();
  const get = id => doc.getElementById(id);
  game.run.player.hp = 48;
  game.run.time = 72;
  game.run.xp = 3;
  game.run.cooldowns.foam = 0.45;
  game.run.enemies.push({ type: 'boss', hp: 50, maxHp: 100 });
  game.hud.update(game.run);
  game.run.player.hp = 99;
  await nextTick();
  assert.equal(get('hp-text').textContent, '48 / 100');
  assert.equal(get('hp').style.width, '48%');
  assert.equal(get('clock').textContent, '01:12');
  assert.equal(get('cd-foam').style.width, '50%');
  assert.equal(get('boss-bar').hidden, false);
  assert.equal(get('boss-hp').style.width, '50%');
  let retries = 0;
  game.hud.notify('<b>保存失败</b>', () => retries++);
  await nextTick();
  assert.equal(get('notice').hidden, false);
  assert.ok(get('notice').textContent.includes('<b>保存失败</b>'));
  assert.equal(get('notice').querySelector('b'), null);
  get('notice').querySelector('button').click();
  assert.equal(retries, 1);
  game.hud.notify(null);
  game.input.handlePointer({ clientX: 32, clientY: 0 });
  await nextTick();
  assert.equal(get('notice').hidden, true);
  assert.notEqual(get('stick').style.transform, 'translate(0px, 0px)');
  get('pause').click();
  await nextTick();
  assert.equal(game.mode, 'paused');
  assert.equal(get('stick').style.transform, 'translate(0px, 0px)');
  host.dispatch('keydown', { key: 'p', target: doc.createElement('input') });
  assert.equal(game.mode, 'paused');
  game.menu();
  await nextTick();
  assert.equal(doc.querySelector('.gameplay-hud').hidden, true);
  game.dispose();
});
test('real scene initializes and one minute of combat stays finite and bounded', () => {
  const { game } = runtime();
  for (let i = 0; i < 3600; i++) {
    game.run.player.hp = 100;
    while (game.run.pending) game.selectUpgrade(game.run.offered[0]);
    game.update(1 / 60);
  }
  assert.equal(validateSave(game.run), true);
  assert.ok(game.run.time > 59);
  assert.ok(game.run.kills > 0);
  assert.ok(game.run.enemies.length <= 70);
});
test('boss entrance pauses exactly once and persists a valid state', () => {
  const { game } = runtime();
  game.run.time = 299.99;
  game.update(0.02);
  assert.equal(game.mode, 'paused');
  assert.equal(game.run.enemies.filter(e => e.type === 'boss').length, 1);
  assert.equal(validateSave(game.run), true);
  game.resume();
  game.update(0.02);
  assert.equal(game.run.enemies.filter(e => e.type === 'boss').length, 1);
});
test('same-frame player and boss defeat prioritizes victory; settlement is idempotent', () => {
  const { game, data } = runtime();
  game.run.time = 300;
  game.update(0.01);
  game.resume();
  const boss = game.run.enemies[0];
  game.run.player.x = boss.x;
  game.run.player.z = boss.z + 1;
  game.run.player.hp = 0;
  boss.hp = 1;
  game.run.skills.foam = 5;
  game.run.cooldowns.foam = 0;
  game.update(0.01);
  assert.equal(game.run.result, 'win');
  const first = JSON.parse(data.get(STORAGE_KEYS.profile));
  game.persist();
  game.persist();
  assert.deepEqual(JSON.parse(data.get(STORAGE_KEYS.profile)), first);
  assert.equal(first.wins, 1);
  assert.equal(first.materials, 15);
});
test('paused frames and lifecycle events do not advance battle or damage', () => {
  const { game, host } = runtime();
  host.dispatch('blur');
  const before = JSON.stringify(game.run);
  game.frame(33);
  game.frame(66);
  game.update(1);
  assert.equal(game.mode, 'paused');
  assert.equal(JSON.stringify(game.run), before);
});
test('windup warning reconstructs from restored state and clears on restart', () => {
  const { game } = runtime();
  game.run.time = 300;
  game.update(0.01);
  const boss = game.run.enemies[0];
  boss.windup = 0.8;
  boss.direction = { x: 2, z: 2 };
  game.persist();
  game.begin(true);
  const restored = game.run.enemies[0];
  game.world.render(game.run);
  const warning = game.world.entityMeshes.get(restored).userData.warning;
  assert.equal(warning.visible, true);
  game.begin(false);
  assert.equal(warning.parent, null);
});
test('upgrade selection cannot be bypassed with resume and survives reload', () => {
  const { game } = runtime();
  game.run.pending = 2;
  game.showUpgrade();
  const offered = game.run.offered.map(c => c.id);
  game.resume();
  assert.equal(game.mode, 'upgrade');
  game.begin(true);
  assert.deepEqual(game.run.offered.map(c => c.id), offered);
  game.selectUpgrade(game.run.offered[0]);
  assert.equal(game.mode, 'upgrade');
  assert.equal(game.run.pending, 1);
});
test('pointer and keyboard directions normalize, and blur clears held input', () => {
  const { game, host } = runtime();
  host.dispatch('keydown', { key: 'w' });
  host.dispatch('keydown', { key: 'd' });
  const axis = game.input.getDirection();
  assert.ok(Math.abs(Math.hypot(axis.x, axis.z) - 1) < 1e-10);
  host.dispatch('blur');
  assert.equal(game.input.getDirection().moving, false);
});
test('joystick filters tiny touch drift and reaches full travel at its edge', () => {
  const { game } = runtime();
  game.input.element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 128, height: 128 });
  game.input.handlePointer({ clientX: 66, clientY: 64 });
  assert.equal(game.input.getDirection().moving, false);
  game.input.handlePointer({ clientX: 164, clientY: 64 });
  assert.deepEqual(game.input.getDirection(), { x: 1, z: 0, moving: true });
  assert.equal(game.hud.stick.value.x, 32);
  assert.equal(game.hud.stick.value.z, 0);
  game.dispose();
});
test('completed run is settled after interrupted profile write without duplicate rewards', () => {
  const { game, data, storage } = runtime();
  game.run.result = 'win';
  game.run.materials = 15;
  data.set(STORAGE_KEYS.run, JSON.stringify(game.run));
  const messages = [];
  const store = new SaveStore(storage, message => messages.push(message));
  assert.equal(store.persist(store.savedRun), true);
  assert.equal(store.persist(store.savedRun), true);
  assert.equal(store.profile.materials, 15);
  assert.equal(store.profile.wins, 1);
  assert.deepEqual(messages, []);
});
test('failed save is reported, preserves live state, and can retry', () => {
  const messages = [];
  const storage = { getItem: () => null, setItem() { throw new Error('test quota'); } };
  const store = new SaveStore(storage, (message, retry) => messages.push({ message, retry }));
  const { game } = runtime();
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal(store.persist(game.run), false);
  } finally { console.error = originalError; }
  assert.equal(store.error, true);
  assert.equal(messages.at(-1).retry, true);
  assert.equal(validateSave(game.run), true);
  storage.setItem = () => {};
  assert.equal(store.persist(game.run), true);
  assert.equal(store.error, false);
});
test('upgrade pool exposes the fixed skill and five unlocked selected families', () => {
  const { game } = runtime();
  assert.deepEqual(legalChoices(game.run).filter(c => c.type === 'skill').map(c => c.id).sort(), ['caramel', 'cocoa', 'espresso', 'foam', 'ice', 'matcha']);
});
test('dispose removes input and lifecycle handlers for hot reload', () => {
  const { game, host } = runtime();
  game.dispose();
  host.dispatch('keydown', { key: 'w' });
  host.dispatch('blur');
  assert.equal(game.input.getDirection().moving, false);
  assert.equal(game.mode, 'playing');
});

test('homepage controls preview locked skins, equip unlocked skins and persist valid candidates', async () => {
  const { game, doc } = runtime();
  game.menu();
  await nextTick();
  const get = id => doc.getElementById(id);
  const find = (kind, id) => get('panel').querySelector(`[data-${kind}="${id}"]`);
  const classicKey = game.world.hero.userData.sheet.key;
  const navigate = async view => {
    find('nav', view).click();
    await nextTick();
  };
  assert.equal(get('panel').querySelectorAll('[data-store]').length, 3);
  find('store', 'rain').click();
  await nextTick();
  assert.equal(game.screens.state.value.selection.mapId, 'rain');
  await navigate('collection');
  assert.equal(get('panel').querySelectorAll('[data-skin]').length, 4);
  find('skin', 'midnight').click();
  await nextTick();
  assert.equal(game.world.skinId, 'midnight');
  assert.ok(game.world.hero.userData.sheet.key.startsWith('hero:xiaoman:'));
  assert.notEqual(game.world.hero.userData.sheet.key, classicKey);
  assert.equal(game.store.profile.loadout.skinId, 'classic');
  assert.equal(get('equip-skin').disabled, true);
  game.store.profile.skinFragments.midnight = FRAGMENTS.skinRequired;
  game.store.profile.skillFragments.storm = FRAGMENTS.skillRequired;
  game.screens.menu({ ...game.store.profile.loadout, mapId: 'rain' }, 'midnight', 'collection');
  await nextTick();
  get('equip-skin').click();
  await nextTick();
  await navigate('lobby');
  await navigate('research');
  let input = find('skill', 'ice');
  input.checked = false; input.dispatchEvent(new Event('change', { bubbles: true }));
  await nextTick();
  assert.ok(get('panel').innerHTML.includes('4/5'));
  input = find('skill', 'storm');
  input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true }));
  await nextTick();
  get('save-loadout').click();
  await nextTick();
  assert.equal(game.store.profile.loadout.skinId, 'midnight');
  assert.equal(game.store.profile.loadout.skillPool.includes('storm'), true);
  await navigate('lobby');
  get('start').click();
  await nextTick();
  get('confirm-new').click();
  await nextTick();
  assert.equal(game.run.mapId, 'rain');
  assert.equal(game.run.skinId, 'midnight');
  assert.deepEqual(game.run.skills, { foam: 1 });
  assert.equal(game.run.skillPool.includes('ice'), false);
});
test('Xiaolong can be selected, saved and used in a new run', async () => {
  const { game, doc } = runtime();
  game.menu();
  await nextTick();
  doc.getElementById('panel').querySelector('[data-nav="collection"]').click();
  await nextTick();
  doc.getElementById('panel').querySelector('[data-character="xiaolong"]').click();
  await nextTick();
  assert.equal(game.screens.state.value.selection.characterId, 'xiaolong');
  assert.equal(game.world.hero.name, 'xiaolong');
  doc.getElementById('save-loadout').click();
  await nextTick();
  assert.equal(game.store.profile.loadout.characterId, 'xiaolong');
  game.begin();
  assert.equal(game.run.characterId, 'xiaolong');
  assert.equal(game.world.hero.name, 'xiaolong');
  game.dispose();
});
test('Vue lobby navigates maps and records, filters partners and changes settings', async () => {
  const { game, doc } = runtime();
  game.menu();
  await nextTick();
  const panel = () => doc.getElementById('panel');
  const navigate = async view => {
    panel().querySelector(`[data-nav="${view}"]`).click();
    await nextTick();
  };
  await navigate('stores');
  assert.equal(panel().querySelector('h2').textContent, '门店地图');
  panel().querySelector('[data-store="garden"]').click();
  await nextTick();
  await navigate('lobby');
  await navigate('collection');
  assert.equal(game.screens.state.value.selection.mapId, 'garden');
  const search = panel().querySelector('input[type="search"]');
  search.value = '雨夜';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  assert.equal(panel().querySelectorAll('[data-skin]').length, 1);
  assert.equal(panel().querySelector('[data-skin]').dataset.skin, 'midnight');
  panel().querySelector('.collection-tabs button:nth-child(2)').click();
  await nextTick();
  assert.equal(panel().querySelectorAll('[data-skin]').length, 0);
  assert.ok(panel().textContent.includes('没有找到这件围裙'));
  search.value = '';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  assert.equal(panel().querySelectorAll('[data-skin]').length, 1);
  await navigate('lobby');
  await navigate('records');
  assert.equal(panel().querySelector('h2').textContent, '冒险记录');
  assert.ok(panel().textContent.includes('第一杯灵感'));
  await navigate('lobby');
  panel().querySelector('[aria-expanded]').click();
  await nextTick();
  doc.getElementById('menu-sound').click();
  assert.equal(game.store.settings.sound, true);
  panel().querySelector('.menu-settings button').click();
  await nextTick();
  assert.equal(panel().querySelector('.menu-settings'), null);
  game.dispose();
});
test('Vue panels handle pause, settings, upgrades, settlement and unmounting', async () => {
  const { game, doc } = runtime();
  const get = id => doc.getElementById(id);
  game.pause('<暂停>');
  await nextTick();
  assert.equal(get('panel').querySelector('h2').textContent, '<暂停>');
  get('sound').click();
  assert.equal(game.store.settings.sound, true);
  get('quit').click();
  await nextTick();
  get('cancel').click();
  await nextTick();
  get('resume').click();
  await nextTick();
  assert.equal(game.mode, 'playing');
  assert.equal(get('overlay').hidden, true);
  game.run.pending = 2;
  game.showUpgrade();
  await nextTick();
  get('panel').querySelector('[data-choice="0"]').click();
  await nextTick();
  assert.equal(game.run.pending, 1);
  assert.equal(game.mode, 'upgrade');
  get('panel').querySelector('[data-choice="0"]').click();
  await nextTick();
  assert.equal(game.mode, 'playing');
  game.pause();
  await nextTick();
  get('quit').click();
  await nextTick();
  get('confirm-quit').click();
  await nextTick();
  assert.equal(game.mode, 'ended');
  assert.ok(get('panel').textContent.includes('奖励已入账'));
  get('home').click();
  await nextTick();
  assert.equal(game.mode, 'menu');
  get('start').click();
  await nextTick();
  assert.equal(game.mode, 'playing');
  game.finish('win');
  await nextTick();
  assert.ok(get('panel').textContent.includes('碎片 +3'));
  assert.ok(get('panel').textContent.includes('碎片 +2'));
  get('again').click();
  await nextTick();
  assert.equal(game.mode, 'playing');
  game.pause();
  await nextTick();
  game.dispose();
  assert.equal(get('screens-root').textContent, '');
  assert.equal(get('hud-root').textContent, '');
});
test('all three stores load distinct boss meshes, matching warning shapes and restored skins', () => {
  const { game } = runtime();
  for (const map of Object.values(MAPS)) {
    game.store.profile.loadout.mapId = map.id;
    game.begin();
    assert.equal(game.world.map.id, map.id);
    assert.equal(game.world.effects.map.id, map.id);
    game.run.time = 300;
    game.update(0.01);
    const boss = game.run.enemies[0];
    assert.equal(boss.hp, map.boss.hp);
    assert.equal(game.mode, 'paused');
    boss.windup = 0.8;
    boss.direction = { x: 0, z: 3 };
    game.persist();
    game.store.profile.loadout.mapId = 'morning';
    game.begin(true);
    assert.equal(game.world.map.id, map.id);
    const restored = game.run.enemies[0];
    game.world.render(game.run);
    const warning = game.world.entityMeshes.get(restored).userData.warning;
    const footprints = bossFootprints(game.run, restored);
    assert.equal(warning.children.length, footprints.length);
    warning.children.forEach((part, i) => {
      assert.equal(part.position.x, footprints[i].x);
      assert.equal(part.position.z, footprints[i].z);
      assert.equal(part.scale.x, footprints[i].radius ?? footprints[i].width);
    });
  }
});
test('each boss hits only its telegraphed footprints and freezes while game is paused', () => {
  const { game } = runtime();
  for (const map of Object.values(MAPS)) {
    game.store.profile.loadout.mapId = map.id;
    game.begin();
    const boss = createEnemyState('boss', 0, -3, map.boss.hp);
    boss.windup = 0.01; boss.direction = { ...game.run.player };
    game.run.enemies = [boss];
    game.pause();
    game.update(0.02);
    assert.equal(boss.windup, 0.01);
    game.resume();
    updateEnemies(game, 0.02);
    assert.equal(game.run.player.hp, 100 - map.boss.damage);
    game.run.player.hp = 100; game.run.player.invulnerable = 0;
    game.run.player.x = 7; game.run.player.z = 8;
    boss.windup = 0.01;
    updateEnemies(game, 0.02);
    assert.equal(game.run.player.hp, 100);
  }
});
test('new skill families damage enemies, enforce cooldowns and preserve save validity', () => {
  const { game } = runtime();
  for (const id of ['matcha', 'cocoa', 'storm', 'blossom', 'roast']) {
    game.run = newRun({ ...game.store.profile.loadout, skillPool: [id, ...DEFAULT_POOL.filter(skill => skill !== id).slice(0, 4)] });
    game.run.skills[id] = 2;
    game.run.cooldowns.foam = 100;
    game.run.player.hp = 90;
    const target = createEnemyState('cream', 0, game.run.player.z - 1.5, 500);
    game.run.enemies = [target];
    updateSkills(game, 0.01, false);
    assert.ok(target.hp < 500, id);
    const health = target.hp;
    assert.ok(game.run.cooldowns[id] > 0);
    updateSkills(game, 0.01, false);
    assert.equal(target.hp, health);
    if (id === 'blossom') assert.equal(game.run.player.hp, 93);
    if (id === 'roast') assert.ok(target.slow > 0);
    assert.equal(validateSave(game.run), true);
  }
});
test('arena switches release scene-owned textures and warnings without accumulating entities', async () => {
  const { game, doc } = runtime();
  game.screens.menu(game.store.profile.loadout, 'classic', 'collection');
  await nextTick();
  const initialChildren = game.world.scene.children.length;
  // 新场景同时持有地形底图与招牌贴图，按实际资源数量统计释放。
  const initialTextures = new Set();
  game.world.arena.traverse(object => { if (object.material?.map) initialTextures.add(object.material.map); });
  let disposed = 0;
  for (const texture of initialTextures) texture.addEventListener('dispose', () => disposed++);
  for (let i = 0; i < 6; i++) {
    const map = Object.values(MAPS)[i % 3];
    game.world.configure(map.id, 'classic');
    game.world.preview(doc.getElementById('skin-preview'), map.id, 'classic');
  }
  assert.ok(initialTextures.size >= 2);
  assert.equal(disposed, initialTextures.size);
  assert.equal(game.world.scene.children.length, initialChildren);
  assert.equal(game.world.entityMeshes.size, 0);
});
test('billboard sprites face the camera and map switches replace the voxel terrain', () => {
  const { game } = runtime();
  const world = game.world;
  world.render(game.run);
  const hero = world.hero;
  const unit = hero.userData.billboard;
  hero.updateMatrixWorld(true);
  const normal = new THREE.Vector3(0, 0, 1)
    .applyQuaternion(unit.plane.getWorldQuaternion(new THREE.Quaternion()));
  const yaw = world.cameraYaw(hero.position.x, hero.position.z);
  const toCamera = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  assert.ok(normal.dot(toCamera) > 0.999);

  const oldArena = world.arena;
  const oldTerrain = oldArena.children.find(child => child.isMesh && child.geometry.getAttribute('color'));
  assert.ok(oldTerrain);
  world.configure('rain', 'classic');
  assert.notEqual(world.arena, oldArena);
  assert.equal(oldArena.parent, null);
  assert.equal(world.arena.parent, world.scene);
  assert.equal(world.map.id, 'rain');
});

test('rain store furniture blocks movement and attacks using the selected map rather than default map', () => {
  const { game } = runtime();
  for (const mapId of ['morning', 'rain']) {
    game.run = newRun({ ...game.store.profile.loadout, mapId });
    game.run.player.x = -6;
    game.run.player.z = -4.9;
    updatePlayer(game.run, { x: 0, z: -1 }, 0.1);
    assert.equal(game.run.player.z < -4.9, mapId === 'morning');
    game.run.player.z = -4.5;
    const target = createEnemyState('cream', -6, -8.5, 100);
    game.run.enemies = [target];
    updateSkills(game, 0.01, false);
    assert.equal(target.hp < 100, mapId === 'morning');
  }
});
test('blossom healing never revives a defeated player or exceeds maximum health', () => {
  const { game } = runtime();
  for (const hp of [0, 99]) {
    game.run = newRun({ ...game.store.profile.loadout, skillPool: ['blossom', ...DEFAULT_POOL.slice(1)] });
    game.run.skills.blossom = 5;
    game.run.cooldowns.foam = 100;
    game.run.player.hp = hp;
    game.run.enemies = [createEnemyState('cream', 0, 1, 500)];
    updateSkills(game, 0.01, false);
    assert.equal(game.run.player.hp, hp === 0 ? 0 : 100);
  }
});
