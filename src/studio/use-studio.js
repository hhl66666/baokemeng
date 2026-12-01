import { computed, onScopeDispose, ref } from 'vue';
import { CHARACTERS } from '../data/characters.js';
import { MAPS } from '../data/maps.js';
import {
  COLOR_KEYS, SPEC_RANGES, applyTweaks, diffSpec, nudgeSpec, resolvePalette, resolveSpec,
} from '../data/specs/character.js';
import { specFromImage } from '../data/specs/fromImage.js';

/**
 * 工坊状态与本地桥的对接。
 *
 * 页面只负责「参考图 + 一句话指令 + 即时预览」，真正读图判形的工作交给 IDE 里的 agent：
 * 指令写进 studio/tasks，agent 回写 studio/results 的新 spec 版本，页面轮询到就换装。
 * 桥不在（构建产物 / 未起 dev server）时全部退化为本地草稿，不丢工作。
 */

const API = '/__studio';
const SESSION_KEY = 'baokemeng.studio.session.v1';
const POLL_MS = 1500;
const MAX_UPLOAD_EDGE = 640;
const ANALYZE_WIDTH = 48;

export const QUICK_CHIPS = [
  { label: '头发再长一点', path: 'hair.length', delta: 1 },
  { label: '头发收短', path: 'hair.length', delta: -1 },
  { label: '腿再长一点', path: 'body.legs', delta: 1 },
  { label: '腿收短', path: 'body.legs', delta: -1 },
  { label: '头大一点', path: 'body.head', delta: 1 },
  { label: '头小一点', path: 'body.head', delta: -1 },
  { label: '肩宽一点', path: 'body.shoulder', delta: 1 },
  { label: '身子加长', path: 'body.torso', delta: 1 },
  { label: '衣摆加长', path: 'outfit.hem', delta: 1 },
  { label: '腮红更明显', path: 'face.blush', delta: 1 },
  { label: '去掉腮红', path: 'face.blush', delta: -2 },
  { label: '发量更蓬', path: 'hair.volume', delta: 1 },
];

export const LOOK_PRESETS = [
  { label: '侧马尾', tweaks: [{ path: 'hair.style', value: 'ponytail-side' }, { path: 'hair.bangs', value: 'side' }] },
  { label: '高马尾', tweaks: [{ path: 'hair.style', value: 'ponytail-high' }, { path: 'hair.bangs', value: 'straight' }] },
  { label: '双马尾', tweaks: [{ path: 'hair.style', value: 'twin-tails' }, { path: 'hair.length', value: 2 }] },
  { label: '长直发', tweaks: [{ path: 'hair.style', value: 'long-loose' }, { path: 'hair.length', value: 3 }] },
  { label: '短发', tweaks: [{ path: 'hair.style', value: 'short' }, { path: 'hair.length', value: 0 }] },
  { label: '丸子头', tweaks: [{ path: 'hair.style', value: 'bun' }, { path: 'hair.accessory', value: 'ribbon' }] },
  { label: '围裙工装', tweaks: [{ path: 'outfit.top', value: 'apron' }, { path: 'outfit.legs', value: 'pants' }, { path: 'tool.kind', value: 'pitcher' }] },
  { label: '武者红衣', tweaks: [{ path: 'theme', value: 'warrior' }, { path: 'outfit.top', value: 'vest' }, { path: 'tool.kind', value: 'ring' }] },
];

function fileToDataUrl(file) {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(reader.error ?? new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((done, fail) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => fail(new Error('图片解码失败，换一张 png/jpg 试试'));
    img.src = src;
  });
}

