import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { decodePng, encodePng } from './png.mjs';

// AI 动作条 -> 多帧像素图集：扣掉品红背景、切分帧、统一底边对齐、缩放到固定格子。
const CELL = { width: 128, height: 160 };
const GUTTER = 1;
const COLUMNS = 6;
const DIRS = ['down', 'right', 'up'];
const ACTIONS = ['idle', 'walk', 'attack'];
const ACTION_COLUMNS = { idle: 2, walk: 6, attack: 6 };
const CONTENT = { width: 120, height: 146, bottom: 4 };
const BODY_HEIGHT = 132;

const STRIPS = {
  xiaoman: {
    down: {
      walk: { file: 'vibe_images/xiaoman-pixel-walk-down-v2_1796225251442_60bd4a94.png', frames: 4 },
      attack: { file: 'vibe_images/xiaoman-pixel-attack-down-v3b_1796228938225_17ff30b3.png', frames: 6 },
    },
    right: {
      walk: { file: 'vibe_images/xiaoman-pixel-walk-right-v2_1796225085245_3ade331e.png', frames: 6 },
      attack: { file: 'vibe_images/xiaoman-pixel-attack-right_1796225293372_0295669d.png', frames: 6 },
    },
    up: {
      walk: { file: 'vibe_images/xiaoman-pixel-walk-up_1796225325401_fed85a12.png', frames: 6 },
      attack: { file: 'vibe_images/xiaoman-pixel-attack-up_1796225388187_674a5cf5.png', frames: 6 },
    },
  },
  xiaoshuang: {
    down: {
      walk: { file: 'vibe_images/xiaoshuang-pixel-walk-down-v2b_1796229235992_47c29dcd.png', frames: 4 },
      attack: { file: 'vibe_images/xiaoshuang-pixel-attack-down_1796226429859_610b9842.png', frames: 6 },
    },
    right: {
      walk: { file: 'vibe_images/xiaoshuang-pixel-walk-right_1796226220900_03c77552.png', frames: 6 },
      attack: { file: 'vibe_images/xiaoshuang-pixel-attack-right-v2_1796229097742_d8e6d8ac.png', frames: 6 },
    },
    up: {
      walk: { file: 'vibe_images/xiaoshuang-pixel-walk-up_1796226289831_c505d239.png', frames: 6 },
      attack: { file: 'vibe_images/xiaoshuang-pixel-attack-up-v2_1796229154440_e47c4234.png', frames: 6 },
    },
  },
  xiaobei: {
    down: {
      walk: { file: 'vibe_images/xiaobei-pixel-walk-down-v2_1796226807637_e8e4e58f.png', frames: 4 },
      attack: { file: 'vibe_images/xiaobei-pixel-attack-down_1796226896499_a50d4b44.png', frames: 6 },
    },
    right: {
      walk: { file: 'vibe_images/xiaobei-pixel-walk-right-v2_1796226832592_c48f476a.png', frames: 6 },
      attack: { file: 'vibe_images/xiaobei-pixel-attack-right-v4_1796229045187_0ff2cfdf.png', frames: 6 },
    },
    up: {
      walk: { file: 'vibe_images/xiaobei-pixel-walk-up-v2_1796226854315_2c630604.png', frames: 6 },
      attack: { file: 'vibe_images/xiaobei-pixel-attack-up-v2_1796226999192_015a43a6.png', frames: 6 },
    },
  },
  xiaolong: {
    down: {
      walk: { file: 'vibe_images/xiaolong-pixel-walk-down_1796227166175_ea7d7325.png', frames: 4 },
      attack: { file: 'vibe_images/xiaolong-pixel-attack-down_1796227270159_e33d807f.png', frames: 6 },
    },
    right: {
      walk: { file: 'vibe_images/xiaolong-pixel-walk-right_1796227187158_5f7ae927.png', frames: 6 },
      attack: { file: 'vibe_images/xiaolong-pixel-attack-right-v2_1796227368604_802a88bb.png', frames: 6 },
    },
    up: {
      walk: { file: 'vibe_images/xiaolong-pixel-walk-up_1796227217380_5bccf62a.png', frames: 6 },
      attack: { file: 'vibe_images/xiaolong-pixel-attack-up_1796227311672_71bd2c37.png', frames: 6 },
    },
  },
};

