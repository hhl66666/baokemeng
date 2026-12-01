/**
 * 参考图 → 角色 spec 的第一遍估算。
 *
 * 这里只做纯统计：主色、分带主色、剪影占比、竖直/水平分布。
 * 目的是让页面拿到一个「能看」的初稿，把需要主观判断的部分（发型名称、
 * 服装款式语义）留给读图的 agent 覆写，而不是在浏览器里硬猜语义。
 * 输入统一为 { width, height, data: RGBA Uint8Array|Uint8ClampedArray }。
 */

import { resolveSpec, applyTweaks, isColor } from './character.js';

const IGNORED_ALPHA = 24;

export function rgbToHex([r, g, b]) {
  return `#${[r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

function channelDistance(a, b) {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

export function rgbToHsl([r, g, b]) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return { h: h * 360, s, l };
}

function eachPixel(image, visit) {
  const { width, height, data } = image;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < IGNORED_ALPHA) continue;
      visit([data[i], data[i + 1], data[i + 2]], x, y);
    }
  }
}

/** 按列行分块取平均色，用于叠层对比与剪影判断；skip 可以滤掉背景像素。 */
export function downsampleGrid(image, cols = 12, rows = 16, skip = null) {
  const sum = new Float64Array(cols * rows * 4);
  const grid = [];
  const { width, height } = image;
  eachPixel(image, (rgb, x, y) => {
    if (skip && skip(rgb)) return;
    const cx = Math.min(cols - 1, Math.floor(x / width * cols));
    const cy = Math.min(rows - 1, Math.floor(y / height * rows));
    const index = (cy * cols + cx) * 4;
    sum[index] += rgb[0];
    sum[index + 1] += rgb[1];
    sum[index + 2] += rgb[2];
    sum[index + 3] += 1;
  });
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const index = (row * cols + col) * 4;
      const count = sum[index + 3];
      grid.push(count ? {
        col, row,
        color: rgbToHex([sum[index] / count, sum[index + 1] / count, sum[index + 2] / count]),
        coverage: count,
      } : { col, row, color: null, coverage: 0 });
    }
  }
  return { cols, rows, cells: grid };
}

/** 颜色量化取主色，附带平均位置，便于判断「哪个色在头部、哪个在下半身」。 */
export function extractPalette(image, { count = 6, bin = 5 } = {}) {
  const buckets = new Map();
  let total = 0;
  eachPixel(image, (rgb, x, y) => {
    const key = rgb.map(v => Math.round(v / (256 / bin))).join(',');
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = { rgb: [0, 0, 0], x: 0, y: 0, n: 0 });
    bucket.rgb[0] += rgb[0];
    bucket.rgb[1] += rgb[1];
    bucket.rgb[2] += rgb[2];
    bucket.x += x / image.width;
    bucket.y += y / image.height;
    bucket.n++;
    total++;
  });
  return [...buckets.values()]
    .map(bucket => {
      const rgb = bucket.rgb.map(v => v / bucket.n);
      const { h, s, l } = rgbToHsl(rgb);
      return {
        color: rgbToHex(rgb),
        weight: bucket.n / (total || 1),
        x: bucket.x / bucket.n,
        y: bucket.y / bucket.n,
        hsl: { h, s, l },
      };
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, count);
}

function bandColors(palette, from, to, { exclude = [], where = () => true } = {}) {
  const used = new Set(exclude);
  // 背景色同样不参与分带估计，否则白底图会把背景当成上衣色。
  const candidate = palette.find(item => item.color && !used.has(item.color) && !isBackgroundLike(item)
    && item.y >= from && item.y <= to && where(item));
  return candidate?.color ?? null;
}

const SKIN_HUE = [8, 46];
function isSkinLike(item) {
  const { h, s, l } = item.hsl;
  return h >= SKIN_HUE[0] && h <= SKIN_HUE[1] && s >= 0.1 && s <= 0.55 && l >= 0.5 && l <= 0.86;
}

/** 白底/黑底图占多数时，主色排序会被背景干扰，估色前先剔除。 */
function isBackgroundLike(item) {
  const { s, l } = item.hsl;
  return s < 0.12 && (l > 0.86 || l < 0.1);
}

/**
 * 取四周一圈的均色作为背景。透明剪影图（立绘切图）的边框大多不可见，
 * 此时返回 null，统计继续按 alpha 走，不要把主体误判成背景。
 */
function borderBackground(image) {
  const { width, height, data } = image;
  const edge = Math.max(1, Math.round(Math.min(width, height) * 0.04));
  let sum = [0, 0, 0], taken = 0, total = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= edge && y >= edge && x < width - edge && y < height - edge) continue;
      total++;
      const i = (y * width + x) * 4;
      if (data[i + 3] < IGNORED_ALPHA) continue;
      sum[0] += data[i];
      sum[1] += data[i + 1];
      sum[2] += data[i + 2];
      taken++;
    }
  }
  return !total || taken / total < 0.5 ? null : sum.map(value => value / taken);
}

/** 参考图的整体特征，页面与 agent 共用同一份数据。 */
export function extractFeatures(image) {
  const palette = extractPalette(image, { count: 8 });
  const background = borderBackground(image);
  const isBackdrop = background ? rgb => channelDistance(rgb, background) < 40 : null;
  const grid = downsampleGrid(image, 12, 16, isBackdrop);
  const lums = palette.map(item => item.hsl.l);
  const sats = palette.map(item => item.hsl.s);
  let covered = 0, considered = 0;
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  eachPixel(image, (rgb, x, y) => {
    // 与背景均色太接近的像素剔掉，否则白底立绘的剪影占比永远是 100%。
    if (isBackdrop && isBackdrop(rgb)) return;
    covered++;
    considered++;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  });
  const cellArea = (image.width / grid.cols) * (image.height / grid.rows);
  const filled = grid.cells.filter(cell => cell.color && cell.coverage >= cellArea * 0.12).length / grid.cells.length;
  return {
    width: image.width,
    height: image.height,
    aspect: image.width / image.height,
    palette,
    grid,
    filled,
    luminance: lums.length ? lums.reduce((a, b) => a + b, 0) / lums.length : 0.5,
    saturation: sats.length ? sats.reduce((a, b) => a + b, 0) / sats.length : 0,
    span: {
      x: considered ? (maxX - minX + 1) / image.width : 0,
      y: considered ? (maxY - minY + 1) / image.height : 0,
    },
    background: background ? rgbToHex(background) : null,
    bands: {
      hair: bandColors(palette, 0, 0.34, { exclude: palette.filter(isSkinLike).map(i => i.color) }),
      skin: bandColors(palette, 0.05, 0.5, { where: isSkinLike }),
      top: bandColors(palette, 0.28, 0.62, { exclude: [palette.find(isSkinLike)?.color].filter(Boolean) }),
      bottom: bandColors(palette, 0.55, 1, { exclude: [] }),
    },
  };
}

function styleFromBands(features) {
  const hair = features.bands.hair;
  if (!hair) return [];
  const side = features.grid.cells.filter(cell => cell.color === hair && cell.coverage > 0);
  if (!side.length) return [];
  const lowest = Math.max(...side.map(cell => cell.row)) / 16;
  const left = side.filter(cell => cell.col < 6).length;
  const right = side.length - left;
  const spread = Math.abs(left - right) / side.length;
  const tweaks = [{ path: 'hair.length', value: Math.min(3, Math.round(lowest * 3.4)) }];
  if (lowest > 0.6) tweaks.push({ path: 'hair.style', value: spread > 0.45 ? 'ponytail-side' : 'long-loose' });
  else if (spread < 0.2) tweaks.push({ path: 'hair.style', value: 'bob' });
  return tweaks;
}

function outfitFromBands(features) {
  const tweaks = [];
  const { top, bottom } = features.bands;
  if (bottom && top && bottom !== top) tweaks.push({ path: 'outfit.legs', value: 'pants' });
  if (features.bands.top && features.saturation > 0.28) tweaks.push({ path: 'outfit.top', value: 'apron' });
  if (features.filled > 0.62) tweaks.push({ path: 'outfit.hem', value: 2 });
  return tweaks;
}

/**
 * 图片 → 可用 spec。`base` 传已有角色 spec 时只覆盖图片能确定的部分，
 * 这样「换配色」类微调不会把造型结构一起冲掉。
 */
export function specFromImage(image, { base, id = 'studio-draft', name = '参考图初稿', colors = {} } = {}) {
  const features = image.features ?? extractFeatures(image);
  const palette = features.palette;
  const solid = palette.filter(item => !isBackgroundLike(item));
  const fallback = index => solid[index]?.color ?? palette[index]?.color ?? null;
  // 头发取主色里最暗的一档：立绘背景与衣服通常比头发亮。
  const darker = solid.filter(item => item.hsl.l < 0.62);
  const tint = (value, fallbackColor) => isColor(value) ? value : fallbackColor;
  const guessed = {
    ...(base?.spec ?? base ?? {}),
    id,
    name,
    colors: {
      hair: tint(features.bands.hair ?? darker[0]?.color ?? fallback(0), base?.colors?.hair),
      skin: tint(features.bands.skin ?? fallback(1), base?.colors?.skin),
      shirt: tint(features.bands.top ?? fallback(1), base?.colors?.shirt),
      pants: tint(features.bands.bottom ?? fallback(2), base?.colors?.pants),
      apron: tint(features.bands.bottom ?? fallback(3), base?.colors?.apron),
      ...colors,
    },
  };
  const tweaks = [
    ...styleFromBands(features),
    ...outfitFromBands(features),
    { path: 'body.legs', value: Math.round((features.aspect - 0.72) * 6) },
    { path: 'face.blush', value: features.saturation > 0.34 ? 2 : 1 },
  ];
  return { features, spec: applyTweaks(resolveSpec(guessed), tweaks) };
}
