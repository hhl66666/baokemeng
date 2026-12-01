import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveSpec, diffSpec, SPEC_VERSION } from '../src/data/specs/character.js';

/**
 * 造物工坊工作区读写。页面（dev 中间件）与 CLI（agent 侧）共用这一份实现，
 * 保证任务、微调指令、生成结果、发布记录四份数据的格式完全一致。
 *
 * studio/
 *   uploads/<task>.<ext>   参考图原图
 *   tasks/<task>.json      任务：图片路径、当前 spec、历次微调指令
 *   results/<task>-vN.json agent 或算法产出的 spec 版本
 * src/data/characters/_studio.js  已发布角色（页面「发布到游戏」写入）
 */

const MARKER = 'src/data/characters/_studio.js';

/**
 * Vite 会把配置文件连同它的依赖打包到一个临时文件里，因此不能只信 import.meta.url；
 * 以「能否看到角色注册表」为准向上找仓库根，CLI 与 dev 中间件都能拿到同一个工作区。
 */
function findRoot() {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const start of [process.cwd(), resolve(here, '..')]) {
    let dir = resolve(start);
    for (let depth = 0; depth < 5; depth++) {
      if (existsSync(join(dir, MARKER))) return dir;
      const parent = resolve(dir, '..');
      if (parent === dir) break;
      dir = parent;
    }
  }
  return resolve(process.cwd());
}

export const ROOT = findRoot();
export const WORKSPACE = join(ROOT, 'studio');
export const UPLOADS = join(WORKSPACE, 'uploads');
export const TASKS = join(WORKSPACE, 'tasks');
export const RESULTS = join(WORKSPACE, 'results');
export const PUBLISHED_FILE = join(ROOT, MARKER);

const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

export function ensureWorkspace() {
  for (const dir of [WORKSPACE, UPLOADS, TASKS, RESULTS]) if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return WORKSPACE;
}

export function slugify(text, fallback = 'studio') {
  const slug = String(text ?? '').trim().toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || fallback;
}

export function newTaskId() {
  return `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 7)}`;
}

function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return { ...fallback, parseError: `${error.message}`, file };
  }
}

function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2));
  renameSync(temp, file);
}

/** dataURL 或 base64 字符串 → 落盘图片，返回相对仓库根的路径。 */
export function saveUpload(taskId, dataUrl) {
  const match = /^data:([^;,]+)?;?base64,(.*)$/.exec(String(dataUrl ?? ''));
  if (!match) throw new Error('参考图必须是 dataURL 或 base64');
  const mime = match[1] || 'image/png';
  const ext = Object.entries(IMAGE_TYPES).find(([, value]) => value === mime)?.[0] ?? 'png';
  const file = join(UPLOADS, `${taskId}.${ext}`);
  writeFileSync(file, Buffer.from(match[2], 'base64'));
  return file.slice(ROOT.length + 1);
}

export function createTask({ title = '未命名角色', image, spec, note, id = newTaskId(), mapId = 'morning' } = {}) {
  ensureWorkspace();
  const task = {
    id,
    version: SPEC_VERSION,
    title,
    mapId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    image: typeof image === 'string' && image.startsWith('data:') ? saveUpload(id, image) : (image ?? null),
    spec: resolveSpec({ ...(spec ?? {}), id: spec?.id ?? slugify(title, 'studio'), name: spec?.name ?? title }),
    notes: [],
    status: 'draft',
  };
  if (note) return appendNoteTo(task, note, task.spec);
  return writeTask(task);
}

function appendNoteTo(task, text, spec) {
  task.notes = [{ at: new Date().toISOString(), text: String(text).trim(), spec }];
  task.status = 'awaiting-agent';
  return writeTask(task);
}

export function taskFile(id) {
  return join(TASKS, `${id}.json`);
}

export function readTask(id) {
  return readJson(taskFile(id), null);
}

export function writeTask(task) {
  const next = { ...task, updatedAt: new Date().toISOString() };
  writeJsonAtomic(taskFile(next.id), next);
  return next;
}

/** 追加一条微调指令；同时快照当时的 spec，方便 agent 知道指令针对哪一版。 */
export function appendNote(id, text, spec) {
  // id 必须传下去：否则自动建出来的任务会拿到随机 id，结果版本就跟任务脱钩了。
  const task = readTask(id) ?? createTask({ id, title: id });
  const note = { at: new Date().toISOString(), text: String(text ?? '').trim(), spec: spec ? resolveSpec(spec) : task.spec };
  if (!note.text) return task;
  task.notes = [...(task.notes ?? []), note];
  if (spec) task.spec = note.spec;
  task.status = 'awaiting-agent';
  return writeTask(task);
}