function isBackdrop(r, g, b) {
  return r > 120 && b > 60 && r - g > 55 && b - g > 20;
}

/** 扣背景，并清理贴着脚底的横向地面线，避免图集里出现一条浮空长线。 */
function keyFrame(pixels, width, height) {
  const alpha = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const keep = !isBackdrop(pixels[i], pixels[i + 1], pixels[i + 2]);
      if (keep) alpha[y * width + x] = pixels[i + 3];
    }
  }
  // 底部 8 行里若某行几乎整行不透明，视为地面阴影线整行删掉。
  for (let y = Math.max(0, height - 8); y < height; y++) {
    let opaque = 0;
    for (let x = 0; x < width; x++) if (alpha[y * width + x] > 16) opaque++;
    if (opaque > width * 0.55) {
      for (let x = 0; x < width; x++) alpha[y * width + x] = 0;
    }
  }
  return alpha;
}

function bandsOf(alpha, width, height) {
  const columns = new Uint8Array(width);
  for (let x = 0; x < width; x++) {
    let count = 0;
    for (let y = 0; y < height; y++) if (alpha[y * width + x] > 16) count++;
    columns[x] = count;
  }
  const runs = [];
  let start = -1;
  for (let x = 0; x <= width; x++) {
    const on = x < width && columns[x] > 0;
    if (on && start < 0) start = x;
    if (!on && start >= 0) { runs.push([start, x - 1]); start = -1; }
  }
  const bands = [];
  let current = null;
  for (const [a, b] of runs) {
    if (!current) current = [a, b];
    else if (a - current[1] < 18) current[1] = b;
    else { bands.push(current); current = [a, b]; }
  }
  if (current) bands.push(current);
  return bands.filter(([a, b]) => b - a >= 24);
}

/** 动作幅度大时相邻帧会贴在一起，按最空的一列把过宽的帧段拆开。 */
function splitBands(alpha, width, height, bands, expected) {
  const columnCount = x => {
    let count = 0;
    for (let y = 0; y < height; y++) if (alpha[y * width + x] > 16) count++;
    return count;
  };
  const result = bands.map(band => [...band]);
  while (result.length < expected) {
    let index = -1;
    let span = 0;
    result.forEach(([a, b], i) => {
      if (b - a > span) { span = b - a; index = i; }
    });
    if (index < 0 || span < 60) break;
    const [a, b] = result[index];
    const lo = a + Math.floor(span * 0.25);
    const hi = a + Math.floor(span * 0.75);
    let split = lo;
    let min = Infinity;
    for (let x = lo; x <= hi; x++) {
      const count = columnCount(x);
      if (count < min) { min = count; split = x; }
    }
    result.splice(index, 1, [a, split], [split + 1, b]);
  }
  return result;
}

/** 帧包围盒底部若出现贯穿脚底的横向线条，按行清除后重新取包围盒。 */
function trimGround(alpha, width, frame) {
  let changed = false;
  for (let y = Math.max(0, frame.box.y1 - 10); y <= frame.box.y1; y++) {
    let opaque = 0;
    for (let x = frame.box.x0; x <= frame.box.x1; x++) if (alpha[y * width + x] > 16) opaque++;
    if (opaque > frame.box.width * 0.55) {
      for (let x = frame.box.x0; x <= frame.box.x1; x++) alpha[y * width + x] = 0;
      changed = true;
    }
  }
  if (changed) {
    frame.box = bounds(alpha, width, frame.box.x0, frame.box.x1, 0, frame.box.y1);
  }
}

