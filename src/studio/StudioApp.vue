<script setup>
import { computed } from 'vue';
import { Check, Copy, Coffee, ListChecks, Plus, Radio, Sparkles } from 'lucide-vue-next';
import ReferencePanel from './ReferencePanel.vue';
import StagePanel from './StagePanel.vue';
import TweakPanel from './TweakPanel.vue';
import SpecForm from './SpecForm.vue';
import { useStudio } from './use-studio.js';

const studio = useStudio();
const {
  online, busy, notice, tasks, published, activeId, activeTask, activeResults, log, spec, palette,
  features, reference, autoApply, mapId, canUndo, canRedo, dirty, colorKeys,
  quickChips, lookPresets, bases, maps, uploadImage, sendNote, createTask, saveVersion, useVersion,
  publish, unpublish, selectTask, applyChip, applyPatch, applyPreset, undo, redo, loadBase, notify,
} = studio;

const handoff = computed(() => {
  const task = activeTask.value;
  if (!task) return '先在左侧上传参考图或点「新建任务」。';
  const note = task.notes?.at(-1)?.text ?? '';
  return [
    `/3d-map-and-character-generator 处理工坊任务 ${task.id}`,
    `参考图：${task.image ?? '（未上传）'}`,
    `最新指令：${note || '（无）'}`,
    `读取：node scripts/studio-spec.mjs show ${task.id}`,
    `回写：node scripts/studio-spec.mjs save ${task.id} --spec=- --summary=...`,
    `自检：node scripts/studio-render.mjs --spec=studio/results/${task.id}-v<版本>.json --out=/tmp/${task.id}.png`,
  ].join('\n');
});

async function copyHandoff() {
  try {
    await navigator.clipboard.writeText(handoff.value);
    notify('交接语已复制，粘到 Qoder 对话框即可');
  } catch {
    notify('浏览器不允许直接复制，请手动选中下方文本', 'error');
  }
}

async function onUpload(file) {
  await uploadImage(file);
}

function clearReference() {
  reference.value = null;
  features.value = null;
}

async function onSaveVersion() {
  await saveVersion({ summary: '页面手工调整' });
}
</script>

<template>
  <div class="studio">
    <header class="studio-head">
      <div class="studio-brand">
        <Sparkles :size="22" />
        <span>造物<span>工坊</span><small>IMAGE → CHARACTER STUDIO</small></span>
      </div>
      <div class="studio-status">
        <span class="status-pill" :class="online ? 'on' : 'off'"><Radio :size="13" />{{ online ? '桥已连接' : '本地草稿' }}</span>
        <span class="status-pill"><ListChecks :size="13" />任务 {{ tasks.length }}{{ activeId ? ` · ${activeId}` : '' }}</span>
        <span class="status-pill"><Check :size="13" />已发布 {{ published.length }}</span>
        <span class="status-pill" :class="{ on: !dirty }">{{ dirty ? '有未存改动' : '与任务一致' }}</span>
      </div>
      <span class="spacer"></span>
      <button class="head-btn" @click="copyHandoff"><Copy :size="15" />复制交接语</button>
      <button class="head-btn" @click="createTask()"><Plus :size="15" />新建任务</button>
      <a class="head-btn game" href="/"><Coffee :size="15" />回到游戏</a>
    </header>

    <div class="studio-body">
      <aside class="pane">
        <ReferencePanel
          :reference="reference"
          :features="features"
          :spec="spec"
          :busy="busy"
          @upload="onUpload"
          @tweak="applyPatch"
          @clear="clearReference"
        />
        <section class="card">
          <header class="card-title"><ListChecks :size="16" />任务<span class="tag">点选继续之前的工作</span></header>
          <div v-if="tasks.length" class="list">
            <button
              v-for="task in tasks.slice(0, 12)"
              :key="task.id"
              class="list-item"
              :class="{ on: task.id === activeId }"
              @click="selectTask(task.id)"
            >
              <span class="grow">
                <b>{{ task.title }}</b>
                <small>{{ task.id }} · 指令 {{ task.notes?.length ?? 0 }} 条</small>
              </span>
              <span class="badge" :class="{ wait: task.status === 'awaiting-agent', ready: task.status === 'ready' }">
                {{ { draft: '草稿', 'awaiting-agent': '待 agent', ready: '已回稿', local: '本地' }[task.status] ?? task.status }}
              </span>
            </button>
          </div>
          <p v-else class="empty">还没有任务，上传一张参考图就会自动建一个。</p>
        </section>
        <section class="card">
          <header class="card-title"><Copy :size="16" />给 agent 的交接语<span class="tag">粘进 Qoder 即可</span></header>
          <pre class="handoff">{{ handoff }}</pre>
        </section>
      </aside>

      <main class="pane">
        <StagePanel :spec="spec" :map-id="mapId" :maps="maps" @update:map-id="mapId = $event" />
      </main>

      <aside class="pane">
        <TweakPanel
          :log="log"
          :spec="spec"
          :results="activeResults"
          :published="published"
          :active-task="activeTask"
          :online="online"
          :busy="busy"
          :dirty="dirty"
          :can-undo="canUndo"
          :can-redo="canRedo"
          v-model:auto-apply="autoApply"
          :quick-chips="quickChips"
          :look-presets="lookPresets"
          :bases="bases"
          @send="sendNote"
          @chip="applyChip"
          @preset="applyPreset"
          @undo="undo"
          @redo="redo"
          @save="onSaveVersion"
          @use-version="useVersion"
          @publish="publish"
          @unpublish="unpublish"
          @create="createTask()"
          @load-base="loadBase"
        />
        <SpecForm :spec="spec" :palette="palette" :color-keys="colorKeys" @tweak="applyPatch" />
      </aside>
    </div>

    <div v-if="notice" class="toast" :class="{ err: notice.kind === 'error' }">
      {{ notice.text }}
      <a v-if="!online" href="/studio.html" class="btn small">重试</a>
    </div>
  </div>
</template>
