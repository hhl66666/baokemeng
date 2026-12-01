import { readFileSync, readdirSync } from 'node:fs';
import {
  listResults, listTasks, publishSpec, readPublished, readTask, studioState, unpublishSpec, writeResult,
} from './studio-store.mjs';
import { resolveSpec, diffSpec, validateSpec } from '../src/data/specs/character.js';

/**
 * 工坊命令行，给 IDE 里的 agent 用：
 *   node scripts/studio-spec.mjs list
 *   node scripts/studio-spec.mjs show <taskId>
 *   node scripts/studio-spec.mjs check --spec=<file|->
 *   node scripts/studio-spec.mjs save <taskId> --spec=<file|-> [--summary=...] [--force]
 *   node scripts/studio-spec.mjs publish --spec=<file> [--task=<id>]
 *   node scripts/studio-spec.mjs unpublish <characterId>
 *   node scripts/studio-spec.mjs published
 */

const [command = 'help', ...rest] = process.argv.slice(2);
const flags = {};
const positional = [];
for (const item of rest) {
  if (item.startsWith('--')) {
    const [key, value] = item.slice(2).split('=');
    flags[key] = value ?? true;
  } else positional.push(item);
}

function fail(message) {
  console.error(`错误：${message}`);
  process.exit(1);
}

