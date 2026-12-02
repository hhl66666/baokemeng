import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CHARACTERS } from '../src/data/characters.js';
import { SKINS } from '../src/data/progression.js';
import { MAPS } from '../src/data/maps.js';
import { createHero } from '../src/world/hero.js';
import { HeroAnimator } from '../src/world/animation.js';
import { directionFor } from '../src/world/billboard.js';
import { PixelLibrary } from '../src/world/pixel/library.js';
import { HERO_CELL } from '../src/world/pixel/heroFrames.js';
import { HERO_SPRITE_CELL, HERO_SPRITE_COUNTS } from '../src/world/pixel/heroSprite.js';
import { ENEMY_CELLS } from '../src/world/pixel/enemyFrames.js';
import { buildTerrainTexture } from '../src/world/pixel/sheet.js';
import { buildHeightmap, buildTerrain, greedyMesh } from '../src/world/terrain.js';
import { BlockBatch } from '../src/world/blocks.js';
import { createArena } from '../src/world/arena.js';
import { WorldView } from '../src/world/view.js';
import { Effects } from '../src/systems/effects.js';
import { VISUALS } from '../src/config.js';

const idle = { x: 0, z: 0, moving: false };
const running = { x: 1, z: 0, moving: true };
const run = { player: { invulnerable: 0 } };
// Effects 只需要文字绘制；像素管线与场景都使用 dom-setup 提供的全局 document。
const effectDoc = {
  createElement() {
    return { getContext: () => ({ fillText() {}, strokeText() {} }) };
  },
};

function overlay(a, b) {
  return a.u1 > b.u0 && b.u1 > a.u0 && a.v1 > b.v0 && b.v1 > a.v0;
}

test('hero sprite atlases pack multi-frame pixel actions with nearest sampling', () => {
  const library = new PixelLibrary(document);
  const sheet = library.hero(CHARACTERS.xiaoman);
  assert.equal(sheet.sprite, true);
  assert.equal(sheet.art, undefined);
  assert.equal(sheet.cellW, HERO_SPRITE_CELL.width);
  assert.equal(sheet.cellH, HERO_SPRITE_CELL.height);
  assert.deepEqual(sheet.counts, HERO_SPRITE_COUNTS);
  assert.equal(sheet.frames.size, 54);
  assert.equal(sheet.material.alphaTest, 0.5);
  assert.equal(sheet.material.transparent, false);
  assert.equal(sheet.material.side, THREE.DoubleSide);
  assert.equal(sheet.texture.magFilter, THREE.NearestFilter);
  assert.equal(sheet.texture.minFilter, THREE.NearestFilter);
  assert.equal(sheet.texture.generateMipmaps, false);
  const idle = sheet.frames.get('down:idle:0');
  const walk = sheet.frames.get('down:walk:0');
  assert.notDeepEqual(walk, idle);
  // 正向下肢动作只有 4 帧，第 5、6 格留空；侧/背向为 6 帧。
  assert.equal(sheet.frames.has('down:walk:4'), false);
  assert.equal(sheet.frames.has('right:walk:5'), true);
  assert.ok(Math.abs((walk.u1 - walk.u0) - (HERO_SPRITE_CELL.width - 1) / sheet.atlasW) < 1e-12);
  const right = sheet.frames.get('right:walk:2');
  const left = sheet.frames.get('left:walk:2');
  assert.equal(left.u0, right.u1);
  assert.equal(left.u1, right.u0);
  assert.equal(left.v0, right.v0);
  assert.equal(left.v1, right.v1);
  const shuang = library.hero(CHARACTERS.xiaoshuang);
  assert.equal(shuang.sprite, true);
  assert.deepEqual(shuang.counts, HERO_SPRITE_COUNTS);
  assert.equal(shuang.frames.size, 54);
  const bei = library.hero(CHARACTERS.xiaobei);
  assert.equal(bei.sprite, true);
  assert.deepEqual(bei.counts, HERO_SPRITE_COUNTS);
  assert.equal(bei.frames.size, 54);
  library.dispose();
});

