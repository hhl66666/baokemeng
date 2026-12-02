import * as THREE from 'three';

/**
 * 多帧像素动作图集：三方向 × 待机/行走/攻击，每格 128×160。
 * 方向行序与 hero-pixel.mjs 一致；左向在运行时镜像右向 UV。
 */
export const HERO_SPRITE_CELL = { width: 128, height: 160 };
export const HERO_SPRITE_COUNTS = { idle: 2, walk: { down: 4, right: 6, up: 6 }, attack: 6 };
const COLUMNS = 6;
const GUTTER = 1;
const DIRS = ['down', 'right', 'up'];
const ACTIONS = ['idle', 'walk', 'attack'];

const SOURCES = {
  xiaoman: new URL('../../image/hero/xiaoman-pixel.png', import.meta.url).href,
  xiaoshuang: new URL('../../image/hero/xiaoshuang-pixel.png', import.meta.url).href,
  xiaobei: new URL('../../image/hero/xiaobei-pixel.png', import.meta.url).href,
  xiaolong: new URL('../../image/hero/xiaolong-pixel.png', import.meta.url).href,
};

export function hasHeroSprite(id) {
  return Object.hasOwn(SOURCES, id);
}

export function buildHeroSpriteSheet({ doc = document, id }) {
  const url = SOURCES[id];
  if (!url) return null;
  const { width: cellW, height: cellH } = HERO_SPRITE_CELL;
  const atlasW = GUTTER + COLUMNS * (cellW + GUTTER);
  const atlasH = GUTTER + DIRS.length * ACTIONS.length * (cellH + GUTTER);
  const canvas = doc.createElement('canvas');
  canvas.width = atlasW;
  canvas.height = atlasH;
  const context = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;

  const material = new THREE.MeshBasicMaterial({
    map: texture, alphaTest: 0.5, side: THREE.DoubleSide, toneMapped: false,
  });

  const frames = new Map();
  const counts = { idle: HERO_SPRITE_COUNTS.idle, walk: {}, attack: HERO_SPRITE_COUNTS.attack };
  const rowOf = (dir, action) => DIRS.indexOf(dir) * ACTIONS.length + ACTIONS.indexOf(action);
  for (const dir of DIRS) {
    counts.walk[dir] = HERO_SPRITE_COUNTS.walk[dir];
    for (const action of ACTIONS) {
      const count = action === 'idle' ? counts.idle : action === 'walk' ? counts.walk[dir] : counts.attack;
      for (let index = 0; index < count; index++) {
        const x = GUTTER + index * (cellW + GUTTER);
        const y = GUTTER + rowOf(dir, action) * (cellH + GUTTER);
        frames.set(`${dir}:${action}:${index}`, {
          u0: (x + 0.5) / atlasW,
          u1: (x + cellW - 0.5) / atlasW,
          v0: 1 - (y + cellH - 0.5) / atlasH,
          v1: 1 - (y + 0.5) / atlasH,
        });
      }
    }
  }
  for (const action of ACTIONS) {
    const count = action === 'idle' ? counts.idle : action === 'walk' ? counts.walk.right : counts.attack;
    for (let index = 0; index < count; index++) {
      const frame = frames.get(`right:${action}:${index}`);
      frames.set(`left:${action}:${index}`, { u0: frame.u1, u1: frame.u0, v0: frame.v0, v1: frame.v1 });
    }
  }

  const sheet = {
    key: `sprite:${id}`, sprite: true, loaded: false, texture, material, frames,
    cellW, cellH, atlasW, atlasH, counts,
    pending: [],
    ready(callback) {
      if (sheet.loaded) callback();
      else sheet.pending.push(callback);
    },
    dispose() { texture.dispose(); material.dispose(); },
  };
  const image = doc.createElement('img');
  image.decoding = 'async';
  image.onload = () => {
    context.clearRect(0, 0, atlasW, atlasH);
    context.drawImage(image, 0, 0, atlasW, atlasH);
    texture.needsUpdate = true;
    sheet.loaded = true;
    for (const callback of sheet.pending.splice(0)) callback();
  };
  image.src = url;
  return sheet;
}
