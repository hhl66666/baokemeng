import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import {
  BASE_SPEC, HAIR_STYLES, SPEC_RANGES, applyTweaks, diffSpec, nudgeSpec, resolvePalette, resolveSpec, specSignature, validateSpec,
} from '../src/data/specs/character.js';
import { extractFeatures, specFromImage } from '../src/data/specs/fromImage.js';
import { drawHeroFrame, heroFrameList } from '../src/world/pixel/heroFrames.js';
import { Painter, makeRectSink } from '../src/world/pixel/paint.js';
import { CHARACTERS } from '../src/data/characters.js';
import { studioBridge } from '../scripts/studio-bridge.mjs';
import {
  PUBLISHED_FILE, TASKS, RESULTS, UPLOADS, appendNote, createTask, listResults,
  publishSpec, readPublished, readTask, unpublishSpec, writeResult,
} from '../scripts/studio-store.mjs';

const PUBLISHED_SOURCE = readFileSync(PUBLISHED_FILE, 'utf8');
const created = [];

function cleanup() {
  for (const id of created.splice(0)) {
    rmSync(`${TASKS}/${id}.json`, { force: true });
    for (const dir of [UPLOADS, RESULTS]) {
      if (!existsSync(dir)) continue;
      // 上传图扩展名随 mime 变，results 按 -vN 递增，统一用前缀匹配清理。
      for (const file of readdirSync(dir)) {
        if (file === `${id}.png` || file.startsWith(`${id}-v`)) rmSync(`${dir}/${file}`, { force: true });
      }
    }
  }
  writeFileSync(PUBLISHED_FILE, PUBLISHED_SOURCE);
}
test.after(cleanup);

function pixels(draw = () => {}) {
  const sink = makeRectSink();
  const painter = new Painter(sink);
  draw(painter);
  return sink.rects;
}

/** 手工拼一张 RGBA 图：背景可选（透明剪影 / 实色底），形状是一个头 + 身体的人形。 */
function syntheticImage({ background = null, shape = 'figure' } = {}) {
  const width = 48, height = 64;
  const data = new Uint8ClampedArray(width * height * 4);
  const paint = (x0, x1, y0, y1, rgb, alpha = 255) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * width + x) * 4;
        data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = alpha;
      }
    }
  };
  if (background) {
    const rgb = [0, 2, 4].map(offset => Number.parseInt(background.slice(1 + offset, 3 + offset), 16));
    paint(0, width, 0, height, rgb);
  }
  if (shape === 'figure') {
    paint(16, 32, 8, 28, [90, 60, 40]);
    paint(18, 30, 28, 56, [200, 90, 80]);
  }
  return { width, height, data };
}

test('spec resolution clamps numeric ranges and rejects unknown enum values', () => {
  const spec = resolveSpec({ id: 'draft', hair: { style: 'mohawk', length: 99 }, body: { legs: -50 }, outfit: { top: 'tuxedo' } });
  assert.equal(spec.hair.style, BASE_SPEC.hair.style, 'unknown style falls back');
  assert.equal(spec.hair.length, SPEC_RANGES['hair.length'][1]);
  assert.equal(spec.body.legs, SPEC_RANGES['body.legs'][0]);
  assert.equal(spec.outfit.top, BASE_SPEC.outfit.top);
  assert.equal(spec.version, 1);
});

test('legacy characters keep their silhouettes through preset mapping', () => {
  const xiaolong = resolveSpec(CHARACTERS.xiaolong);
  assert.equal(xiaolong.theme, 'warrior');
  assert.equal(xiaolong.hair.style, 'ponytail-high');
  assert.equal(xiaolong.outfit.top, 'vest');
  assert.equal(xiaolong.tool.kind, 'ring');
  const xiaoman = resolveSpec(CHARACTERS.xiaoman);
  assert.equal(xiaoman.hair.style, 'bob');
  assert.equal(xiaoman.outfit.top, 'apron');
  assert.equal(xiaoman.tool.kind, 'pitcher');
});

test('tweaks patch single paths and colours can return to the theme fallback', () => {
  const base = resolveSpec({ id: 'draft' });
  const patched = applyTweaks(base, [
    { path: 'hair.style', value: 'twin-tails' },
    { path: 'colors.apron', value: '#FF0000' },
    { path: 'theme', value: 'warrior' },
    { path: 'body.arms', value: 4 },
    { path: 'colors.unknownKey', value: '#123456' },
  ]);
  assert.equal(patched.hair.style, 'twin-tails');
  assert.equal(patched.colors.apron, '#ff0000');
  assert.equal(patched.theme, 'warrior');
  assert.equal(patched.body.legs, base.body.legs, 'unknown paths are dropped');
  assert.equal('unknownKey' in patched.colors, false);
  const cleared = applyTweaks(patched, [{ path: 'colors.apron', value: null }]);
  assert.equal(cleared.colors.apron, undefined);
  assert.equal(resolvePalette(cleared).apron, resolvePalette({ theme: 'warrior', colors: {} }).apron);
});