/** AI 常在脚下画浅灰椭圆投影：贴底几行里剔除低饱和灰色像素（靴子、描边和白衣不受影响）。 */
function trimShadow(alpha, pixels, width, frame) {
  let changed = false;
  for (let y = Math.max(0, frame.box.y1 - 7); y <= frame.box.y1; y++) {
    for (let x = frame.box.x0; x <= frame.box.x1; x++) {
      if (alpha[y * width + x] <= 16) continue;
      const i = (y * width + x) * 4;
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      if (spread < 26 && r > 70 && r < 215) {
        alpha[y * width + x] = 0;
        changed = true;
      }
    }
  }
  if (changed) {
    frame.box = bounds(alpha, width, frame.box.x0, frame.box.x1, 0, frame.box.y1);
  }
}

/** 切分相邻动作帧时可能把邻帧的圆环边缘带进来：剔除与主体断开的微小碎片。 */
function pruneSpecks(alpha, width, frame) {
  const x0 = frame.box.x0, x1 = frame.box.x1, y1 = frame.box.y1;
  const w = x1 - x0 + 1;
  const seen = new Uint8Array(w * (y1 + 1));
  const components = [];
  for (let y = 0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (alpha[y * width + x] <= 16 || seen[y * w + (x - x0)]) continue;
      const first = y * w + (x - x0);
      const cells = [first];
      seen[first] = 1;
      let area = 0;
      while (cells.length) {
        const index = cells.pop();
        const cy = Math.floor(index / w);
        const cx = x0 + (index % w);
        area++;
        for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
          if (nx < x0 || nx > x1 || ny < 0 || ny > y1) continue;
          const key = ny * w + (nx - x0);
          if (seen[key] || alpha[ny * width + nx] <= 16) continue;
          seen[key] = 1;
          cells.push(key);
        }
      }
      components.push({ area, first });
    }
  }
  if (components.length < 2) return;
  const largest = Math.max(...components.map(part => part.area));
  const keepThreshold = Math.max(60, largest * 0.05);
  for (const part of components) {
    if (part.area >= keepThreshold) continue;
    const stack = [part.first];
    const mask = new Uint8Array(w * (y1 + 1));
    mask[part.first] = 1;
    while (stack.length) {
      const index = stack.pop();
      const cy = Math.floor(index / w);
      const cx = x0 + (index % w);
      alpha[cy * width + cx] = 0;
      for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
        if (nx < x0 || nx > x1 || ny < 0 || ny > y1) continue;
        const key = ny * w + (nx - x0);
        if (mask[key] || alpha[ny * width + nx] <= 16) continue;
        mask[key] = 1;
        stack.push(key);
      }
    }
  }
  frame.box = bounds(alpha, width, frame.box.x0, frame.box.x1, 0, frame.box.y1);
}

function bounds(alpha, width, x0, x1, y0, y1) {
  let bx0 = x1, bx1 = x0, by0 = y1, by1 = y0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (alpha[y * width + x] > 16) {
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
    }
  }
  return { x0: bx0, x1: bx1, y0: by0, y1: by1, width: bx1 - bx0 + 1, height: by1 - by0 + 1 };
}

/** 预乘 alpha 的面积平均缩放，避免透明边缘出现黑边。 */
function resize(source, width, height, box, scale) {
  const outW = Math.max(1, Math.round(box.width * scale));
  const outH = Math.max(1, Math.round(box.height * scale));
  const out = new Uint8Array(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const sy0 = box.y0 + y / scale;
    const sy1 = box.y0 + (y + 1) / scale;
    for (let x = 0; x < outW; x++) {
      const sx0 = box.x0 + x / scale;
      const sx1 = box.x0 + (x + 1) / scale;
      let r = 0, g = 0, b = 0, a = 0, area = 0;
      for (let sy = Math.floor(sy0); sy < Math.ceil(sy1); sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0 || sy < box.y0 || sy > box.y1) continue;
        for (let sx = Math.floor(sx0); sx < Math.ceil(sx1); sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0 || sx < box.x0 || sx > box.x1) continue;
          const weight = wx * wy;
          const i = (sy * width + sx) * 4;
          const alpha = source[i + 3] / 255;
          if (alpha <= 0) continue;
          r += source[i] * alpha * weight;
          g += source[i + 1] * alpha * weight;
          b += source[i + 2] * alpha * weight;
          a += alpha * weight;
          area += weight;
        }
      }
      if (!area || a <= 0) continue;
      const o = (y * outW + x) * 4;
      out[o] = Math.round(r / a);
      out[o + 1] = Math.round(g / a);
      out[o + 2] = Math.round(b / a);
      const value = Math.round((a / area) * 255);
      out[o + 3] = value < 40 ? 0 : value;
    }
  }
  return { width: outW, height: outH, pixels: out };
}

