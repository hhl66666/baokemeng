/**
 * 角色造型规格（CharacterSpec）契约。
 *
 * 像素角色不再由 characterId 硬分支决定，而是读这份数据：图片、对话微调、
 * 手工编辑最终都归一到这里，因此可以存档、比对差异、重复再生成。
 * 所有尺寸都是 48×64 单元格内的整数像素偏移，取值范围即编辑器滑杆范围。
 */

export const SPEC_VERSION = 1;

export const HAIR_STYLES = ['short', 'bob', 'ponytail-side', 'ponytail-high', 'twin-tails', 'long-loose', 'bun', 'curly-side'];
export const HAIR_BANGS = ['side', 'straight', 'messy', 'parted', 'none'];
export const HAIR_ACCESSORIES = ['none', 'leaf', 'ribbon', 'ring', 'flower', 'headband', 'snowflake'];
export const OUTFIT_TOPS = ['apron', 'shirt', 'vest', 'jacket', 'dress'];
export const OUTFIT_LEGS = ['pants', 'skirt', 'shorts'];
export const OUTFIT_SLEEVES = ['short', 'long'];
export const OUTFIT_WAISTS = ['none', 'belt', 'ribbon', 'sash'];
export const OUTFIT_EMBLEMS = ['none', 'badge', 'flower', 'star', 'buttons'];
export const TOOL_KINDS = ['pitcher', 'ring', 'cup', 'tray', 'whisk', 'book', 'shaker', 'brush', 'none'];
export const FACE_EYES = ['round', 'narrow', 'happy', 'sharp'];
export const FACE_MOUTHS = ['smile', 'neutral', 'open'];

export const SPEC_RANGES = {
  'body.head': [-2, 3],
  'body.torso': [-3, 3],
  'body.shoulder': [-2, 3],
  'body.legs': [-4, 4],
  'hair.length': [0, 3],
  'hair.volume': [0, 2],
  'face.blush': [0, 2],
  'outfit.hem': [0, 3],
};

const ENUM_DEFAULTS = {
  'hair.style': 'ponytail-side',
  'hair.bangs': 'side',
  'hair.accessory': 'leaf',
  'outfit.top': 'apron',
  'outfit.legs': 'pants',
  'outfit.sleeves': 'long',
  'outfit.waist': 'none',
  'outfit.emblem': 'buttons',
  'tool.kind': 'pitcher',
  'face.eyes': 'round',
  'face.brows': 'thin',
  'face.mouth': 'smile',
};

export const COLOR_KEYS = [
  'skin', 'hair', 'fringe', 'highlight', 'shirt', 'pants', 'apron', 'pocket',
  'shoes', 'trim', 'gold', 'black', 'iris', 'pupil', 'brow', 'blush', 'mouth',
];

/** 小满配色同时是换装皮肤的基色，保持与旧数据一致。 */
export const BASE_COLORS = {
  skin: '#efc29e', hair: '#654333', fringe: '#835638', highlight: '#f0d7a4',
  shirt: '#f5e5c4', pants: '#283e35', apron: '#286648', pocket: '#6d9770',
  shoes: '#a7764b', trim: '#286648', gold: '#cda65e', black: '#25262a',
  iris: '#376b53', pupil: '#243c32', brow: '#54392d', blush: '#e4a38d', mouth: '#8f554b',
};

export const THEMES = ['classic', 'warrior'];

/** 旧角色定义里没有 spec，按 id 补回原本硬分支写死的造型。 */
export const LEGACY_PRESETS = {
  xiaolong: {
    theme: 'warrior',
    hair: { style: 'ponytail-high', bangs: 'side', length: 1, volume: 0, accessory: 'ring' },
    outfit: { top: 'vest', legs: 'pants', sleeves: 'long', hem: 0, waist: 'none', emblem: 'badge', pocket: false },
    tool: { kind: 'ring' },
  },
};

/** 旧角色数据只写部分颜色，缺省项由主题兜底，保证观感与重构前一致。 */
export const THEME_FALLBACK = {
  classic: { shirt: '#f5e5c4', pants: '#283e35', apron: '#286648', pocket: '#6d9770', shoes: '#a7764b' },
  warrior: { shirt: '#b72f3c', pants: '#f3eddf', trim: '#8f2633', gold: '#cda65e', black: '#25262a' },
};