test('procedural fallback atlas keeps frames inside the sheet with one-pixel gutters', () => {
  const library = new PixelLibrary(document);
  const sheet = library.hero(CHARACTERS.xiaoman, SKINS.sunrise.colors);
  assert.equal(sheet.art, undefined);
  assert.equal(sheet.cellW, HERO_CELL.width);
  assert.equal(sheet.cellH, HERO_CELL.height);
  assert.equal(sheet.frames.size, 40);
  assert.equal(sheet.material.alphaTest, 0.5);
  assert.equal(sheet.material.transparent, false);
  assert.equal(sheet.material.side, THREE.DoubleSide);
  assert.equal(sheet.texture.magFilter, THREE.NearestFilter);
  assert.equal(sheet.texture.minFilter, THREE.NearestFilter);
  assert.equal(sheet.texture.generateMipmaps, false);
  const frames = [...sheet.frames.values()];
  for (const frame of frames) {
    for (const value of [frame.u0, frame.u1, frame.v0, frame.v1]) {
      assert.ok(Number.isFinite(value));
      assert.ok(value >= 0 && value <= 1);
    }
    assert.ok(frame.u1 > frame.u0 && frame.v1 > frame.v0);
  }
  for (let i = 0; i < frames.length; i++) {
    for (let j = i + 1; j < frames.length; j++) {
      assert.equal(overlay(frames[i], frames[j]), false);
    }
  }
  const widths = new Set(frames.map(frame => Math.round((frame.u1 - frame.u0) * sheet.atlasW)));
  assert.deepEqual([...widths], [HERO_CELL.width - 1]);
  library.dispose();
});

test('enemy atlases use type-sized cells and cache a single sheet per elite variant', () => {
  const library = new PixelLibrary(document);
  const bean = library.enemy('bean');
  const boss = library.enemy('boss', true, 'vine');
  assert.equal(bean.cellW, ENEMY_CELLS.bean.width);
  assert.equal(bean.frames.size, 36);
  assert.equal(boss.cellW, ENEMY_CELLS.boss.width);
  assert.equal(boss.frames.size, 36);
  assert.notEqual(bean.key, boss.key);
  assert.equal(library.enemy('boss', true, 'vine'), boss);
  assert.equal(library.enemy('boss', false, 'vine').key === boss.key, false);
  const widths = new Set([...boss.frames.values()].map(frame => Math.round((frame.u1 - frame.u0) * boss.atlasW)));
  assert.deepEqual([...widths], [ENEMY_CELLS.boss.width - 1]);
  library.dispose();
});

test('skin palettes create distinct atlas keys without duplicating equal ones', () => {
  const library = new PixelLibrary(document);
  const classic = library.hero(CHARACTERS.xiaoman, SKINS.classic.colors);
  const sunrise = library.hero(CHARACTERS.xiaoman, SKINS.sunrise.colors);
  const midnight = library.hero(CHARACTERS.xiaoman, SKINS.midnight.colors);
  assert.equal(classic.sprite, true);
  assert.equal(sunrise.sprite, undefined);
  assert.equal(sunrise.art, undefined);
  assert.notEqual(classic.key, sunrise.key);
  assert.notEqual(sunrise.key, midnight.key);
  assert.equal(library.hero(CHARACTERS.xiaoman, { ...SKINS.classic.colors }), classic);
  assert.equal(library.sheets.size, 3);
  library.dispose();
});

