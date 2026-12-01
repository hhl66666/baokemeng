import { readFileSync, writeFileSync } from 'node:fs';
import { CHARACTERS } from '../src/data/characters.js';
import { readTask } from './studio-store.mjs';
import { HERO_CELL, drawHeroFrame, heroFrameList } from '../src/world/pixel/heroFrames.js';
import { Painter, makeRectSink } from '../src/world/pixel/paint.js';
import { resolveSpec } from '../src/data/specs/character.js';
import { rasterizeRects, writePng } from './png.mjs';

const GUTTER = 2;

function args() {
  const out = {};
  for (const item of process.argv.slice(2)) {
    const [key, value] = item.replace(/^--/, '').split('=');
    out[key] = value ?? true;
  }
  return out;
}

/**
 * 不建 Three.js 场景、不开浏览器，直接把 spec 的像素帧栅格化成 PNG。
 * 用于 agent 产出 spec 后自检，也用于回归对比。
 */
function render(keys, spec, { scale, columns, background }) {
  const frames = heroFrameList({ id: spec.id, colors: {} }, {}).map(frame => ({ ...frame, spec }));
  const picked = keys.map(key => frames.find(frame => frame.key === key)).filter(Boolean);
  if (!picked.length) throw new Error('没有匹配的帧');
  const rows = Math.ceil(picked.length / columns);
  const width = GUTTER + columns * (HERO_CELL.width + GUTTER);
  const height = GUTTER + rows * (HERO_CELL.height + GUTTER);
  const sink = makeRectSink();
  const painter = new Painter(sink);
  painter.width = width;
  picked.forEach((frame, index) => {
    const x = GUTTER + (index % columns) * (HERO_CELL.width + GUTTER);
    const y = GUTTER + Math.floor(index / columns) * (HERO_CELL.height + GUTTER);
    drawHeroFrame(painter.translated(x, y), frame, HERO_CELL.width, HERO_CELL.height);
  });
  return rasterizeRects({ width, height, rects: sink.rects, scale, background });
}

const PRESETS = {
  pose: ['down:idle:0', 'right:idle:0', 'up:idle:0', 'down:walk:1', 'down:attack:1', 'down:attack:2'],
  sheet: heroFrameList({ id: 'probe', colors: {} }, {}).map(frame => frame.key),
  front: ['down:idle:0', 'down:idle:1', 'down:walk:0', 'down:walk:2', 'down:attack:0', 'down:attack:3'],
};

const options = args();
if (options.help || (!options.character && !options.spec)) {
  console.log('用法: node scripts/studio-render.mjs --character=xiaoman|--spec=studio/results/a.json [--pose=pose|sheet|front] [--columns=8] [--scale=6] [--out=/tmp/role.png] [--bg=#f4efe4]');
  console.log(`可用角色: ${Object.keys(CHARACTERS).join(', ')}`);
  process.exit(options.help ? 0 : 1);
}
const record = options.spec
  ? JSON.parse(readFileSync(new URL(options.spec, `file://${process.cwd()}/`), 'utf8'))
  : CHARACTERS[options.character];
// 工坊结果文件是 { taskId, version, spec } 包装，直读会丢 name/id；身份回落到任务标题。
const source = record.spec ?? record;
if (record.spec && record.taskId) {
  const task = readTask(record.taskId);
  if (task?.title && (!source.name || source.name === '未命名角色')) source.name = task.title;
}
const spec = resolveSpec({ ...source, id: source.id ?? options.character ?? 'studio' });
const keys = PRESETS[options.pose ?? 'pose'];
const image = render(keys, spec, {
  scale: Number(options.scale ?? 6),
  columns: Number(options.columns ?? keys.length),
  background: options.bg ?? '#f4efe4',
});
const out = options.out ?? `/tmp/baokemeng-${spec.id}-${options.pose ?? 'pose'}.png`;
writePng(out, image);
const sidecar = out.replace(/\.png$/, '.spec.json');
if (options.spec && new URL(options.spec, `file://${process.cwd()}/`).pathname !== sidecar) {
  writeFileSync(sidecar, JSON.stringify(spec, null, 2));
}
if (options.print) console.log(JSON.stringify(spec, null, 2));
console.log(`${out} · ${keys.length} 帧 · ${image.width}×${image.height} · ${spec.id} ${spec.name ?? ''}`);
