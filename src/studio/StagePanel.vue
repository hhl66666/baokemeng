<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Box, Grid3x3, Move, RefreshCw, ZoomIn } from 'lucide-vue-next';
import { paintFrame, paintFrameGrid } from './sprite.js';
import { StudioStage, STUDIO_MODES } from './stage.js';

const props = defineProps({
  spec: { type: Object, required: true },
  mapId: { type: String, default: 'morning' },
  maps: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:mapId']);

const canvas = ref(null);
const grid = ref(null);
const stage = ref(null);
const mode = ref('turn');
const showFrames = ref(true);
const webgl = ref(true);
const dragging = ref(false);
let pointer = null;

function bindStage() {
  if (stage.value) return;
  try {
    stage.value = new StudioStage(canvas.value);
    stage.value.setMap(props.mapId);
    stage.value.setSpec(props.spec);
    stage.value.setMode(mode.value);
    stage.value.start();
  } catch (error) {
    webgl.value = false;
    console.warn('WebGL 舞台初始化失败，退回 2D 帧预览', error);
    fallback();
  }
}

function fallback() {
  if (!canvas.value) return;
  canvas.value.width = 48 * 6;
  canvas.value.height = 64 * 6;
  paintFrame(canvas.value, props.spec, 'down:idle:0', { scale: 6 });
}

function down(event) {
  dragging.value = true;
  pointer = { x: event.clientX, y: event.clientY };
  event.currentTarget?.setPointerCapture?.(event.pointerId);
}

function move(event) {
  if (!dragging.value || !pointer || !stage.value) return;
  stage.value.orbitBy(event.clientX - pointer.x, event.clientY - pointer.y);
  pointer = { x: event.clientX, y: event.clientY };
}

function up() {
  dragging.value = false;
  pointer = null;
}

function wheel(event) {
  if (!stage.value) return;
  event.preventDefault();
  stage.value.zoom(event.deltaY);
}

function reset() {
  if (!stage.value) return;
  Object.assign(stage.value.orbit, { yaw: 0.42, pitch: 0.3, distance: 6.4 });
}

function redrawGrid() {
  if (grid.value && showFrames.value) paintFrameGrid(grid.value, props.spec, { columns: 8, scale: 3 });
}

onMounted(async () => {
  await nextTick();
  bindStage();
  redrawGrid();
});

onBeforeUnmount(() => {
  stage.value?.dispose();
  stage.value = null;
});

watch(() => props.spec, value => {
  if (stage.value) stage.value.setSpec(value);
  else if (!webgl.value) fallback();
  redrawGrid();
});
watch(() => props.mapId, value => stage.value?.setMap(value));
watch(mode, value => stage.value?.setMode(value));
watch(showFrames, async value => {
  if (value) { await nextTick(); redrawGrid(); }
});
</script>

<template>
  <section class="card card-3d">
    <header class="card-title"><Box :size="16" />游戏画面<span class="tag">{{ webgl ? '拖拽转视角 · 滚轮缩放' : '无 WebGL，显示 2D 帧' }}</span></header>
    <div class="stage-wrap">
      <canvas
        id="stage"
        ref="canvas"
        aria-label="角色三维场景预览"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
        @wheel="wheel"
      ></canvas>
    </div>
    <div class="stage-bar">
      <span class="seg">
        <button
          v-for="item in STUDIO_MODES"
          :key="item"
          :class="{ on: mode === item }"
          @click="mode = item"
        >{{ { idle: '待机', walk: '行走', attack: '出手', turn: '转身', demo: '巡游' }[item] }}</button>
      </span>
      <span class="seg">
        <select :value="mapId" aria-label="预览门店" @change="emit('update:mapId', $event.target.value)">
          <option v-for="map in maps" :key="map.id" :value="map.id">{{ map.name }}</option>
        </select>
      </span>
      <span class="seg"><button title="复位视角" @click="reset"><RefreshCw :size="14" /></button></span>
      <label class="frames-toggle"><Grid3x3 :size="14" />逐帧<input v-model="showFrames" type="checkbox"></label>
    </div>
    <div v-show="showFrames" class="frames">
      <canvas ref="grid" aria-label="角色像素图集"></canvas>
      <div class="frames-meta"><span><Move :size="12" /> 4 方向 × 待机/行走/出手</span><span><ZoomIn :size="12" /> 48×64 单元格</span></div>
    </div>
  </section>
</template>
