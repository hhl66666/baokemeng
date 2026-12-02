import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { decodePng, encodePng } from './png.mjs';

/**
 * 立绘三视图 → 游戏图集。
 * 输入：ImageGen 生成的「正面 / 侧面 / 背面」横排立绘（纯洋红背景）。
 * 输出：src/image/hero/<id>.png（3 格横排，每格 CELL_W×CELL_H，透明背景）
 *
 * 用法：node scripts/hero-art.mjs <输入图片> <角色 id> [预览输出]
 */

const CELL_W = 256;
const CELL_H = 384;
const MARGIN_X = 16;
const MARGIN_TOP = 16;
const MARGIN_BOTTOM = 12;

const [input, id, previewPath] = process.argv.slice(2);
if (!input || !id) {
  console.error('用法: node scripts/hero-art.mjs <输入图片> <角色 id> [预览输出]');
  process.exit(1);
}

const image = decodePng(readFileSync(input));
const { width, height, data } = image;

function sample(x, y) {
  const i = (y * width + x) * 4;
  return [data[i], data[i + 1], data[i + 2]];
}

// 背景色取四角均值，仅用于日志。
const corners = [sample(0, 0), sample(width - 1, 0), sample(0, height - 1), sample(width - 1, height - 1)];
const key = corners.reduce((acc, c) => [acc[0] + c[0] / 4, acc[1] + c[1] / 4, acc[2] + c[2] / 4], [0, 0, 0]);
console.log(`${basename(input)} ${width}x${height} 背景色 ≈ rgb(${key.map(v => Math.round(v)).join(',')})`);

/**
 * 洋红背景的红蓝都明显高于绿；角色的棕发、红马甲、金饰蓝=绿附近，不会命中。
 * 粉色抗锯齿边用更宽松的 b-g 判据一并清掉，避免缩小后出现粉边。
 */
function isBackdrop(r, g, b) {
  return r > 120 && g < 160 && b > 60 && r - g > 60 && b - g > 35;
}
function isPinkFringe(r, g, b) {
  return r > 140 && b - g > 15 && r - g > 40;
}

// 1) 背景→透明：全局色相判据，不做去色反解，避免误伤低饱和的头发与肤色。
for (let i = 0; i < width * height * 4; i += 4) {
  const r = data[i], g = data[i + 1], b = data[i + 2];
  if (isBackdrop(r, g, b) || isPinkFringe(r, g, b)) data[i + 3] = 0;
}

// 2) 按列找三个视图的横向区间。
const columnCount = new Uint32Array(width);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 12) columnCount[x]++;
}
const bands = [];
let start = -1;
for (let x = 0; x < width; x++) {
  if (columnCount[x] > 0 && start < 0) start = x;
  if (columnCount[x] === 0 && start >= 0) { bands.push({ x0: start, x1: x }); start = -1; }
}
if (start >= 0) bands.push({ x0: start, x1: width });

// 火花/碎屑会形成窄带，先滤掉；再把几乎贴在一起的区间并起来。
let merged = bands.filter(band => band.x1 - band.x0 >= 16);
merged = merged.reduce((list, band) => {
  const last = list[list.length - 1];
  if (last && band.x0 - last.x1 < 8) last.x1 = band.x1;
  else list.push({ ...band });
  return list;
}, []);
while (merged.length > 3) {
  let closest = 0;
  for (let i = 1; i < merged.length - 1; i++) {
    if (merged[i + 1].x0 - merged[i].x1 < merged[closest + 1].x0 - merged[closest].x1) closest = i;
  }
  merged[closest].x1 = merged[closest + 1].x1;
  merged.splice(closest + 1, 1);
}
if (merged.length !== 3) {
  console.error(`视图数量不是 3（找到 ${merged.length} 个区间），请检查输入图。`);
  process.exit(1);
}