export const BASE_SPEC = {
  version: SPEC_VERSION,
  theme: 'classic',
  colors: BASE_COLORS,
  hair: { style: 'ponytail-side', bangs: 'side', length: 1, volume: 0, accessory: 'leaf' },
  outfit: { top: 'apron', legs: 'pants', sleeves: 'long', hem: 0, waist: 'none', emblem: 'buttons', pocket: true },
  tool: { kind: 'pitcher' },
  body: { head: 0, torso: 0, shoulder: 0, legs: 0 },
  face: { eyes: 'round', brows: 'thin', blush: 1, mouth: 'smile' },
  fx: { sparkle: true },
};

export function clampRange(path, value) {
  const range = SPEC_RANGES[path];
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return 0;
  return range ? Math.min(range[1], Math.max(range[0], number)) : number;
}

function pick(list, value, fallback) {
  return list.includes(value) ? value : fallback;
}

function normalizeColors(input = {}) {
  // 只保留显式给出的键：缺省项交给主题兜底，避免换主题时颜色被悄悄改写。
  const source = { ...(input.colors ?? input) };
  const colors = {};
  for (const key of COLOR_KEYS) {
    const value = source[key];
    if (typeof value === 'string' && HEX.test(value)) colors[key] = value.toLowerCase();
  }
  return colors;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
export function isColor(value) {
  return typeof value === 'string' && HEX.test(value.trim());
}

/**
 * 接受角色定义、完整 spec 或局部补丁，输出可直接交给绘制管线的归一化结果。
 * 角色对象上的 `colors` 等价于 `spec.colors`，兼容既有数据文件。
 */
export function resolveSpec(input = {}) {
  const preset = input.spec ?? (input.id && !input.spec ? LEGACY_PRESETS[input.id] : null);
  const base = { ...BASE_SPEC, ...(preset ?? {}), ...(input.spec ?? input) };
  // 兼容三种写法：角色顶层 colors、spec.colors、摊平的 spec。
  const colorSource = input.colors ?? input.spec?.colors ?? (input.spec ? {} : input);
  const colors = normalizeColors({ colors: colorSource });
  return {
    version: SPEC_VERSION,
    id: typeof input.id === 'string' ? input.id : 'custom',
    name: typeof input.name === 'string' ? input.name : '未命名角色',
    title: typeof input.title === 'string' ? input.title : '',
    startingSkill: typeof input.startingSkill === 'string' ? input.startingSkill : 'foam',
    theme: THEMES.includes(base.theme) ? base.theme : (input.id === 'xiaolong' ? 'warrior' : 'classic'),
    colors,
    hair: {
      style: pick(HAIR_STYLES, base.hair?.style, ENUM_DEFAULTS['hair.style']),
      bangs: pick(HAIR_BANGS, base.hair?.bangs, ENUM_DEFAULTS['hair.bangs']),
      length: clampRange('hair.length', base.hair?.length ?? 1),
      volume: clampRange('hair.volume', base.hair?.volume ?? 0),
      accessory: pick(HAIR_ACCESSORIES, base.hair?.accessory, ENUM_DEFAULTS['hair.accessory']),
    },
    outfit: {
      top: pick(OUTFIT_TOPS, base.outfit?.top, ENUM_DEFAULTS['outfit.top']),
      legs: pick(OUTFIT_LEGS, base.outfit?.legs, ENUM_DEFAULTS['outfit.legs']),
      sleeves: pick(OUTFIT_SLEEVES, base.outfit?.sleeves, ENUM_DEFAULTS['outfit.sleeves']),
      hem: clampRange('outfit.hem', base.outfit?.hem ?? 0),
      waist: pick(OUTFIT_WAISTS, base.outfit?.waist, ENUM_DEFAULTS['outfit.waist']),
      emblem: pick(OUTFIT_EMBLEMS, base.outfit?.emblem, ENUM_DEFAULTS['outfit.emblem']),
      pocket: base.outfit?.pocket !== false,
    },
    tool: { kind: pick(TOOL_KINDS, base.tool?.kind, ENUM_DEFAULTS['tool.kind']), metal: isColor(base.tool?.metal) ? base.tool.metal.toLowerCase() : null },
    body: {
      head: clampRange('body.head', base.body?.head ?? 0),
      torso: clampRange('body.torso', base.body?.torso ?? 0),
      shoulder: clampRange('body.shoulder', base.body?.shoulder ?? 0),
      legs: clampRange('body.legs', base.body?.legs ?? 0),
    },
    face: {
      eyes: pick(FACE_EYES, base.face?.eyes, ENUM_DEFAULTS['face.eyes']),
      brows: pick(['thin', 'thick'], base.face?.brows, ENUM_DEFAULTS['face.brows']),
      blush: clampRange('face.blush', base.face?.blush ?? 1),
      mouth: pick(FACE_MOUTHS, base.face?.mouth, ENUM_DEFAULTS['face.mouth']),
    },
    fx: { sparkle: base.fx?.sparkle !== false },
  };
}

/** 补全后的完整配色，供色板编辑与差异比对使用。 */
export function resolvePalette(spec) {
  const fallback = THEME_FALLBACK[spec.theme] ?? THEME_FALLBACK.classic;
  const colors = { ...BASE_COLORS, ...fallback, ...spec.colors };
  return {
    skin: spec.colors.skin ?? BASE_COLORS.skin,
    hair: spec.colors.hair ?? BASE_COLORS.hair,
    fringe: spec.colors.fringe ?? spec.colors.hair ?? '#835638',
    highlight: spec.colors.highlight ?? BASE_COLORS.highlight,
    shirt: spec.colors.shirt ?? fallback.shirt,
    pants: spec.colors.pants ?? fallback.pants,
    apron: spec.colors.apron ?? spec.colors.trim ?? fallback.apron ?? fallback.trim ?? BASE_COLORS.apron,
    pocket: spec.colors.pocket ?? fallback.pocket ?? spec.colors.trim ?? BASE_COLORS.pocket,
    shoes: spec.colors.shoes ?? fallback.shoes ?? BASE_COLORS.shoes,
    trim: spec.colors.trim ?? spec.colors.apron ?? fallback.trim ?? spec.colors.apron ?? BASE_COLORS.trim,
    gold: spec.colors.gold ?? fallback.gold ?? BASE_COLORS.gold,
    black: spec.colors.black ?? fallback.black ?? BASE_COLORS.black,
    iris: spec.colors.iris ?? BASE_COLORS.iris,
    pupil: spec.colors.pupil ?? BASE_COLORS.pupil,
    brow: spec.colors.brow ?? BASE_COLORS.brow,
    blush: spec.colors.blush ?? BASE_COLORS.blush,
    mouth: spec.colors.mouth ?? BASE_COLORS.mouth,
  };
}

/** 图集缓存键：配色相同但造型不同也要区分。 */
export function specSignature(spec) {
  const { colors, hair, outfit, tool, body, face, fx, theme } = spec;
  return [
    theme,
    Object.keys(colors).sort().map(key => `${key}:${colors[key]}`).join('|'),
    hair.style, hair.bangs, hair.length, hair.volume, hair.accessory,
    outfit.top, outfit.legs, outfit.sleeves, outfit.hem, outfit.waist, outfit.emblem, outfit.pocket,
    tool.kind, tool.metal, body.head, body.torso, body.shoulder, body.legs,
    face.eyes, face.brows, face.blush, face.mouth, fx.sparkle,
  ].join('|');
}

/** 把 spec 摊平成 `path -> value`，用于差异展示与局部覆盖。 */
export function flattenSpec(spec, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(spec)) {
    if (key === 'id' || key === 'name' || key === 'title' || key === 'version') continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') flattenSpec(value, path, out);
    else out[path] = value;
  }
  return out;
}

