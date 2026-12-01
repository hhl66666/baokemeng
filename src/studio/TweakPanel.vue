<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { Bot, Check, CircleAlert, MessageSquarePlus, Redo2, Rocket, Save, Send, Trash2, Undo2, User } from 'lucide-vue-next';
import { diffLines } from './use-studio.js';

const props = defineProps({
  log: { type: Array, default: () => [] },
  spec: { type: Object, required: true },
  results: { type: Array, default: () => [] },
  published: { type: Array, default: () => [] },
  activeTask: { type: Object, default: null },
  online: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  dirty: { type: Boolean, default: false },
  canUndo: { type: Boolean, default: false },
  canRedo: { type: Boolean, default: false },
  autoApply: { type: Boolean, default: true },
  quickChips: { type: Array, default: () => [] },
  lookPresets: { type: Array, default: () => [] },
  bases: { type: Array, default: () => [] },
});
const emit = defineEmits([
  'send', 'chip', 'preset', 'undo', 'redo', 'save', 'use-version', 'publish',
  'unpublish', 'create', 'load-base', 'update:autoApply',
]);

const draft = ref('');
const logBox = ref(null);
const TEMPLATE_HINTS = [
  '按参考图重画发型与服装，配色沿用现在的',
  '只换配色，造型结构不动',
  '改成双马尾 + 短裙，其他保持',
  '头身比再Q版一点，腿短一档',
];

const statusText = computed(() => {
  if (!props.online) return '本地草稿（未连上工坊桥）';
  const status = props.activeTask?.status;
  return status === 'awaiting-agent' ? '等待 agent 回写新版本' : status === 'ready' ? '已有 agent 版本' : '任务就绪';
});

function submit() {
  const text = draft.value.trim();
  if (!text) return;
  emit('send', text);
  draft.value = '';
}

function useHint(text) {
  draft.value = text;
}

watch(() => props.log.length, async () => {
  await nextTick();
  logBox.value?.scrollTo?.(0, logBox.value.scrollHeight);
});
</script>

<template>
  <section class="card chat">
    <header class="card-title">
      <Bot :size="16" />对话微调
      <span class="tag">{{ statusText }}</span>
    </header>

    <div ref="logBox" class="chat-log">
      <p v-if="!log.length" class="empty">
        先丢一张参考图，或直接说想要什么。<br>指令会存进任务，之后不用重复描述。
      </p>
      <article v-for="(item, index) in log" :key="`${item.at}-${index}`" class="msg" :class="item.kind">
        <header>
          <User v-if="item.kind === 'user'" :size="12" />
          <Bot v-else-if="item.kind === 'agent'" :size="12" />
          <CircleAlert v-else :size="12" />
          <b>{{ { user: '我说', agent: 'agent', sys: '工坊' }[item.kind] }}</b>
          <span>{{ new Date(item.at).toLocaleString('zh-CN', { hour12: false }) }}</span>
          <span v-if="item.version" class="badge" :class="item.kind === 'agent' ? 'ready' : ''">v{{ item.version }}</span>
        </header>
        <p style="margin:0">{{ item.text }}</p>
        <dl v-if="item.diff?.length">
          <template v-for="line in diffLines(item.diff, 6)" :key="line">
            <dt>{{ line.split(':')[0] }}</dt>
            <dd>{{ line.split(':').slice(1).join(':') }}</dd>
          </template>
        </dl>
        <button v-if="item.version" class="btn small ghost" @click="emit('use-version', item.version)">回到这一版</button>
      </article>
    </div>

    <div class="composer">
      <textarea
        v-model="draft"
        rows="3"
        placeholder="例：刘海换成齐刘海，围裙改深一点，其他别动"
        aria-label="微调指令"
        @keydown.meta.enter.prevent="submit"
        @keydown.ctrl.enter.prevent="submit"
      ></textarea>
      <div class="composer-row">
        <button class="btn primary" :disabled="!draft.trim() || busy" @click="submit"><Send :size="14" />发送指令</button>
        <button class="btn" :disabled="!activeTask && !draft.trim()" @click="emit('create')">
          <MessageSquarePlus :size="14" />{{ activeTask ? '另存新任务' : '新建任务' }}
        </button>
        <button class="btn small" :disabled="!dirty" @click="emit('save')"><Save :size="13" />存版本</button>
        <button class="btn small ghost" :disabled="!canUndo" title="撤销" @click="emit('undo')"><Undo2 :size="13" /></button>
        <button class="btn small ghost" :disabled="!canRedo" title="重做" @click="emit('redo')"><Redo2 :size="13" /></button>
      </div>
      <label class="card-note" style="display:flex;align-items:center;gap:6px">
        <input type="checkbox" :checked="autoApply" @change="emit('update:autoApply', $event.target.checked)">
        agent 交回新版本时自动应用
      </label>
    </div>

    <div>
      <header class="card-title" style="margin-bottom:6px">快捷微调<span class="tag">点一下就改，无需打字</span></header>
      <div class="chips">
        <button v-for="chip in quickChips" :key="chip.label" class="chip" @click="emit('chip', chip)">{{ chip.label }}</button>
      </div>
      <div class="chips" style="margin-top:6px">
        <button v-for="preset in lookPresets" :key="preset.label" class="chip on" @click="emit('preset', preset)">{{ preset.label }}</button>
      </div>
    </div>

    <div>
      <header class="card-title" style="margin-bottom:6px">指令模板</header>
      <div class="chips">
        <button v-for="hint in TEMPLATE_HINTS" :key="hint" class="chip" @click="useHint(hint)">{{ hint }}</button>
      </div>
      <div class="chips" style="margin-top:6px">
        <button v-for="base in bases" :key="base.id" class="chip" @click="emit('load-base', base.id)">以 {{ base.name }} 为底</button>
      </div>
    </div>

    <div v-if="results.length">
      <header class="card-title" style="margin-bottom:6px">版本<span class="tag">共 {{ results.length }} 版</span></header>
      <div class="list">
        <button v-for="item in [...results].reverse()" :key="item.version" class="list-item" @click="emit('use-version', item.version)">
          <span class="grow"><b>v{{ item.version }} · {{ item.summary }}</b><small>{{ item.author }} · {{ new Date(item.at).toLocaleTimeString('zh-CN', { hour12: false }) }} · 变化 {{ item.diff?.length ?? 0 }} 处</small></span>
          <Check v-if="item.version === results.at(-1)?.version" :size="14" />
        </button>
      </div>
    </div>

    <div>
      <header class="card-title" style="margin-bottom:6px">发布到游戏<span class="tag">{{ online ? '写入 _studio.js' : '需 dev 桥' }}</span></header>
      <div class="composer-row">
        <button class="btn coral" :disabled="!online || busy" @click="emit('publish')"><Rocket :size="14" />发布 {{ spec.name }}</button>
      </div>
      <div v-if="published.length" class="list" style="margin-top:8px">
        <div v-for="item in published" :key="item.id" class="list-item">
          <span class="grow"><b>{{ item.name }}</b><small>{{ item.id }} · {{ new Date(item.publishedAt).toLocaleDateString('zh-CN') }}</small></span>
          <button class="btn small ghost" @click="emit('unpublish', item.id)"><Trash2 :size="13" />下架</button>
        </div>
      </div>
    </div>

    <p class="card-note">
      桥接用法：页面把指令写进 <code>studio/tasks</code>；在 Qoder 里运行
      <code>/3d-map-and-character-generator</code>，agent 读图后回写 <code>studio/results</code>，这里会自动刷新预览。
    </p>
  </section>
</template>