test('billboard turns its plane toward the camera and picks direction buckets', () => {
  assert.equal(directionFor(0, 0), 'down');
  assert.equal(directionFor(Math.PI / 2, 0), 'right');
  assert.equal(directionFor(-Math.PI / 2, 0), 'left');
  assert.equal(directionFor(Math.PI, 0), 'up');
  assert.equal(directionFor(0.2 + Math.PI, 0.2), 'up');

  const hero = createHero();
  const unit = hero.userData.billboard;
  hero.rotation.y = 0.4;
  unit.faceCamera(1.1);
  hero.updateMatrixWorld(true);
  const normal = new THREE.Vector3(0, 0, 1)
    .applyQuaternion(unit.plane.getWorldQuaternion(new THREE.Quaternion()));
  const toCamera = new THREE.Vector3(Math.sin(1.1), 0, Math.cos(1.1));
  assert.ok(normal.dot(toCamera) > 0.999);
  assert.equal(unit.direction, 'down');

  const before = [...unit.plane.geometry.getAttribute('uv').array];
  unit.setPose('walk', 2);
  unit.faceCamera(1.1);
  const after = [...unit.plane.geometry.getAttribute('uv').array];
  // 多帧图集切换动作对应不同格子；同方向内改帧也会换 UV。
  assert.notDeepEqual(after, before);
  assert.equal(unit.action, 'walk');
  assert.equal(unit.frameIndex, 2);

  unit.setPose('idle', 0);
  unit.faceCamera(hero.rotation.y - Math.PI / 2);
  assert.equal(unit.direction, 'right');
  assert.notDeepEqual([...unit.plane.geometry.getAttribute('uv').array], before);
  assert.notDeepEqual([...unit.plane.geometry.getAttribute('uv').array], after);
  hero.userData.dispose();
});

test('hero uses the requested character name and a shared sprite material', () => {
  const library = new PixelLibrary(document);
  const hero = createHero(CHARACTERS.xiaolong, CHARACTERS.xiaolong.colors, { library });
  assert.equal(hero.name, 'xiaolong');
  assert.equal(hero.userData.sheet.sprite, true);
  assert.equal(hero.userData.sheet.cellW, HERO_SPRITE_CELL.width);
  assert.deepEqual(hero.userData.sheet.counts, HERO_SPRITE_COUNTS);
  assert.equal(hero.userData.billboard.plane.material, hero.userData.sheet.material);
  assert.equal(hero.userData.shadow.material.transparent, true);
  assert.equal(hero.userData.shadow.material.depthWrite, false);
  library.dispose();
});

test('animator walks, idles and keeps the root anchored', () => {
  const hero = createHero();
  const animator = new HeroAnimator(hero);
  hero.position.set(3, 0, 4);
  for (let i = 0; i < 12; i++) animator.update(run, running, 1 / 60);
  assert.equal(animator.action, 'walk');
  assert.ok(animator.frame >= 0 && animator.frame < 4);
  for (let i = 0; i < 120; i++) animator.update(run, idle, 1 / 60);
  assert.equal(animator.action, 'idle');
  assert.ok(animator.frame === 0 || animator.frame === 1);
  assert.deepEqual(hero.position.toArray(), [3, 0, 4]);
});

test('gait and turning are independent of frame rate', () => {
  const a = new HeroAnimator(createHero());
  const b = new HeroAnimator(createHero());
  for (let i = 0; i < 30; i++) a.update(run, running, 1 / 30);
  for (let i = 0; i < 60; i++) b.update(run, running, 1 / 60);
  assert.ok(Math.abs(a.hero.rotation.y - b.hero.rotation.y) < 1e-8);
  assert.ok(Math.abs(a.gait - b.gait) < 1e-9);
  assert.equal(a.action, b.action);
  assert.equal(a.frame, b.frame);
});

test('turn across angle boundary uses the shortest path', () => {
  const animator = new HeroAnimator(createHero());
  animator.hero.rotation.y = Math.PI - 0.02;
  animator.update(run, { x: -0.02, z: -1, moving: true }, 1 / 60);
  assert.ok(Math.abs(animator.hero.rotation.y - (Math.PI - 0.02)) < 0.02);
});