export function diffSpec(before, after) {
  const a = flattenSpec(resolveSpec(before));
  const b = flattenSpec(resolveSpec(after));
  const changes = [];
  for (const path of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[path] !== b[path]) changes.push({ path, from: a[path] ?? null, to: b[path] ?? null });
  }
  return changes;
}

function setPath(target, path, value) {
  const keys = path.split('.');
  let node = target;
  for (const key of keys.slice(0, -1)) {
    if (typeof node[key] !== 'object' || node[key] === null) node[key] = {};
    node = node[key];
  }
  node[keys.at(-1)] = value;
}

/**
 * 应用一组微调指令。指令既来自页面快捷控件，也来自 agent 输出的补丁，
 * 因此这里只认 path + 值/枚举，不重复描述整套造型。
 */
export function applyTweaks(spec, tweaks = []) {
  const next = structuredClone(resolveSpec(spec));
  for (const tweak of tweaks) {
    if (!tweak || typeof tweak.path !== 'string') continue;
    const path = tweak.path;
    if (path === 'name' || path === 'title') {
      next[path] = String(tweak.value ?? '');
      continue;
    }
    if (path === 'theme') {
      if (THEMES.includes(tweak.value)) next.theme = tweak.value;
      continue;
    }
    if (path === 'startingSkill') {
      next.startingSkill = String(tweak.value ?? 'foam');
      continue;
    }
    if (path.startsWith('colors.')) {
      const key = path.slice(7);
      // 值为空表示交还给主题兜底，编辑器里的「跟随主题」走这条路径。
      if (!COLOR_KEYS.includes(key)) continue;
      if (tweak.value == null || tweak.value === '') delete next.colors[key];
      else if (isColor(tweak.value)) next.colors[key] = String(tweak.value).trim().toLowerCase();
      continue;
    }
    if (!(path in SPEC_RANGES) && !path.startsWith('hair.') && !path.startsWith('outfit.')
      && !path.startsWith('tool.') && !path.startsWith('face.') && !path.startsWith('fx.')) continue;
    if (path in SPEC_RANGES) setPath(next, path, clampRange(path, tweak.value));
    else if (path === 'outfit.pocket' || path === 'fx.sparkle') setPath(next, path, Boolean(tweak.value));
    else setPath(next, path, tweak.value);
  }
  return resolveSpec(next);
}

