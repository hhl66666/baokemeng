import { buildSheet, buildShadowTexture } from './sheet.js';
import { heroFrameList, drawHeroFrame, HERO_CELL } from './heroFrames.js';
import { enemyFrameList, drawEnemyFrame, enemyCells } from './enemyFrames.js';
import { hashPalette } from './paint.js';
import { resolveSpec, specSignature } from '../../data/specs/character.js';
import { hasHeroArt, buildHeroArtSheet } from './heroArt.js';
import { hasHeroSprite, buildHeroSpriteSheet } from './heroSprite.js';

function samePalette(a, b) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
}

/**
 * 一个 WorldView 持有一份像素库；相同皮肤/怪物类型只生成一次图集。
 * 纹理与材质由本库统一释放，视图层不要单独 dispose 共享图集。
 */
export class PixelLibrary {
  constructor(doc = document) {
    this.doc = doc;
    this.sheets = new Map();
    this.shadowSheet = null;
  }

  get(key, create) {
    if (!this.sheets.has(key)) this.sheets.set(key, create());
    return this.sheets.get(key);
  }

  hero(character, colors = character.colors, { art = true } = {}) {
    const baked = art && hasHeroSprite(character.id) && samePalette(colors, character.colors);
    // 动作图集只覆盖角色原始配色；皮肤换色、工坊编辑态与自建角色继续走程序化像素图集。
    if (baked) {
      return this.get(`hero-sprite:${character.id}`, () => buildHeroSpriteSheet({ doc: this.doc, id: character.id }));
    }
    // 尚未制作动作图集的角色暂时保留高清立绘。
    if (art && hasHeroArt(character.id) && samePalette(colors, character.colors)) {
      return this.get(`hero-art:${character.id}`, () => buildHeroArtSheet({ doc: this.doc, id: character.id }));
    }
    // 同一 id 可能来自不同 spec（工坊生成的造型），缓存键必须带上 spec 指纹。
    const spec = resolveSpec({ ...character, colors: { ...character.colors, ...colors } });
    const key = `hero:${character.id}:${hashPalette(colors)}:${specSignature(spec)}`;
    return this.get(key, () => buildSheet({
      doc: this.doc,
      key,
      cellW: HERO_CELL.width,
      cellH: HERO_CELL.height,
      columns: 8,
      frames: heroFrameList(character, colors),
      drawFrame: drawHeroFrame,
    }));
  }

  enemy(type, elite = false, bossId = 'mocha') {
    const key = `enemy:${type}:${bossId}:${elite ? 'elite' : 'base'}`;
    const cell = enemyCells(type);
    return this.get(key, () => buildSheet({
      doc: this.doc,
      key,
      cellW: cell.width,
      cellH: cell.height,
      columns: 6,
      frames: enemyFrameList({ type, bossId, elite }),
      drawFrame: drawEnemyFrame,
    }));
  }

  shadow() {
    if (!this.shadowSheet) this.shadowSheet = buildShadowTexture(this.doc);
    return this.shadowSheet;
  }

  dispose() {
    for (const sheet of this.sheets.values()) sheet.dispose();
    this.sheets.clear();
    this.shadowSheet?.dispose();
    this.shadowSheet = null;
  }
}