test('nudges stop at the declared range and diffs report every change', () => {
  let spec = resolveSpec({ id: 'draft' });
  for (let i = 0; i < 8; i++) spec = nudgeSpec(spec, 'hair.length', 1);
  assert.equal(spec.hair.length, SPEC_RANGES['hair.length'][1]);
  const diff = diffSpec(resolveSpec({ id: 'draft' }), spec);
  assert.deepEqual(diff.map(item => item.path), ['hair.length']);
  assert.equal(diff[0].from, 1);
});

test('spec signature distinguishes palette edits from shape edits', () => {
  const base = resolveSpec({ id: 'draft' });
  const recolored = applyTweaks(base, [{ path: 'colors.hair', value: '#123456' }]);
  const reshaped = applyTweaks(base, [{ path: 'hair.style', value: 'bun' }]);
  assert.notEqual(specSignature(base), specSignature(recolored));
  assert.notEqual(specSignature(base), specSignature(reshaped));
  assert.equal(specSignature(base), specSignature(resolveSpec(base)));
});

test('validation surfaces the mistakes that resolveSpec swallows silently', () => {
  const good = validateSpec({ id: 'ok', hair: { style: 'bun' }, colors: { hair: '#123456' }, tool: { kind: 'cup' } });
  assert.equal(good.ok, true);
  assert.deepEqual(good.errors, []);
  assert.deepEqual(good.warnings, []);

  const bad = validateSpec({
    id: 'Bad Id', hair: { style: 'twintails', length: 9 }, colors: { haii: '#fff' },
    tool: { kind: 'sword', metal: 'gold' }, face: { eyes: 3 }, outfit: { pocket: 'yes' }, theme: 'neon',
  });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.errors.map(item => item.path).sort(), [
    'colors.haii', 'face.eyes', 'hair.style', 'outfit.pocket', 'theme', 'tool.kind', 'tool.metal',
  ]);
  assert.deepEqual(bad.warnings.map(item => item.path), ['hair.length']);
  assert.equal(bad.errors.find(item => item.path === 'hair.style').allowed.length, HAIR_STYLES.length);
  assert.equal(bad.spec.hair.style, BASE_SPEC.hair.style, 'a broken spec still resolves to something renderable');
});

test('hero pixels follow the spec instead of the character id', () => {
  const spec = resolveSpec({ id: 'draft' });
  const twin = applyTweaks(spec, [{ path: 'hair.style', value: 'twin-tails' }]);
  const render = value => pixels(painter => {
    for (const frame of heroFrameList({ id: 'draft', colors: value.colors, spec: value })) drawHeroFrame(painter, frame);
  });
  const before = render(spec);
  const again = render(spec);
  const after = render(twin);
  assert.ok(before.length > 200, 'a full sheet paints plenty of blocks');
  assert.deepEqual(before.map(rect => `${rect.x},${rect.y},${rect.color}`), again.map(rect => `${rect.x},${rect.y},${rect.color}`));
  assert.notEqual(before.length, after.length);
});

