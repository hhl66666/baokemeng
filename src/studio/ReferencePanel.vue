<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ImagePlus, Layers, Trash2, Wand2 } from 'lucide-vue-next';
import { paintFrame } from './sprite.js';

const props = defineProps({
  reference: { type: Object, default: null },
  features: { type: Object, default: null },
  spec: { type: Object, required: true },
  busy: { type: Boolean, default: false },
});
const emit = defineEmits(['upload', 'tweak', 'clear']);

const input = ref(null);
const overlay = ref(false);
const showGrid = ref(false);
const opacity = ref(70);
const dragging = ref(false);
const sprite = ref(null);
const picked = ref(null);
const COLOR_ROLES = [
  { path: 'colors.hair', label: '发色' },
  { path: 'colors.skin', label: '肤色' },
  { path: 'colors.shirt', label: '上衣' },
  { path: 'colors.pants', label: '下装' },
  { path: 'colors.apron', label: '围裙' },
  { path: 'colors.shoes', label: '鞋' },
  { path: 'colors.gold', label: '金属' },
];

const src = computed(() => props.reference?.dataUrl ?? props.reference?.thumb ?? null);
const cells = computed(() => props.features?.grid?.cells ?? []);
const palette = computed(() => props.features?.palette ?? []);
const aspect = computed(() => (props.features ? `${props.features.width}/${props.features.height}` : '3/4'));

function redraw() {
  const canvas = sprite.value;
  if (!canvas || !overlay.value) return;
  canvas.width = 48 * 4;
  canvas.height = 64 * 4;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  paintFrame(canvas, props.spec, 'down:idle:0', { scale: 4 });
}

function pickFile(event) {
  const file = event.target?.files?.[0] ?? null;
  if (file) emit('upload', file);
  if (input.value) input.value.value = '';
}

function drop(event) {
  dragging.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (file && file.type.startsWith('image/')) emit('upload', file);
}

function onPaste(event) {
  const item = [...(event.clipboardData?.items ?? [])].find(entry => entry.type.startsWith('image/'));
  const file = item?.getAsFile?.();
  if (file) emit('upload', file);
}

onMounted(() => window.addEventListener('paste', onPaste));
onBeforeUnmount(() => window.removeEventListener('paste', onPaste));
watch([overlay, () => props.spec, () => props.reference], redraw, { flush: 'post', deep: false });
</script>

<template>
  <section class="card">
    <header class="card-title"><ImagePlus :size="16" />参考图<span class="tag">拖入 / 粘贴</span></header>

    <label
      class="dropzone"
      :class="{ drag: dragging }"
      :style="src ? { minHeight: '0', borderStyle: 'solid' } : {}"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent="drop"
    >
      <input ref="input" type="file" accept="image/*" aria-label="上传参考图" @change="pickFile">
      <template v-if="src">
        <div class="ref-stage" :style="{ aspectRatio: aspect }">
          <img :src="src" :alt="reference?.name ?? '参考图'">
          <canvas
            v-show="overlay"
            ref="sprite"
            class="ref-sprite"
            :style="{ opacity: opacity / 100, justifySelf: 'center', alignSelf: 'center', height: '88%' }"
          />
        </div>
      </template>
      <template v-else>
        <b>{{ busy ? '正在读图…' : '把立绘、照片、草图丢进来' }}</b>
        <p>页面先出配色与比例初稿，剩下的形交给 IDE 里的 agent 看</p>
      </template>
    </label>

    <div class="ref-tools">
      <label><Layers :size="14" />叠层对比</label>
      <input v-model="overlay" type="checkbox" :disabled="!src">
      <input v-model.number="opacity" type="range" min="10" max="100" step="5" :disabled="!overlay" aria-label="叠层透明度">
      <label><Wand2 :size="14" />分块网格</label>
      <input v-model="showGrid" type="checkbox" :disabled="!features">
      <button v-if="src" class="btn small ghost" @click="emit('clear')"><Trash2 :size="13" />移除</button>
    </div>

    <div v-if="showGrid && cells.length" class="grid-preview" :style="{ gridTemplateColumns: `repeat(${features.grid.cols}, 1fr)`, marginTop: '10px' }">
      <span v-for="cell in cells" :key="`${cell.col}-${cell.row}`" :style="{ background: cell.color ?? 'transparent' }"></span>
    </div>

    <template v-if="palette.length">
      <header class="card-title" style="margin:14px 0 8px">图片主色<span class="tag">点一下选色</span></header>
      <div class="palette">
        <button
          v-for="(item, index) in palette"
          :key="item.color + index"
          :class="{ on: picked === item.color }"
          :title="`权重 ${(item.weight * 100).toFixed(0)}% · 纵向 ${(item.y * 100).toFixed(0)}%`"
          @click="picked = picked === item.color ? null : item.color"
        >
          <i :style="{ background: item.color }"></i>
          <small>{{ item.color }}</small>
        </button>
      </div>
      <div v-if="picked" class="chips" style="margin-top:8px">
        <button v-for="role in COLOR_ROLES" :key="role.path" class="chip" @click="emit('tweak', [{ path: role.path, value: picked }])">{{ role.label }}</button>
      </div>
    </template>

    <p v-if="features" class="card-note" style="margin-top:10px">
      剪影占比 {{ (features.filled * 100).toFixed(0) }}% · 饱和 {{ (features.saturation * 100).toFixed(0) }}% ·
      头发 {{ features.bands.hair ?? '未识别' }} · 皮肤 {{ features.bands.skin ?? '未识别' }}
    </p>
  </section>
</template>
