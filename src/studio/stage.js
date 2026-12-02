import * as THREE from 'three';
import { MAPS } from '../data/maps.js';
import { createArena } from '../world/arena.js';
import { createHero } from '../world/hero.js';
import { PixelLibrary } from '../world/pixel/library.js';
import { HeroAnimator } from '../world/animation.js';

const MODES = {
  idle: { move: false, cast: false, spin: false },
  walk: { move: true, cast: false, spin: false },
  attack: { move: false, cast: true, spin: false },
  turn: { move: false, cast: false, spin: true },
  demo: { move: true, cast: true, spin: true },
};

/**
 * 工坊预览舞台：复用游戏里的体素场景与 Billboard 像素角色，
 * 但不接玩法系统，相机改成可拖轨环绕，方便从四个方向核对纸片帧。
 */
export class StudioStage {
  constructor(canvas, { doc = document } = {}) {
    this.canvas = canvas;
    this.doc = doc;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#efe7d8');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene.add(new THREE.HemisphereLight('#fff1d3', '#6c8b73', 2.2));
    const key = new THREE.DirectionalLight('#fff1c8', 3.1);
    key.position.set(-6, 15, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, far: 40 });
    key.shadow.bias = -0.0008;
    this.scene.add(key);
    this.scene.add(new THREE.DirectionalLight('#c7e9dc', 1.1).translateX(6));
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 70);
    this.orbit = { yaw: 0.42, pitch: 0.3, distance: 6.4, target: new THREE.Vector3(0, 1.15, 0) };
    this.pixel = new PixelLibrary(doc);
    this.mapId = 'morning';
    this.arena = null;
    this.hero = null;
    this.animator = null;
    this.spec = null;
    this.mode = 'turn';
    this.time = 0;
    this.showArena = true;
    this.run = { player: { invulnerable: 0 }, time: 0, speedBuff: 0 };
    this.setMap(this.mapId);
    // 尺寸变化即时生效，否则首帧会停在默认缓冲尺寸、aspect 算错。
    this.observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.resize()) : null;
    this.observer?.observe(canvas);
    this.resize();
  }

  setMap(mapId) {
    const map = MAPS[mapId] ?? MAPS.morning;
    if (this.arena) {
      this.scene.remove(this.arena);
      this.arena.userData.dispose?.();
    }
    this.mapId = map.id;
    this.arena = createArena(map, this.doc);
    this.arena.visible = this.showArena;
    this.scene.add(this.arena);
    this.scene.background.set(map.colors.background);
  }

  setShowArena(visible) {
    this.showArena = Boolean(visible);
    if (this.arena) this.arena.visible = this.showArena;
  }

  /** spec 变化就重建图集：换色与换造型走同一条缓存路径。 */
  setSpec(spec) {
    if (!spec) return;
    this.spec = spec;
    if (this.hero) {
      this.scene.remove(this.hero);
      this.hero.userData.dispose?.();
    }
    const character = { id: spec.id, name: spec.name, colors: spec.colors, spec };
    this.hero = createHero(character, spec.colors, { doc: this.doc, library: this.pixel, art: false });
    this.hero.position.set(0, 0.03, 0);
    this.scene.add(this.hero);
    this.animator = new HeroAnimator(this.hero);
    this.sheet = this.hero.userData.sheet;
    this.time = 0;
  }

  setMode(mode) {
    if (MODES[mode]) this.mode = mode;
  }

  orbitBy(dx, dy) {
    this.orbit.yaw -= dx * 0.008;
    this.orbit.pitch = Math.min(1.25, Math.max(0.04, this.orbit.pitch + dy * 0.006));
  }

  zoom(delta) {
    this.orbit.distance = Math.min(14, Math.max(2.6, this.orbit.distance * (1 + delta * 0.0016)));
  }

  resize() {
    const width = this.canvas.clientWidth || 640;
    const height = this.canvas.clientHeight || 480;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  update(dt) {
    if (!this.hero || !this.animator) return;
    const mode = MODES[this.mode] ?? MODES.idle;
    this.time += dt;
    this.run.time = this.time;
    const heading = this.time * 0.9;
    const direction = {
      x: mode.move ? Math.sin(heading) : 0,
      z: mode.move ? Math.cos(heading) : 0,
      moving: Boolean(mode.move),
    };
    if (mode.spin) this.hero.rotation.y = heading;
    if (mode.cast && this.time % 1.6 < dt) this.animator.attack('foam', { x: 0, z: 0 }, { x: Math.sin(heading), z: Math.cos(heading) });
    this.animator.update(this.run, direction, dt);
    const { yaw, pitch, distance, target } = this.orbit;
    this.camera.position.set(
      target.x + Math.sin(yaw) * Math.cos(pitch) * distance,
      target.y + Math.sin(pitch) * distance,
      target.z + Math.cos(yaw) * Math.cos(pitch) * distance,
    );
    this.camera.lookAt(target);
    this.hero.userData.billboard?.faceCamera(Math.atan2(this.camera.position.x, this.camera.position.z));
    this.renderer.render(this.scene, this.camera);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.resize();
    let last = performance.now();
    const step = now => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.resize();
      this.update(dt);
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  stop() {
    this.running = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  /** 把当前图集按帧网格画到 2D 画布，用于逐帧检查。 */
  paintSheet(canvas, { scale = 3 } = {}) {
    const sheet = this.sheet;
    const context = canvas.getContext('2d');
    if (!sheet || !context) return false;
    canvas.width = sheet.atlasW * scale;
    canvas.height = sheet.atlasH * scale;
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(sheet.texture.image, 0, 0, sheet.atlasW, sheet.atlasH, 0, 0, canvas.width, canvas.height);
    return true;
  }

  dispose() {
    this.stop();
    this.observer?.disconnect();
    this.hero?.userData.dispose?.();
    this.arena?.userData.dispose?.();
    this.pixel.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

export const STUDIO_MODES = Object.keys(MODES);