/** 相对调整，用于「再长一点」这类连续量微调。 */
export function nudgeSpec(spec, path, delta) {
  if (!(path in SPEC_RANGES)) return resolveSpec(spec);
  const current = path.split('.').reduce((node, key) => node?.[key], spec) ?? 0;
  return applyTweaks(spec, [{ path, value: Number(current) + delta }]);
}

/** 每个枚举路径对应的合法取值与拼错时的静默兜底值。 */
export const SPEC_ENUMS = {
  'hair.style': HAIR_STYLES,
  'hair.bangs': HAIR_BANGS,
  'hair.accessory': HAIR_ACCESSORIES,
  'outfit.top': OUTFIT_TOPS,
  'outfit.legs': OUTFIT_LEGS,
  'outfit.sleeves': OUTFIT_SLEEVES,
  'outfit.waist': OUTFIT_WAISTS,
  'outfit.emblem': OUTFIT_EMBLEMS,
  'tool.kind': TOOL_KINDS,
  'tool.metal': null,
  'face.eyes': FACE_EYES,
  'face.brows': ['thin', 'thick'],
  'face.mouth': FACE_MOUTHS,
  'outfit.pocket': 'boolean',
  'fx.sparkle': 'boolean',
};

function readPath(source, path) {
  return path.split('.').reduce((node, key) => (node && typeof node === 'object' ? node[key] : undefined), source);
}

/**
 * 严格校验：resolveSpec 对拼错的枚举、越界的数字都是静默兜底，
 * agent 手写 spec 时看不出自己写错了，这里专门把那类错误暴露出来。
 * 接受角色对象、完整 spec 或局部补丁（与 resolveSpec 相同的三种写法）。
 */
export function validateSpec(input = {}) {
  const source = input.spec ?? input;
  const errors = [];
  const warnings = [];

  for (const [path, allowed] of Object.entries(SPEC_ENUMS)) {
    const value = readPath(source, path);
    if (value === undefined || value === null) continue;
    if (allowed === 'boolean') {
      if (typeof value !== 'boolean') errors.push({ path, value, reason: '需要 true/false' });
      continue;
    }
    if (path === 'tool.metal') {
      if (!isColor(value)) errors.push({ path, value, reason: '需要 #rgb 或 #rrggbb' });
      continue;
    }
    if (!allowed.includes(value)) {
      errors.push({ path, value, reason: `不是合法取值，会被当作 ${ENUM_DEFAULTS[path]}`, allowed });
    }
  }

  for (const [path, [min, max]] of Object.entries(SPEC_RANGES)) {
    const value = readPath(source, path);
    if (value === undefined) continue;
    const number = Number(value);
    if (!Number.isFinite(number)) {
      errors.push({ path, value, reason: '需要整数', allowed: [min, max] });
    } else if (number < min || number > max) {
      warnings.push({ path, value: number, reason: `超出范围，会被夹到 ${number < min ? min : max}`, allowed: [min, max] });
    }
  }

  const colors = source.colors;
  if (colors && typeof colors === 'object') {
    for (const [key, value] of Object.entries(colors)) {
      if (!COLOR_KEYS.includes(key)) errors.push({ path: `colors.${key}`, value, reason: '未知配色键', allowed: COLOR_KEYS });
      else if (!isColor(value)) errors.push({ path: `colors.${key}`, value, reason: '需要 #rgb 或 #rrggbb' });
    }
  } else if (colors !== undefined) {
    errors.push({ path: 'colors', value: colors, reason: '需要对象' });
  }

  for (const path of ['id', 'name', 'title']) {
    const value = input[path];
    if (value !== undefined && typeof value !== 'string') errors.push({ path, value, reason: '需要字符串' });
  }
  if (source.theme !== undefined && !THEMES.includes(source.theme)) {
    errors.push({ path: 'theme', value: source.theme, reason: '不是合法主题', allowed: THEMES });
  }

  return { ok: errors.length === 0, errors, warnings, spec: resolveSpec(input) };
}