test('simultaneous casts do not restart windup and attacks recover in place', () => {
  const hero = createHero();
  const animator = new HeroAnimator(hero);
  hero.position.set(3, 0, 4);
  animator.attack('foam', { x: 3, z: 4 }, { x: 3, z: 6 });
  animator.update(run, running, 0.1);
  assert.equal(animator.action, 'attack');
  animator.attack('espresso', { x: 3, z: 4 }, { x: 2, z: 4 });
  assert.equal(animator.cast.skill, 'foam');
  assert.equal(animator.cast.elapsed, 0.1);
  animator.update(run, idle, 0.5);
  assert.equal(animator.cast, null);
  assert.equal(animator.action, 'idle');
  assert.deepEqual(hero.position.toArray(), [3, 0, 4]);
});

test('flat voxel groups merge into a single top quad with finite attributes', () => {
  const cells = new Map();
  for (let x = -1; x <= 1; x++) {
    for (let z = -1; z <= 1; z++) cells.set(`${x},${z}`, { x, z, h: 0, color: '#808080' });
  }
  const geometry = greedyMesh(cells);
  assert.equal(geometry.isBufferGeometry, true);
  assert.equal(geometry.getAttribute('position').count, 4);
  assert.equal(geometry.index.count, 6);
  for (const name of ['position', 'normal', 'uv', 'color']) {
    const attribute = geometry.getAttribute(name);
    assert.ok(attribute, name);
    assert.ok(attribute.array.every(Number.isFinite), name);
  }
  geometry.dispose();
});

test('heightmap keeps the play field flat and raises the outer terraces', () => {
  const cells = buildHeightmap(MAPS.morning);
  assert.equal(cells.get('0,0').h, 0);
  assert.equal(cells.get('9,0').h, 0);
  assert.equal(cells.get('0,-10').h, 0);
  assert.equal(cells.get('10,0').h, 0.35);
  assert.equal(cells.get('11,0').h, 0.7);
  assert.ok(cells.get('12,0').h > 0);
});

test('terrain builds one merged mesh and releases its texture with the arena resource', () => {
  const texture = buildTerrainTexture(document, MAPS.rain);
  const terrain = buildTerrain(MAPS.rain, texture);
  assert.equal(terrain.isMesh, true);
  assert.equal(terrain.geometry.isBufferGeometry, true);
  assert.ok(terrain.geometry.getAttribute('position').count > 100);
  for (const name of ['position', 'normal', 'uv', 'color']) {
    assert.ok(terrain.geometry.getAttribute(name).array.every(Number.isFinite), name);
  }
  let textureFreed = false;
  texture.texture.addEventListener('dispose', () => { textureFreed = true; });
  terrain.userData.dispose();
  assert.equal(textureFreed, true);
});

test('block batch packs furniture and decor into one instanced mesh', () => {
  const batch = new BlockBatch();
  batch.add(0, 0.5, 0, 1, 1, 1, '#885533');
  batch.add(2, 1, 0, 1, 2, 1, '#336655', Math.PI / 4);
  const mesh = batch.finalize();
  assert.equal(mesh.isInstancedMesh, true);
  assert.equal(mesh.count, 2);
  assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
  assert.ok(mesh.instanceColor.array.every(Number.isFinite));
  mesh.geometry.dispose();
  mesh.material.dispose();
  mesh.dispose();
});

test('arena combines merged terrain, one block instance mesh and a sign', () => {
  const arena = createArena(MAPS.garden, document);
  const instanced = arena.children.filter(child => child.isInstancedMesh);
  assert.equal(instanced.length, 1);
  assert.ok(instanced[0].count > 20);
  const textures = new Set();
  arena.traverse(object => { if (object.material?.map) textures.add(object.material.map); });
  assert.ok(textures.size >= 2);
  let disposed = 0;
  for (const texture of textures) texture.addEventListener('dispose', () => { disposed++; });
  arena.userData.dispose();
  assert.equal(disposed, textures.size);
});