function loadStrip(spec) {
  const { width, height, data } = decodePng(readFileSync(spec.file));
  const alpha = keyFrame(data, width, height);
  const raw = bandsOf(alpha, width, height);
  const bands = splitBands(alpha, width, height, raw, spec.frames);
  if (bands.length !== spec.frames) {
    throw new Error(`${spec.file}: 期望 ${spec.frames} 帧，实际切出 ${bands.length} 帧（${bands.map(b => b.join('-')).join(', ')}）`);
  }
  const frames = bands.map(([x0, x1]) => {
    const frame = { box: bounds(alpha, width, x0, x1, 0, height - 1) };
    trimGround(alpha, width, frame);
    trimShadow(alpha, data, width, frame);
    pruneSpecks(alpha, width, frame);
    return frame;
  });
  const keyed = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    keyed[i] = data[i];
    keyed[i + 1] = data[i + 1];
    keyed[i + 2] = data[i + 2];
    keyed[i + 3] = alpha[i / 4];
  }
  for (const frame of frames) frame.source = { width, pixels: keyed };
  return frames;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 人体身高：从脚底往上找第一行“足够宽”的像素作为头顶，忽略细长的举起道具（环、刷杆）。
 * AI 各动作条绘制比例不一致，直接用包围盒会把举道具的帧当成更高，导致人物被缩得忽大忽小。
 */
function bodyHeightOf(frame) {
  const { width, pixels } = frame.source;
  const { x0, x1, y0, y1 } = frame.box;
  const counts = [];
  let maxW = 0;
  for (let y = y0; y <= y1; y++) {
    let count = 0;
    for (let x = x0; x <= x1; x++) if (pixels[(y * width + x) * 4 + 3] > 16) count++;
    counts.push(count);
    if (count > maxW) maxW = count;
  }
  const threshold = Math.max(8, maxW * 0.35);
  let top = -1;
  for (let i = 0; i < counts.length; i++) if (counts[i] >= threshold) { top = i; break; }
  return top < 0 ? frame.box.height : counts.length - top;
}

function paintCell(atlas, atlasW, cellX, cellY, image) {
  const left = cellX + Math.floor((CELL.width - image.width) / 2);
  const top = cellY + CELL.height - CONTENT.bottom - image.height;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const s = (y * image.width + x) * 4;
      if (!image.pixels[s + 3]) continue;
      const dx = left + x;
      const dy = top + y;
      if (dx < cellX || dx >= cellX + CELL.width || dy < cellY || dy >= cellY + CELL.height) continue;
      const d = (dy * atlasW + dx) * 4;
      atlas[d] = image.pixels[s];
      atlas[d + 1] = image.pixels[s + 1];
      atlas[d + 2] = image.pixels[s + 2];
      atlas[d + 3] = image.pixels[s + 3];
    }
  }
}

function shiftUp(image) {
  const out = new Uint8Array(image.pixels.length);
  const copy = { width: image.width, height: image.height, pixels: out };
  out.set(image.pixels.subarray(0, (image.height - 1) * image.width * 4));
  return copy;
}

