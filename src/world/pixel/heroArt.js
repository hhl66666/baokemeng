import * as THREE from 'three';
import { HERO_ACTIONS, HERO_DIRECTIONS } from './heroFrames.js';

/**
 * 高清立绘图集：每张图三格横排（正面 / 侧面 / 背面），与 heroFrames 的
 * 40 个动作键一一对应，但同方向的所有动作共用同一格，动画由 HeroAnimator
 * 的位移/倾斜完成。工坊自建角色没有立绘，仍走像素绘制。
 */
export const HERO_ART_CELL = { width: 256, height: 384 };

const SOURCES = {
  xiaoman: new URL('../../image/hero/xiaoman.png', import.meta.url).href,
  xiaolong: new URL('../../image/hero/xiaolong.png', import.meta.url).href,
  xiaoshuang: new URL('../../image/hero/xiaoshuang.png', import.meta.url).href,
  xiaobei: new URL('../../image/hero/xiaobei.png', import.meta.url).href,
};

const VIEW_COLUMN = { down: 0, right: 1, up: 2, left: 1 };

export function hasHeroArt(id) {
  return Object.hasOwn(SOURCES, id);
}

export function buildHeroArtSheet({ doc = document, id }) {
  const url = SOURCES[id];
  if (!url) return null;
  const { width: cellW, height: cellH } = HERO_ART_CELL;
  const atlasW = cellW * 3;
  const canvas = doc.createElement('canvas');
  canvas.width = atlasW;
  canvas.height = cellH;
  const context = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;

  const material = new THREE.MeshBasicMaterial({
    map: texture, alphaTest: 0.35, side: THREE.DoubleSide, toneMapped: false,
  });
  const frames = new Map();
  for (const dir of HERO_DIRECTIONS) {
    const column = VIEW_COLUMN[dir];
    const u0 = column / 3;
    const u1 = (column + 1) / 3;
    const uv = dir === 'left' ? { u0: u1, u1: u0, v0: 0, v1: 1 } : { u0, u1, v0: 0, v1: 1 };
    for (const [action, count] of Object.entries(HERO_ACTIONS)) {
      for (let index = 0; index < count; index++) frames.set(`${dir}:${action}:${index}`, uv);
    }
  }

  const sheet = {
    key: `art:${id}`, art: true, loaded: false, texture, material, frames,
    cellW, cellH, atlasW, atlasH: cellH,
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
    context.clearRect(0, 0, atlasW, cellH);
    context.drawImage(image, 0, 0, atlasW, cellH);
    texture.needsUpdate = true;
    sheet.loaded = true;
    for (const callback of sheet.pending.splice(0)) callback();
  };
  image.src = url;
  return sheet;
}