test('image features treat a solid border as background', () => {
  const cutout = extractFeatures(syntheticImage());
  const white = extractFeatures(syntheticImage({ background: '#ffffff' }));
  assert.equal(cutout.background, null, 'transparent cutout has no background colour');
  assert.equal(white.background, '#ffffff');
  assert.ok(Math.abs(cutout.filled - white.filled) < 0.02, `filled ${cutout.filled} vs ${white.filled}`);
  assert.ok(cutout.filled > 0 && cutout.filled < 0.6, 'a figure should not fill the frame');
  assert.equal(cutout.grid.cols, 12);
  assert.equal(cutout.grid.rows, 16);
  assert.equal(cutout.grid.cells.length, 12 * 16);
  const top = cutout.palette[0];
  assert.match(top.color, /^#[0-9a-f]{6}$/);
  assert.ok(top.weight > 0 && top.weight <= 1);
  assert.ok(Number.isFinite(top.hsl.h) && Number.isFinite(top.hsl.s) && Number.isFinite(top.hsl.l));
  assert.ok(cutout.palette.every(item => item.color !== white.background), 'background is kept out of the palette ranking');
});

test('spec from image stays usable when nothing can be recognised', () => {
  const blank = { width: 6, height: 6, data: new Uint8ClampedArray(6 * 6 * 4).fill(255) };
  const { spec, features } = specFromImage(blank, { id: 'blank', name: '空白图' });
  assert.equal(Array.isArray(features.palette), true);
  assert.equal(spec.id, 'blank');
  assert.equal(spec.name, '空白图');
  assert.ok(['short', 'bob', 'ponytail-side', 'ponytail-high', 'twin-tails', 'long-loose', 'bun'].includes(spec.hair.style));
  const figure = specFromImage(syntheticImage(), { id: 'fig', name: '剪影' });
  assert.equal(figure.spec.colors.hair, '#5a3c28');
  assert.equal(figure.spec.hair.style, 'bob', 'a blocky head-only silhouette reads as bob');
});

test('studio store round-trips tasks, result versions and publishing', () => {
  const id = 'unit-studio-task';
  created.push(id);
  const task = createTask({ id, title: '单测角色', spec: { id: 'unit', name: '单测角色' } });
  assert.equal(task.spec.id, 'unit');
  assert.equal(readTask(id).notes.length, 0);
  assert.equal(readTask(id).status, 'draft');

  const twin = applyTweaks(task.spec, [{ path: 'hair.style', value: 'twin-tails' }]);
  const first = writeResult(id, twin, { author: 'agent', summary: '双马尾' });
  assert.equal(first.version, 1);
  assert.deepEqual(first.diff.map(item => item.path), ['hair.style']);
  assert.equal(first.diff[0].to, 'twin-tails');

  appendNote(id, '腿再短一点', first.spec);
  const second = writeResult(id, nudgeSpec(first.spec, 'body.legs', 1), { author: 'studio' });
  assert.equal(second.version, 2);
  assert.deepEqual(second.diff.map(item => item.path), ['body.legs']);
  assert.equal(listResults(id).length, 2);
  assert.equal(readTask(id).status, 'ready');
  assert.equal(readTask(id).notes.length, 1);

  const entry = publishSpec(second.spec, { taskId: id, version: second.version });
  assert.equal(entry.id, 'unit');
  assert.ok(entry.colors, 'published entry carries colors for the game registry');
  assert.equal(readPublished().unit.version, 2);
  unpublishSpec('unit');
  assert.equal(readPublished().unit, undefined);
});

test('writing a result for an unknown task keeps the requested id', () => {
  const id = 'unit-orphan-result';
  created.push(id);
  const result = writeResult(id, resolveSpec({ id: 'orphan', name: '无任务结果' }), { summary: '直接回写' });
  const task = readTask(id);
  assert.equal(task.id, id, 'auto-created task must reuse the id, otherwise results detaches');
  assert.equal(task.status, 'ready');
  assert.deepEqual(listResults(id).map(item => item.version), [result.version]);
  assert.equal(appendNote(id, '补一条指令').notes.length, 1);
});

function callBridge(handler, { method = 'GET', url, body, address = '127.0.0.1' }) {
  return new Promise(resolve => {
    const req = new PassThrough();
    req.method = method;
    req.url = url;
    req.socket = { remoteAddress: address };
    const res = {
      statusCode: 0,
      headers: null,
      writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
      end(chunk) { resolve({ status: this.statusCode, body: chunk ? JSON.parse(String(chunk)) : null }); },
    };
    handler(req, res, () => resolve({ status: 'next' }));
    if (body) req.end(JSON.stringify(body));
    else req.end();
  });
}

test('bridge exposes state and keeps loopback-only access', async t => {
  const plugin = studioBridge();
  plugin.configResolved();
  let handler = null;
  plugin.configureServer({ middlewares: { use: fn => { handler = fn; } } });
  assert.ok(handler, 'middleware registered');

  const state = await callBridge(handler, { url: '/__studio/state' });
  assert.equal(state.status, 200);
  assert.equal(state.body.specVersion, 1);

  const blocked = await callBridge(handler, { url: '/__studio/state', address: '10.0.0.8' });
  assert.equal(blocked.status, 403);

  const unknown = await callBridge(handler, { url: '/__studio/nope' });
  assert.equal(unknown.status, 404);

  const escaping = await callBridge(handler, { url: '/__studio/image?path=../../package.json' });
  assert.equal(escaping.status, 404, 'paths outside the workspace are refused');
});

test('bridge persists reference image, spec and note when reusing a task', async () => {
  const plugin = studioBridge();
  let handler = null;
  plugin.configureServer({ middlewares: { use: fn => { handler = fn; } } });

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
  const first = await callBridge(handler, {
    method: 'POST', url: '/__studio/task',
    body: { title: '桥接角色', spec: { id: 'bridge', name: '桥接角色' }, image: dataUrl, note: '先按图出初稿' },
  });
  assert.equal(first.status, 200);
  const taskId = first.body.id;
  created.push(taskId);
  assert.equal(first.body.image, `studio/uploads/${taskId}.png`);
  assert.equal(existsSync(`${UPLOADS}/${taskId}.png`), true);
  assert.equal(first.body.notes.length, 1);

  const reused = await callBridge(handler, {
    method: 'POST', url: '/__studio/task',
    body: { id: taskId, image: dataUrl, spec: { ...first.body.spec, hair: { ...first.body.spec.hair, style: 'bun' } }, note: '换成丸子头' },
  });
  assert.equal(reused.status, 200);
  assert.equal(reused.body.image, `studio/uploads/${taskId}.png`, 'image must survive a reused task');
  assert.equal(reused.body.hair ?? reused.body.spec.hair.style, 'bun');
  assert.deepEqual(reused.body.notes.map(note => note.text), ['先按图出初稿', '换成丸子头']);
  assert.equal(reused.body.status, 'awaiting-agent');

  const stored = JSON.parse(readFileSync(`${TASKS}/${taskId}.json`, 'utf8'));
  assert.equal(stored.image, `studio/uploads/${taskId}.png`);
  assert.equal(stored.spec.hair.style, 'bun');
});