function build(id, strips) {
  const decoded = {};
  for (const dir of DIRS) {
    decoded[dir] = {};
    for (const action of ['walk', 'attack']) {
      decoded[dir][action] = loadStrip(strips[dir][action]);
    }
  }
  // 行走与攻击分别归一：AI 各动作条绘制比例不同（尤其下向攻击整条画小），
  // 各行按人体身高中位数统一到 BODY_HEIGHT，切动作时体型不跳变。
  const scales = {};
  for (const dir of DIRS) {
    scales[dir] = {};
    for (const action of ['walk', 'attack']) {
      const row = decoded[dir][action];
      const body = median(row.map(bodyHeightOf));
      const maxH = Math.max(...row.map(frame => frame.box.height));
      const maxW = Math.max(...row.map(frame => frame.box.width));
      scales[dir][action] = Math.min(BODY_HEIGHT / body, CONTENT.height / maxH, CONTENT.width / maxW);
    }
  }
  const atlasW = GUTTER + COLUMNS * (CELL.width + GUTTER);
  const atlasH = GUTTER + DIRS.length * ACTIONS.length * (CELL.height + GUTTER);
  const atlas = new Uint8Array(atlasW * atlasH * 4);
  const counts = { idle: ACTION_COLUMNS.idle, walk: {}, attack: ACTION_COLUMNS.attack };
  for (let dirIndex = 0; dirIndex < DIRS.length; dirIndex++) {
    const dir = DIRS[dirIndex];
    for (let actionIndex = 0; actionIndex < ACTIONS.length; actionIndex++) {
      const action = ACTIONS[actionIndex];
      const row = dirIndex * ACTIONS.length + actionIndex;
      const cellY = GUTTER + row * (CELL.height + GUTTER);
      let frames;
      if (action === 'idle') {
        const guard = decoded[dir].attack.at(-1);
        // 收招帧在原条里画得偏小，按行走帧的输出身高单独归一到同一体型。
        const target = median(decoded[dir].walk.map(frame => bodyHeightOf(frame) * scales[dir].walk));
        const idleScale = Math.min(target / bodyHeightOf(guard), CONTENT.height / guard.box.height, CONTENT.width / guard.box.width);
        frames = [resize(guard.source.pixels, guard.source.width, guard.source.height, guard.box, idleScale)];
        frames.push(shiftUp(frames[0]));
      } else {
        frames = decoded[dir][action].map(frame => resize(frame.source.pixels, frame.source.width, frame.source.height, frame.box, scales[dir][action]));
        if (action === 'walk') counts.walk[dir] = frames.length;
      }
      frames.forEach((frame, index) => {
        paintCell(atlas, atlasW, GUTTER + index * (CELL.width + GUTTER), cellY, frame);
      });
    }
  }
  const out = `src/image/hero/${id}-pixel.png`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, encodePng({ width: atlasW, height: atlasH, pixels: atlas }));
  // 预览图：奶油底、2 倍最近邻放大，便于人工检查帧对齐。
  const previewW = atlasW * 2, previewH = atlasH * 2;
  const preview = new Uint8Array(previewW * previewH * 4);
  for (let y = 0; y < previewH; y++) {
    for (let x = 0; x < previewW; x++) {
      const s = (Math.floor(y / 2) * atlasW + Math.floor(x / 2)) * 4;
      const d = (y * previewW + x) * 4;
      const a = atlas[s + 3] / 255;
      const bg = [248, 240, 223];
      preview[d] = Math.round(atlas[s] * a + bg[0] * (1 - a));
      preview[d + 1] = Math.round(atlas[s + 1] * a + bg[1] * (1 - a));
      preview[d + 2] = Math.round(atlas[s + 2] * a + bg[2] * (1 - a));
      preview[d + 3] = 255;
    }
  }
  writeFileSync(`/tmp/hero-${id}-pixel-preview.png`, encodePng({ width: previewW, height: previewH, pixels: preview }));
  console.log(JSON.stringify({ id, out, atlasW, atlasH, cell: CELL, counts, scales }, null, 2));
}

for (const [id, strips] of Object.entries(STRIPS)) build(id, strips);