function paintTo(img, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * 一次解码，三份产出：给 agent 看的压缩参考图、缩略图、供特征提取的小尺寸 RGBA。
 * 参考图统一压到 640 长边，既够 agent 读形，也不会把任务文件塞爆。
 */
export async function prepareImage(file) {
  const raw = await fileToDataUrl(file);
  const img = await loadImage(raw);
  const scale = Math.min(1, MAX_UPLOAD_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const main = paintTo(img, width, height);
  const analyzeWidth = ANALYZE_WIDTH;
  const analyzeHeight = Math.max(16, Math.min(96, Math.round(analyzeWidth * height / width)));
  const small = paintTo(img, analyzeWidth, analyzeHeight);
  return {
    name: file.name ?? '参考图',
    dataUrl: main.toDataURL('image/png'),
    thumb: paintTo(img, Math.round(width / 2), Math.round(height / 2)).toDataURL('image/jpeg', 0.72),
    image: small.getContext('2d').getImageData(0, 0, analyzeWidth, analyzeHeight),
    width,
    height,
  };
}

export function readSession() {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null');
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export function writeSession(value) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** 从任务里派生的会话消息：用户指令 + agent 版本 + 系统提示，按时间排序。 */
export function buildLog(task, results) {
  const messages = [];
  for (const note of task?.notes ?? []) messages.push({ kind: 'user', text: note.text, at: note.at });
  for (const result of results ?? []) {
    messages.push({
      kind: result.author === 'studio' ? 'sys' : 'agent',
      text: result.summary || `${result.author} 更新到 v${result.version}`,
      at: result.at,
      version: result.version,
      diff: result.diff ?? [],
    });
  }
  return messages.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

export function diffLines(diff, limit = 6) {
  return (diff ?? []).slice(0, limit).map(item => `${item.path}: ${item.from} → ${item.to}`);
}

export function useStudio() {
  const online = ref(false);
  const busy = ref(false);
  const notice = ref(null);
  const tasks = ref([]);
  const results = ref({});
  const published = ref([]);
  const activeId = ref(null);
  const spec = ref(resolveSpec({ id: 'studio-draft', name: '未命名伙伴' }));
  const features = ref(null);
  const reference = ref(null);
  const draftNote = ref('');
  const autoApply = ref(true);
  const appliedVersion = ref(0);
  const history = ref([]);
  const cursor = ref(-1);
  const mapId = ref('morning');

  const session = readSession();
  if (session?.spec) spec.value = resolveSpec(session.spec);
  if (session?.reference) reference.value = session.reference;
  if (session?.activeId) activeId.value = session.activeId;
  if (session?.mapId && MAPS[session.mapId]) mapId.value = session.mapId;
  if (session?.autoApply !== undefined) autoApply.value = Boolean(session.autoApply);
  history.value = [spec.value];
  cursor.value = 0;

  const activeTask = computed(() => tasks.value.find(task => task.id === activeId.value) ?? null);
  const activeResults = computed(() => results.value[activeId.value] ?? []);
  const log = computed(() => buildLog(activeTask.value, activeResults.value));
  const palette = computed(() => resolvePalette(spec.value));
  const canUndo = computed(() => cursor.value > 0);
  const canRedo = computed(() => cursor.value < history.value.length - 1);
  const dirty = computed(() => {
    const task = activeTask.value;
    return !task || diffSpec(task.spec ?? {}, spec.value).length > 0;
  });

  function notify(text, kind = 'info') {
    notice.value = { text, kind, at: Date.now() };
    clearTimeout(notify.timer);
    notify.timer = setTimeout(() => { notice.value = null; }, 4200);
  }

  async function call(path, { method = 'GET', body } = {}) {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error ?? `${method} ${path} 失败（${response.status}）`);
    return data;
  }

  function persist() {
    writeSession({
      activeId: activeId.value,
      spec: spec.value,
      reference: reference.value?.thumb ? { name: reference.value.name, thumb: reference.value.thumb, path: reference.value.path } : null,
      mapId: mapId.value,
      autoApply: autoApply.value,
    });
  }

  /** 唯一的 spec 入口：记录历史、持久化，顺便把当前版本快照给后续指令用。 */
  function setSpec(next, { push = true } = {}) {
    const resolved = resolveSpec(next);
    if (push) {
      if (diffSpec(spec.value, resolved).length) {
        history.value = [...history.value.slice(0, cursor.value + 1), resolved];
        cursor.value = history.value.length - 1;
      }
    }
    spec.value = resolved;
    persist();
    return resolved;
  }

  function applyChip(chip) {
    setSpec(chip.delta !== undefined ? nudgeSpec(spec.value, chip.path, chip.delta) : applyTweaks(spec.value, [{ path: chip.path, value: chip.value }]));
  }

  function applyPatch(tweaks) {
    setSpec(applyTweaks(spec.value, tweaks));
  }

  function applyPreset(preset) {
    setSpec(applyTweaks(spec.value, preset.tweaks));
    sendNote(`应用造型预设「${preset.label}」`, { silent: true }).catch(() => {});
  }

  function undo() {
    if (!canUndo.value) return;
    cursor.value -= 1;
    spec.value = history.value[cursor.value];
    persist();
  }

  function redo() {
    if (!canRedo.value) return;
    cursor.value += 1;
    spec.value = history.value[cursor.value];
    persist();
  }

  function loadBase(characterId) {
    const base = CHARACTERS[characterId];
    if (!base) return;
    setSpec(resolveSpec({ ...base, spec: base.spec, colors: base.colors }));
    notify(`已载入 ${base.name} 的造型作为底子`);
  }

  function setImage(prepared) {
    features.value = null;
    reference.value = { name: prepared.name, thumb: prepared.thumb ?? prepared.dataUrl, path: prepared.path ?? null };
    if (prepared.features) features.value = prepared.features;
    persist();
  }

  /** 上传参考图：本地先出统计初稿，同时把图与指令交给 agent 复核。 */
  async function uploadImage(file, { title } = {}) {
    busy.value = true;
    try {
      const prepared = await prepareImage(file);
      const name = title?.trim() || prepared.name.replace(/\.[^.]+$/, '') || '未命名伙伴';
      const guess = specFromImage(prepared.image, {
        base: spec.value,
        id: activeTask.value?.spec?.id ?? slug(name),
        name,
      });
      features.value = guess.features;
      reference.value = { name: prepared.name, thumb: prepared.thumb, path: null, dataUrl: prepared.dataUrl };
      setSpec(guess.spec);
      const created = await call('/task', {
        method: 'POST',
        body: { id: activeId.value, title: activeTask.value?.title ?? name, image: prepared.dataUrl, spec: guess.spec, note: `上传参考图《${prepared.name}》，请按图校正发型、服装与配色` },
      }).catch(error => {
        notify(`本地初稿已生成，但未写入任务：${error.message}`, 'error');
        return null;
      });
      if (created?.id) {
        activeId.value = created.id;
        reference.value.path = created.image ?? reference.value.path;
        appliedVersion.value = 0;
        notify('参考图与首版初稿已写入任务，在 IDE 里让 agent 读图微调即可');
      }
      await refresh();
      persist();
      return guess;
    } finally {
      busy.value = false;
    }
  }

  async function sendNote(text, { silent = false } = {}) {
    const body = String(text ?? draftNote.value ?? '').trim();
    if (!body) return null;
    if (!silent) draftNote.value = '';
    if (!activeId.value) await createTask({ title: spec.value.name }).catch(() => {});
    const payload = { id: activeId.value, text: body, spec: spec.value };
    try {
      const task = await call('/note', { method: 'POST', body: payload });
      if (task?.id) {
        activeId.value = task.id;
        tasks.value = [task, ...tasks.value.filter(item => item.id !== task.id)];
        notify(`指令已写进任务 ${task.id}，在 IDE 里让 agent 接手即可`);
      }
      return task;
    } catch (error) {
      notify(`指令暂存在页面：${error.message}`, 'error');
      localNote(body);
      return null;
    }
  }

  /** 桥不在时的兜底：把指令与结果留在本地会话，至少不丢工作。 */
  const localTasks = ref([]);
  function localNote(text) {
    const id = activeId.value ?? 'local';
    const task = localTasks.value.find(item => item.id === id) ?? { id, title: spec.value.name, notes: [], spec: spec.value, status: 'local' };
    task.notes = [...task.notes, { at: new Date().toISOString(), text, spec: spec.value }];
    task.spec = spec.value;
    localTasks.value = [task, ...localTasks.value.filter(item => item.id !== id)];
    tasks.value = [...localTasks.value, ...tasks.value];
  }

  async function createTask({ title = spec.value.name || '未命名角色' } = {}) {
    busy.value = true;
    try {
      const task = await call('/task', { method: 'POST', body: { title, spec: spec.value, image: reference.value?.dataUrl } });
      activeId.value = task.id;
      appliedVersion.value = 0;
      await refresh();
      persist();
      notify(`已创建任务 ${task.id}`);
      return task;
    } catch (error) {
      localNote(`新建任务（本地）：${error.message}`);
      notify('未连上工坊桥，已改为本地草稿任务', 'error');
      return null;
    } finally {
      busy.value = false;
    }
  }

  async function saveVersion({ summary = '', author = 'studio' } = {}) {
    if (!activeId.value) await createTask();
    try {
      const result = await call('/result', { method: 'POST', body: { id: activeId.value, spec: spec.value, author, summary } });
      appliedVersion.value = result.version;
      await refresh();
      notify(`已存为 v${result.version}`);
      return result;
    } catch (error) {
      notify(`存版本失败：${error.message}`, 'error');
      return null;
    }
  }

  async function useVersion(version) {
    const result = activeResults.value.find(item => item.version === version);
    if (!result) return;
    setSpec(result.spec);
    notify(`已回到 v${result.version}`);
  }

  async function publish() {
    try {
      const entry = await call('/publish', { method: 'POST', body: { spec: spec.value, taskId: activeId.value, version: appliedVersion.value || null } });
      await refresh();
      notify(`已发布 ${entry.id}，回游戏大厅即可选用`);
      return entry;
    } catch (error) {
      notify(`发布失败：${error.message}`, 'error');
      return null;
    }
  }

  async function unpublish(id) {
    try {
      await call('/unpublish', { method: 'POST', body: { id } });
      await refresh();
      notify(`已下架 ${id}`);
    } catch (error) {
      notify(`下架失败：${error.message}`, 'error');
    }
  }

  async function selectTask(id) {
    activeId.value = id;
    appliedVersion.value = activeResults.value.length ? activeResults.value.at(-1).version : 0;
    const task = tasks.value.find(item => item.id === id);
    if (task?.spec) spec.value = resolveSpec(task.spec);
    if (task?.image) await loadTaskImage(task);
    persist();
  }

  async function loadTaskImage(task) {
    const url = `${API}/image?path=${encodeURIComponent(task.image)}`;
    const img = await loadImage(url).catch(() => null);
    if (!img) {
      reference.value = { name: task.image, thumb: null, path: task.image };
      return;
    }
    const canvas = paintTo(img, ANALYZE_WIDTH, Math.max(16, Math.round(ANALYZE_WIDTH * img.naturalHeight / img.naturalWidth)));
    const { features: found } = specFromImage(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), { base: task.spec ?? spec.value });
    features.value = found;
    reference.value = { name: task.image, thumb: url, path: task.image };
  }

  /** 轮询：桥断了也能继续工作，只是不再自动接收 agent 的新版本。 */
  async function refresh() {
    try {
      const state = await call('/state');
      online.value = true;
      tasks.value = [...(state.tasks ?? []), ...localTasks.value.filter(item => !state.tasks?.some(task => task.id === item.id))];
      results.value = state.results ?? {};
      published.value = state.published ?? [];
      if (!activeId.value && state.tasks?.length) activeId.value = state.tasks[0].id;
      syncLatest();
    } catch (error) {
      if (online.value) notify('与工坊桥的连接断了，页面仍是本地草稿模式', 'error');
      online.value = false;
      tasks.value = localTasks.value;
    }
  }

  function syncLatest() {
    const list = activeResults.value;
    const latest = list.at(-1);
    if (!latest || latest.version === appliedVersion.value) return;
    appliedVersion.value = latest.version;
    if (autoApply.value) {
      setSpec(latest.spec);
      notify(`agent 交回 v${latest.version}${latest.summary ? ` · ${latest.summary}` : ''}，已自动应用`);
    } else {
      notify(`agent 交回 v${latest.version}，点应用查看`);
    }
  }

  const timer = setInterval(refresh, POLL_MS);
  refresh();
  onScopeDispose(() => clearInterval(timer));

  return {
    API, online, busy, notice, tasks, results, published, activeId, activeTask, activeResults, log,
    spec, palette, features, reference, draftNote, autoApply, appliedVersion, mapId,
    canUndo, canRedo, dirty, ranges: SPEC_RANGES, colorKeys: COLOR_KEYS,
    quickChips: QUICK_CHIPS, lookPresets: LOOK_PRESETS, bases: Object.values(CHARACTERS), maps: Object.values(MAPS),
    refresh, call, setSpec, applyChip, applyPatch, applyPreset, undo, redo, loadBase,
    uploadImage, sendNote, createTask, saveVersion, useVersion, publish, unpublish, selectTask, notify,
  };
}

function slug(text) {
  return String(text ?? '').trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-+|-+$/g, '') || 'studio-draft';
}
