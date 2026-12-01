import { createReadStream, existsSync } from 'node:fs';
import { extname, normalize, resolve, sep } from 'node:path';
import { ROOT, appendNote, createTask, ensureWorkspace, listResults, publishSpec, readPublished, readTask, saveUpload, studioState, unpublishSpec, updateSpec, writeResult, writeTask } from './studio-store.mjs';

/**
 * 造物工坊与 agent 之间的本地桥。
 *
 * 页面把「参考图 + 微调指令」写进 studio/tasks，agent（IDE 里的 /3d-map-and-character-generator）
 * 读图后把新的 spec 版本写进 studio/results，页面轮询到就立刻换装。
 * 只允许本机访问，只允许写工作区内的文件。
 */

const PREFIX = '/__studio';
const MAX_BODY = 24 * 1024 * 1024;
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const LOOPBACK = /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/;

function json(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((done, fail) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) {
        fail(new Error('请求体过大（>24MB），请先压缩参考图'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return done({});
      try {
        done(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        fail(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', fail);
  });
}

/** 只放行工作区内的相对路径，避免 ../ 逃逸。 */
function safeFile(relative) {
  const target = resolve(ROOT, normalize(String(relative ?? '')).replace(/^([/\\])+/, ''));
  const inside = [resolve(ROOT, 'studio'), resolve(ROOT, 'src/data/characters')].some(dir => target === dir || target.startsWith(dir + sep));
  return existsSync(target) && inside ? target : null;
}

async function route(req, res, url) {
  const path = url.pathname.slice(PREFIX.length) || '/';
  if (req.method === 'GET') {
    if (path === '/state') return json(res, 200, studioState());
    if (path === '/published') return json(res, 200, { published: Object.values(readPublished()) });
    if (path === '/task') {
      const id = url.searchParams.get('id');
      const task = id ? readTask(id) : null;
      return json(res, task ? 200 : 404, task ?? { error: '未知任务' });
    }
    if (path === '/results') return json(res, 200, { results: listResults(url.searchParams.get('id') ?? '') });
    if (path === '/image') {
      const file = safeFile(url.searchParams.get('path'));
      if (!file) return json(res, 404, { error: '图片不存在或不在工作区内' });
      res.writeHead(200, { 'content-type': IMAGE_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      return createReadStream(file).pipe(res);
    }
    return json(res, 404, { error: `未知接口 ${path}` });
  }
  if (req.method !== 'POST') return json(res, 405, { error: '只支持 GET/POST' });

  const body = await readBody(req);
  switch (path) {
    case '/task': {
      const existing = body.id ? readTask(body.id) : null;
      if (!existing) {
        return json(res, 200, createTask({
          id: body.id, title: body.title, image: body.image, spec: body.spec, note: body.note ?? body.text, mapId: body.mapId,
        }));
      }
      return json(res, 200, patchTask(existing, body));
    }
    case '/note': {
      if (!body.id) return json(res, 400, { error: '缺少任务 id' });
      return json(res, 200, appendNote(body.id, body.text, body.spec));
    }
    case '/spec': {
      if (!body.id) return json(res, 400, { error: '缺少任务 id' });
      return json(res, 200, updateSpec(body.id, body.spec, { status: body.status ?? 'draft' }));
    }
    case '/result': {
      if (!body.spec) return json(res, 400, { error: '缺少 spec' });
      return json(res, 200, writeResult(body.id ?? body.taskId, body.spec, {
        author: body.author ?? 'studio', summary: body.summary, tweaks: body.tweaks,
      }));
    }
    case '/publish': {
      if (!body.spec) return json(res, 400, { error: '缺少 spec' });
      return json(res, 200, { published: publishSpec(body.spec, { taskId: body.taskId, version: body.version }) });
    }
    case '/unpublish': {
      if (!body.id) return json(res, 400, { error: '缺少角色 id' });
      return json(res, 200, { published: Object.values(unpublishSpec(body.id)) });
    }
    default:
      return json(res, 404, { error: `未知接口 ${path}` });
  }
}

/**
 * 沿用已有任务时的完整落盘顺序：参考图 → 当前 spec → 指令。
 * 任何一步都写回磁盘，否则 agent 读到的任务会缺图、缺指令。
 */
function patchTask(task, body) {
  let next = task;
  if (typeof body.image === 'string' && body.image.startsWith('data:')) {
    next = writeTask({ ...next, image: saveUpload(next.id, body.image) });
  }
  if (body.spec) next = updateSpec(next.id, body.spec, { status: next.status ?? 'draft' });
  const note = body.note ?? body.text;
  return note ? appendNote(next.id, note, next.spec) : next;
}

export function studioBridge() {
  return {
    name: 'baokemeng-studio-bridge',
    // 注意：Vite 的 apply 是插件启用过滤器，初始化要写在 configResolved 里。
    configResolved() {
      ensureWorkspace();
    },
    configureServer(server) {
      ensureWorkspace();
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '', 'http://localhost');
        if (!url.pathname.startsWith(PREFIX)) return next();
        const remote = req.socket?.remoteAddress ?? '';
        if (!LOOPBACK.test(remote)) {
          return json(res, 403, { error: '造物工坊只允许本机访问，请通过 127.0.0.1 打开 /studio.html' });
        }
        route(req, res, url).catch(error => json(res, 500, { error: error.message }));
      });
    },
  };
}
