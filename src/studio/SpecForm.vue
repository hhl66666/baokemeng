<script setup>
import { computed } from 'vue';
import { Palette, RotateCcw, Shirt, UserRound } from 'lucide-vue-next';
import {
  FACE_EYES, FACE_MOUTHS, HAIR_ACCESSORIES, HAIR_BANGS, HAIR_STYLES, OUTFIT_EMBLEMS,
  OUTFIT_LEGS, OUTFIT_SLEEVES, OUTFIT_TOPS, OUTFIT_WAISTS, SPEC_RANGES, THEMES, TOOL_KINDS,
} from '../data/specs/character.js';

const props = defineProps({
  spec: { type: Object, required: true },
  palette: { type: Object, required: true },
  colorKeys: { type: Array, required: true },
});
const emit = defineEmits(['tweak']);

const LABELS = {
  'hair.style': '发型', 'hair.bangs': '刘海', 'hair.accessory': '发饰', 'hair.length': '发长', 'hair.volume': '发量',
  'outfit.top': '上衣', 'outfit.legs': '下装', 'outfit.sleeves': '袖长', 'outfit.waist': '腰部', 'outfit.emblem': '徽记', 'outfit.hem': '衣摆',
  'tool.kind': '手持物', 'body.head': '头身', 'body.torso': '躯干', 'body.shoulder': '肩宽', 'body.legs': '腿长',
  'face.eyes': '眼睛', 'face.brows': '眉', 'face.mouth': '嘴', 'face.blush': '腮红',
};
const CN = {
  short: '短', bob: '波波头', 'ponytail-side': '侧马尾', 'ponytail-high': '高马尾', 'twin-tails': '双马尾', 'long-loose': '长直发', bun: '丸子头', 'curly-side': '卷马尾',
  side: '斜', straight: '齐', messy: '碎', parted: '中分', none: '无',
  leaf: '叶子', ribbon: '蝴蝶结', ring: '发环', flower: '花', headband: '发箍', snowflake: '雪花',
  apron: '围裙', shirt: '衬衫', vest: '马甲', jacket: '外套', dress: '连衣裙',
  pants: '长裤', skirt: '短裙', shorts: '短裤', long: '长袖', belt: '腰带', sash: '腰带结',
  badge: '徽章', star: '星', buttons: '纽扣', pitcher: '奶缸', cup: '咖啡杯', tray: '托盘', whisk: '搅拌棒', book: '本子', shaker: '双头摇壶', brush: '焦糖画笔',
  round: '圆眼', narrow: '细眼', happy: '笑眼', sharp: '锐利', thin: '细眉', thick: '粗眉', smile: '微笑', neutral: '平嘴', open: '张口',
  classic: '经典', warrior: '武者',
};
const ENUMS = {
  'hair.style': HAIR_STYLES, 'hair.bangs': HAIR_BANGS, 'hair.accessory': HAIR_ACCESSORIES,
  'outfit.top': OUTFIT_TOPS, 'outfit.legs': OUTFIT_LEGS, 'outfit.sleeves': OUTFIT_SLEEVES,
  'outfit.waist': OUTFIT_WAISTS, 'outfit.emblem': OUTFIT_EMBLEMS, 'tool.kind': TOOL_KINDS,
  'face.eyes': FACE_EYES, 'face.brows': ['thin', 'thick'], 'face.mouth': FACE_MOUTHS,
};
const GROUPS = [
  { title: '头部与发型', icon: UserRound, fields: ['hair.style', 'hair.bangs', 'hair.accessory'], ranges: ['hair.length', 'hair.volume'] },
  { title: '身形比例', icon: UserRound, fields: [], ranges: ['body.head', 'body.torso', 'body.shoulder', 'body.legs'] },
  { title: '服装', icon: Shirt, fields: ['outfit.top', 'outfit.legs', 'outfit.sleeves', 'outfit.waist', 'outfit.emblem'], ranges: ['outfit.hem'] },
  { title: '五官', icon: UserRound, fields: ['face.eyes', 'face.brows', 'face.mouth'], ranges: ['face.blush'] },
];

const valueAt = path => path.split('.').reduce((node, key) => node?.[key], props.spec);
const colorValue = key => props.spec.colors[key] ?? null;
const ranges = computed(() => SPEC_RANGES);
const options = list => list.map(value => ({ value, label: CN[value] ?? value }));
</script>

<template>
  <section class="card">
    <header class="card-title"><UserRound :size="16" />造型参数<span class="tag">改动即时生效</span></header>

    <div class="form">
      <div class="field">
        <span>名字</span>
        <input :value="spec.name" type="text" @change="emit('tweak', [{ path: 'name', value: $event.target.value }])">
      </div>
      <div class="field">
        <span>称号</span>
        <input :value="spec.title" type="text" placeholder="如：奶泡咖啡师" @change="emit('tweak', [{ path: 'title', value: $event.target.value }])">
      </div>
      <div class="field">
        <span>主题</span>
        <select :value="spec.theme" @change="emit('tweak', [{ path: 'theme', value: $event.target.value }])">
          <option v-for="item in THEMES" :key="item" :value="item">{{ CN[item] ?? item }}</option>
        </select>
      </div>

      <div v-for="group in GROUPS" :key="group.title" class="form-group">
        <h4>{{ group.title }}</h4>
        <div v-for="path in group.fields" :key="path" class="field">
          <span>{{ LABELS[path] }}</span>
          <select :value="valueAt(path)" @change="emit('tweak', [{ path, value: $event.target.value }])">
            <option v-for="item in options(ENUMS[path])" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </div>
        <div v-for="path in group.ranges" :key="path" class="range">
          <span>{{ LABELS[path] }}</span>
          <input
            type="range"
            :min="ranges[path][0]"
            :max="ranges[path][1]"
            :step="1"
            :value="valueAt(path)"
            @input="emit('tweak', [{ path, value: Number($event.target.value) }])"
          >
          <output>{{ valueAt(path) }}</output>
        </div>
      </div>

      <div class="form-group">
        <h4>道具</h4>
        <div class="field">
          <span>{{ LABELS['tool.kind'] }}</span>
          <select :value="spec.tool.kind" @change="emit('tweak', [{ path: 'tool.kind', value: $event.target.value }])">
            <option v-for="item in options(TOOL_KINDS)" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </div>
        <div class="field">
          <span>细节</span>
          <div class="chips">
            <button class="chip" :class="{ on: spec.outfit.pocket }" @click="emit('tweak', [{ path: 'outfit.pocket', value: !spec.outfit.pocket }])">口袋</button>
            <button class="chip" :class="{ on: spec.fx.sparkle }" @click="emit('tweak', [{ path: 'fx.sparkle', value: !spec.fx.sparkle }])">高光粒子</button>
          </div>
        </div>
      </div>

      <div class="form-group">
        <h4><Palette :size="13" /> 配色（灰底为跟随主题兜底）</h4>
        <div class="swatches">
          <label v-for="key in colorKeys" :key="key" class="swatch" :class="{ auto: !colorValue(key) }">
            <input
              type="color"
              :value="palette[key]"
              @input="emit('tweak', [{ path: `colors.${key}`, value: $event.target.value }])"
            >
            <span>{{ key }}</span>
            <button v-if="colorValue(key)" type="button" title="跟随主题" @click.prevent="emit('tweak', [{ path: `colors.${key}`, value: null }])">
              <RotateCcw :size="12" />
            </button>
          </label>
        </div>
      </div>
    </div>
  </section>
</template>
