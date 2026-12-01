import { drawHeroFrame, heroFrameList, HERO_CELL } from '../world/pixel/heroFrames.js';
import { Painter } from '../world/pixel/paint.js';

/**
 * 不依赖 WebGL 的像素帧绘制：工坊里左栏的叠层对比与中栏的逐帧网格都走这里，
 * 与游戏图集共用 heroFrames 的同一条绘制路径，所见即游戏内所跑。
 */

let scratch = null;

/** 单帧先画到 48×64 的中转画布，再整数倍放大贴到目标画布。 */
function scratchCanvas() {
  if (!scratch) {
    scratch = document.createElement('canvas');
    scratch.width = HERO_CELL.width;
    scratch.height = HERO_CELL.height;
  }
  const context = scratch.getContext('2d');
  context.clearRect(0, 0, scratch.width, scratch.height);
  return scratch;
}

export function frameKeys(spec) {
  return heroFrameList({ id: spec.id, name: spec.name, colors: spec.colors, spec }).map(frame => frame.key);
}

/** 把单帧画进目标画布的指定格子里，scale 为整数倍放大。 */
export function paintFrame(target, spec, key, { x = 0, y = 0, scale = 3 } = {}) {
  const context = target.getContext('2d');
  if (!context) return false;
  const frames = heroFrameList({ id: spec.id, name: spec.name, colors: spec.colors, spec });
  const frame = frames.find(item => item.key === key) ?? frames[0];
  if (!frame) return false;
  const source = scratchCanvas();
  drawHeroFrame(new Painter(source.getContext('2d')), frame);
  context.imageSmoothingEnabled = false;
  context.drawImage(source, 0, 0, HERO_CELL.width, HERO_CELL.height, x, y, HERO_CELL.width * scale, HERO_CELL.height * scale);
  return true;
}

/** 逐帧网格：一次画出全部 40 帧，用于核对四方向与动作过渡。 */
export function paintFrameGrid(canvas, spec, { keys = null, columns = 8, scale = 2, gap = 1 } = {}) {
  const list = keys ?? frameKeys(spec);
  const rows = Math.ceil(list.length / columns);
  const cellW = HERO_CELL.width * scale + gap;
  const cellH = HERO_CELL.height * scale + gap;
  canvas.width = cellW * columns;
  canvas.height = cellH * rows;
  const context = canvas.getContext('2d');
  if (!context) return 0;
  context.clearRect(0, 0, canvas.width, canvas.height);
  list.forEach((key, index) => {
    paintFrame(canvas, spec, key, { x: (index % columns) * cellW, y: Math.floor(index / columns) * cellH, scale });
  });
  return list.length;
}