function bounds(band) {
  let x0 = width, x1 = 0, y0 = height, y1 = 0;
  for (let y = 0; y < height; y++) {
    for (let x = band.x0; x < band.x1; x++) {
      if (data[(y * width + x) * 4 + 3] <= 12) continue;
      if (x < x0) x0 = x;
      if (x + 1 > x1) x1 = x + 1;
      if (y < y0) y0 = y;
      if (y + 1 > y1) y1 = y + 1;
    }
  }
  return { x0, x1, y0, y1, width: x1 - x0, height: y1 - y0 };
}

function resize(sourceBounds, targetW, targetH) {
  const out = new Float32Array(targetW * targetH * 4);
  const scaleX = sourceBounds.width / targetW;
  const scaleY = sourceBounds.height / targetH;
  for (let y = 0; y < targetH; y++) {
    const sy0 = sourceBounds.y0 + y * scaleY;
    const sy1 = sy0 + scaleY;
    for (let x = 0; x < targetW; x++) {
      const sx0 = sourceBounds.x0 + x * scaleX;
      const sx1 = sx0 + scaleX;
      let r = 0, g = 0, b = 0, a = 0, weight = 0;
      for (let sy = Math.floor(sy0); sy < Math.min(sourceBounds.y1, Math.ceil(sy1)); sy++) {
        const coverY = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (coverY <= 0) continue;
        for (let sx = Math.floor(sx0); sx < Math.min(sourceBounds.x1, Math.ceil(sx1)); sx++) {
          const coverX = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (coverX <= 0) continue;
          const i = (sy * width + sx) * 4;
          const sourceAlpha = (data[i + 3] / 255) * coverX * coverY;
          r += data[i] * sourceAlpha;
          g += data[i + 1] * sourceAlpha;
          b += data[i + 2] * sourceAlpha;
          a += sourceAlpha;
          weight += coverX * coverY;
        }
      }
      const j = (y * targetW + x) * 4;
      if (a > 0) {
        out[j] = r / a;
        out[j + 1] = g / a;
        out[j + 2] = b / a;
        out[j + 3] = (a / weight) * 255;
      }
    }
  }
  return out;
}

const atlasW = CELL_W * 3;
const atlas = new Uint8Array(atlasW * CELL_H * 4);
merged.forEach((band, index) => {
  const box = bounds(band);
  const scale = Math.min(
    (CELL_W - MARGIN_X * 2) / box.width,
    (CELL_H - MARGIN_TOP - MARGIN_BOTTOM) / box.height,
  );
  const w = Math.max(1, Math.round(box.width * scale));
  const h = Math.max(1, Math.round(box.height * scale));
  const view = resize(box, w, h);
  const x = index * CELL_W + Math.round((CELL_W - w) / 2);
  const y = CELL_H - MARGIN_BOTTOM - h;
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const s = (row * w + col) * 4;
      const t = ((y + row) * atlasW + x + col) * 4;
      atlas[t] = Math.round(view[s]);
      atlas[t + 1] = Math.round(view[s + 1]);
      atlas[t + 2] = Math.round(view[s + 2]);
      atlas[t + 3] = Math.round(view[s + 3]);
    }
  }
  console.log(`视图 ${index + 1}: ${box.width}x${box.height} → ${w}x${h} @ x=${x}, y=${y}`);
});

mkdirSync(join(process.cwd(), 'src/image/hero'), { recursive: true });
const outFile = join(process.cwd(), 'src/image/hero', `${id}.png`);
writeFileSync(outFile, encodePng({ width: atlasW, height: CELL_H, pixels: atlas }));
console.log(`写出 ${outFile} (${atlasW}x${CELL_H})`);

if (previewPath) {
  const bg = [248, 240, 223];
  const pixels = new Uint8Array(atlas.length);
  for (let i = 0; i < atlas.length; i += 4) {
    const a = atlas[i + 3] / 255;
    for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(atlas[i + c] * a + bg[c] * (1 - a));
    pixels[i + 3] = 255;
  }
  writeFileSync(previewPath, encodePng({ width: atlasW, height: CELL_H, pixels }));
  console.log(`预览 ${previewPath} (${atlasW}x${CELL_H})`);
}