export function updateSpec(id, spec, { status = 'draft' } = {}) {
  const task = readTask(id);
  if (!task) throw new Error(`未知任务 ${id}`);
  task.spec = resolveSpec({ ...(spec ?? {}), id: task.spec?.id ?? slugify(task.title, 'studio'), name: task.spec?.name ?? task.title });
  task.status = status;
  return writeTask(task);
}

export function listTasks() {
  ensureWorkspace();
  return readdirSync(TASKS)
    .filter(file => file.endsWith('.json'))
    .map(file => readJson(join(TASKS, file), null))
    .filter(Boolean)
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
}

export function resultFile(taskId, version) {
  return join(RESULTS, `${taskId}-v${version}.json`);
}

export function listResults(taskId) {
  ensureWorkspace();
  const prefix = `${taskId}-v`;
  return readdirSync(RESULTS)
    .filter(file => file.startsWith(prefix) && file.endsWith('.json'))
    .map(file => Number(basename(file).slice(prefix.length, -5)))
    .sort((a, b) => a - b)
    .map(version => readJson(resultFile(taskId, version), null))
    .filter(Boolean);
}

/** 写入一个新版本的结果，返回带 diff 的记录。 */
export function writeResult(taskId, spec, { author = 'agent', summary = '', tweaks = [] } = {}) {
  const task = readTask(taskId) ?? createTask({ id: taskId, title: taskId });
  const previous = task.spec ?? null;
  const next = resolveSpec({ ...spec, id: spec.id ?? task.spec?.id ?? slugify(task.title, 'studio') });
  const versions = listResults(taskId).map(item => item.version);
  const version = Math.max(0, ...versions) + 1;
  const result = {
    taskId,
    version,
    at: new Date().toISOString(),
    author,
    summary: summary || (previous ? `v${version} 微调` : `v${version} 初稿`),
    spec: next,
    diff: previous ? diffSpec(previous, next) : [],
  };
  writeJsonAtomic(resultFile(taskId, version), result);
  task.spec = next;
  task.status = 'ready';
  writeTask(task);
  return result;
}

function readJsonFile(file) {
  if (!existsSync(file)) return null;
  return readFileSync(file, 'utf8');
}

export function readPublished() {
  const file = readJsonFile(PUBLISHED_FILE);
  if (!file) return {};
  const match = /export const STUDIO_CHARACTERS = (\{[\s\S]*\n\});/.exec(file);
  if (!match) return {};
  try {
    return JSON.parse(match[1]);
  } catch {
    // 允许尾逗号：手改时很容易顺手留一个。
    try {
      return JSON.parse(match[1].replace(/,(\s*[}\]])/g, '$1'));
    } catch {
      throw new Error('src/data/characters/_studio.js 格式不符合约定，请检查是否被手改成非 JSON 字面量');
    }
  }
}

const PUBLISHED_HEADER = `/**
 * 造物工坊发布的角色 spec —— 由页面「发布到游戏」或 \`node scripts/studio-spec.mjs publish\` 写入。
 * 这里只允许是 JSON 字面量；下架请删除对应条目（或点页面里的下架），不要手改成其他格式。
 */`;

export function writePublished(map) {
  // 必须是严格 JSON 字面量（无尾逗号），否则 readPublished 读不回来。
  const entries = Object.entries(map ?? {}).map(([id, value]) => {
    const body = JSON.stringify(value, null, 4).split('\n').join('\n  ');
    return `  ${JSON.stringify(id)}: ${body}`;
  });
  const source = `${PUBLISHED_HEADER}\nexport const STUDIO_CHARACTERS = {${entries.length ? `\n${entries.join(',\n')}\n` : ''}};\n`;
  writeFileSync(PUBLISHED_FILE, source);
  return map;
}

export function publishSpec(spec, { taskId = null, version = null } = {}) {
  const resolved = resolveSpec(spec);
  const map = readPublished();
  const id = resolved.id;
  map[id] = {
    id,
    name: resolved.name,
    title: resolved.title,
    startingSkill: resolved.startingSkill,
    colors: resolved.colors,
    spec: resolved,
    publishedAt: new Date().toISOString(),
    taskId,
    version,
  };
  writePublished(map);
  return map[id];
}

export function unpublishSpec(id) {
  const map = readPublished();
  delete map[id];
  writePublished(map);
  return map;
}

/** 给页面与 CLI 用的单入口快照：一次请求拿到全部工坊状态。 */
export function studioState() {
  ensureWorkspace();
  const tasks = listTasks();
  const results = {};
  for (const task of tasks.slice(0, 12)) results[task.id] = listResults(task.id);
  return {
    root: WORKSPACE.slice(ROOT.length + 1),
    tasks,
    results,
    published: Object.values(readPublished()),
    specVersion: SPEC_VERSION,
  };
}