test('world disposal frees hero atlas and every arena texture', () => {
  class Renderer {
    constructor() { this.shadowMap = {}; }
    setPixelRatio() {} setSize() {} render() {} dispose() {} forceContextLoss() {}
  }
  const host = { innerWidth: 1024, innerHeight: 768, devicePixelRatio: 1 };
  const world = new WorldView(document.createElement('canvas'), { host, doc: document, Renderer });
  let heroFreed = false;
  world.hero.userData.sheet.texture.addEventListener('dispose', () => { heroFreed = true; });
  const arenaTextures = new Set();
  world.arena.traverse(object => { if (object.material?.map) arenaTextures.add(object.material.map); });
  let arenaFreed = 0;
  for (const texture of arenaTextures) texture.addEventListener('dispose', () => { arenaFreed++; });
  world.dispose();
  assert.equal(heroFreed, true);
  assert.ok(arenaTextures.size >= 2);
  assert.equal(arenaFreed, arenaTextures.size);
});

test('all skill effect geometry and particle transforms remain finite', () => {
  const scene = new THREE.Scene();
  const fx = new Effects(scene, effectDoc);
  fx.foam({ x: 3, z: 4 }, { x: 4, z: 7 }, 5);
  fx.beam({ x: 3, z: 4 }, { x: 3, z: 4 }, '#dca459');
  fx.ice({ x: 3, z: 4 }, 3.2);
  fx.pulse(3, 4, 2);
  fx.damageLabel(3, 4, 128);
  for (let frame = 0; frame < 20; frame++) {
    fx.update(1 / 60);
    scene.traverse(object => {
      assert.ok(object.position.toArray().every(Number.isFinite));
      assert.ok(object.scale.toArray().every(Number.isFinite));
      const positions = object.geometry?.getAttribute('position');
      if (positions) assert.ok(positions.array.every(Number.isFinite));
      if (object.isInstancedMesh) assert.ok(object.instanceMatrix.array.every(Number.isFinite));
    });
  }
  fx.update(2);
  assert.equal(scene.children.length, 0);
});
test('effects initialize at the cast location even if the same frame pauses', () => {
  const scene = new THREE.Scene();
  const fx = new Effects(scene, effectDoc);
  fx.ring(3, 4, 2, '#fff0cc');
  fx.damageLabel(3, 4, 64);
  fx.burst(3, 4, '#ffd88d');
  assert.deepEqual(scene.children[0].position.toArray(), [3, 0.13, 4]);
  assert.equal(scene.children[1].position.x, 3);
  assert.equal(scene.children[1].position.z, 4);
  const matrix = new THREE.Matrix4();
  scene.children[2].getMatrixAt(0, matrix);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(matrix).length() > 3);
  fx.clear();
});
test('render budgets cap effects, labels and instanced particles', () => {
  const fx = new Effects(new THREE.Scene(), effectDoc);
  for (let i = 0; i < 60; i++) fx.damageLabel(0, 0, 10);
  assert.equal(fx.items.filter(item => item.label).length, VISUALS.maxDamageLabels);
  fx.burst(0, 0, '#ffdd88', 100);
  assert.equal(fx.items.at(-1).mesh.count, VISUALS.maxBurstParticles);
  for (let i = 0; i < 200; i++) fx.ring(0, 0, 1, '#ffdd88');
  assert.equal(fx.items.length, VISUALS.maxEffects);
  fx.clear();
});
test('temporary geometry, number textures and materials dispose on clear', () => {
  const fx = new Effects(new THREE.Scene(), effectDoc);
  fx.slash({ x: 0, z: 0 }, 0, 1.5);
  fx.damageLabel(0, 0, 45);
  let geometryFreed = false, textureFreed = false, materialFreed = false;
  fx.items[0].mesh.geometry.addEventListener('dispose', () => { geometryFreed = true; });
  fx.items[0].mesh.material.addEventListener('dispose', () => { materialFreed = true; });
  fx.items[1].mesh.material.map.addEventListener('dispose', () => { textureFreed = true; });
  fx.clear();
  assert.equal(geometryFreed && textureFreed && materialFreed, true);
  assert.equal(fx.items.length, 0);
});