function readSpecArgument(spec) {
  if (!spec) fail('缺少 --spec=<文件>，或用 --spec=- 从标准输入读取');
  let text;
  try {
    text = spec === '-' ? readFileSync(0, 'utf8') : readFileSync(spec, 'utf8');
  } catch (error) {
    return fail(`读不到 spec ${spec}：${error.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return fail(`spec 不是合法 JSON：${error.message}`);
  }
  return parsed.spec ? parsed.spec : parsed;
}

function taskSummary(task) {
  const notes = task.notes ?? [];
  const last = notes.at(-1);
  return `- ${task.id} · ${task.status ?? 'draft'} · 《${task.title}》 · 指令 ${notes.length} 条 · 图 ${task.image ?? '无'}`
    + (last ? `\n    最新指令：${last.text}` : '')
    + (task.image ? `\n    参考图：${task.image}` : '');
}

const SKILL_IDS = readdirSync(new URL('../src/data/skills', import.meta.url))
  .filter(file => file.endsWith('.js'))
  .map(file => file.replace(/\.js$/, ''));

/**
 * 回写前把拼错枚举、越界数字、非法配色报出来：resolveSpec 对这些是静默兜底，
 * 不检查就会以为「已经改了」，实际角色纹丝不动。
 */
function reportSpec(spec) {
  const { ok, errors, warnings } = validateSpec(spec);
  for (const item of errors) console.log(`  ✗ ${item.path}=${describe(item.value)} ${item.reason}${list(item.allowed)}`);
  for (const item of warnings) console.log(`  ! ${item.path}=${describe(item.value)} ${item.reason}${list(item.allowed)}`);
  const id = spec.id ?? spec.spec?.id;
  if (typeof id === 'string' && !/^[a-z0-9\u4e00-\u9fa5][a-z0-9._\-\u4e00-\u9fa5]*$/.test(id)) {
    console.log(`  ! id=${describe(id)} 建议用小写字母/数字/连字符，方便文件名与存档`);
  }
  if (spec.startingSkill && !SKILL_IDS.includes(spec.startingSkill)) {
    console.log(`  ! startingSkill=${describe(spec.startingSkill)} 不是已知技能（${SKILL_IDS.join('/')}），进游戏会没开局技能`);
  }
  return ok;
}

function describe(value) {
  return JSON.stringify(value) ?? 'undefined';
}

function list(allowed) {
  return allowed ? `，可选：${allowed.join('/')}` : '';
}

switch (command) {
  case 'list': {
    const tasks = listTasks();
    if (!tasks.length) console.log('studio/tasks 为空：先在工坊页面上传参考图并发送指令。');
    else for (const task of tasks) console.log(taskSummary(task));
    break;
  }
  case 'show': {
    const id = positional[0];
    const task = id ? readTask(id) : null;
    if (!task) fail(`未知任务 ${id ?? '(未指定)'}，可用：${listTasks().map(item => item.id).join(', ') || '（studio/tasks 为空）'}`);
    const results = listResults(task.id);
    console.log(JSON.stringify({
      task,
      results: results.map(item => ({ version: item.version, at: item.at, author: item.author, summary: item.summary, diff: item.diff })),
      latest: results.at(-1)?.spec ?? null,
    }, null, 2));
    break;
  }
  case 'check': {
    const spec = readSpecArgument(flags.spec ?? positional[0]);
    const ok = reportSpec(spec);
    console.log(ok ? 'spec 校验通过（警告不阻断回写）。' : 'spec 有硬错误，resolveSpec 会静默兜底，请先修正。');
    process.exitCode = ok ? 0 : 1;
    break;
  }
  case 'save': {
    const id = positional[0];
    const spec = readSpecArgument(flags.spec ?? positional[1]);
    if (!flags.force && !reportSpec(spec)) fail('spec 有硬错误，已拒绝回写；确认无误可加 --force');
    const result = writeResult(id, spec, { author: flags.author ?? 'agent', summary: flags.summary ?? '', tweaks: flags.tweaks?.split(',') ?? [] });
    console.log(`已写入 studio/results/${id}-v${result.version}.json（相对上一版 ${result.diff.length} 处变化）`);
    for (const change of result.diff.slice(0, 20)) console.log(`  ${change.path}: ${change.from} → ${change.to}`);
    console.log(`自检：node scripts/studio-render.mjs --spec=studio/results/${id}-v${result.version}.json --out=/tmp/${id}-v${result.version}.png`);
    break;
  }
  case 'publish': {
    const spec = readSpecArgument(flags.spec ?? positional[0]);
    if (!flags.force && !reportSpec(spec)) fail('spec 有硬错误，已拒绝发布；确认无误可加 --force');
    const entry = publishSpec(spec, { taskId: flags.task ?? null, version: flags.version ? Number(flags.version) : null });
    console.log(`已发布角色 ${entry.id}《${entry.name}》，大厅与图鉴立即可选（Vite 会自动热更新）。`);
    break;
  }
  case 'unpublish': {
    const id = positional[0];
    unpublishSpec(id);
    console.log(`已下架 ${id}。`);
    break;
  }
  case 'published': {
    const entries = Object.values(readPublished());
    if (!entries.length) console.log('尚未发布任何工坊角色。');
    for (const entry of entries) console.log(`- ${entry.id} · ${entry.name} · ${entry.publishedAt} · 任务 ${entry.taskId ?? '-'}`);
    break;
  }
  case 'state': {
    console.log(JSON.stringify(studioState(), null, 2));
    break;
  }
  case 'diff': {
    const [a, b] = positional;
    console.log(JSON.stringify(diffSpec(resolveSpec(JSON.parse(readFileSync(a, 'utf8'))), resolveSpec(JSON.parse(readFileSync(b, 'utf8')))), null, 2));
    break;
  }
  default:
    console.log('用法: node scripts/studio-spec.mjs <list|show|check|save|publish|unpublish|published|state|diff> [参数]');
    console.log('  list                         列出待处理任务与最新指令');
    console.log('  show <taskId>                查看任务、历次结果与最新 spec');
    console.log('  check --spec=<file|->        只校验 spec，不写盘（拼错枚举/越界/非法颜色）');
    console.log('  save <taskId> --spec=<file|-> [--summary=...] [--force]  写入新版本 spec');
    console.log('  publish --spec=<file> [--task=<id>]             发布到游戏角色表');
    console.log('  unpublish <characterId>      从角色表下架');
    console.log('  published                    列出已发布角色');
}
