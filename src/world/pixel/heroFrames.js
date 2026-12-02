import { resolveSpec, resolvePalette } from '../../data/specs/character.js';

export const HERO_CELL = { width: 48, height: 64 };
export const HERO_DIRECTIONS = ['down', 'left', 'right', 'up'];
export const HERO_ACTIONS = { idle: 2, walk: 4, attack: 4 };
const OUTLINE = '#2b2320';
const EYE_WHITE = '#fff8e9';
const FOOT_TOP = 57;
const CELL_CX = 24;

/**
 * 锚点全部由 spec 推出，马尾长度、衣摆、腿长都是相对锚点的整数偏移。
 * 默认值与小满重构前的手写坐标完全一致（髋 41、躯干 24..43、头 4..27）。
 */
export function heroLayout(spec) {
  const { body } = spec;
  const hipY = FOOT_TOP - 16 - body.legs;
  const torsoBottom = hipY + 2;
  const torsoW = 18 + body.shoulder;
  const torsoH = 19 + body.torso;
  const torsoLeft = CELL_CX - Math.round(torsoW / 2);
  const torsoTop = torsoBottom - torsoH;
  const headW = 22 + Math.round(body.head / 2);
  const headH = 23 + body.head;
  const headBottom = torsoTop + 3;
  return {
    cx: CELL_CX,
    hipY,
    torsoLeft, torsoRight: torsoLeft + torsoW, torsoTop, torsoBottom, torsoW, torsoH,
    headLeft: CELL_CX - Math.round(headW / 2), headRight: CELL_CX + Math.round(headW / 2),
    headTop: headBottom - headH, headBottom, headW, headH,
    legOffset: 4 + Math.round(body.shoulder / 2),
    armY: torsoTop + 2, armH: torsoH - 3,
  };
}

function sideLayout(L) {
  // 侧面沿用同一套纵向锚点，只把横向压缩并整体前移，面部朝 +x。
  const torsoW = Math.round(L.torsoW * 0.72);
  const torsoLeft = L.cx - 4;
  const headW = L.headW - 2;
  return {
    ...L,
    torsoLeft, torsoRight: torsoLeft + torsoW, torsoW,
    headLeft: L.cx - 7, headRight: L.cx - 7 + headW, headW,
    faceEdge: L.cx - 7 + headW,
    eyeX: L.cx + 5,
  };
}

/** 描边 + 内填，与逐帧手写的两块 rect 等价。 */
function block(p, x, y, w, h, color, inset = 1) {
  p.rect(x, y, w, h, OUTLINE);
  if (w > inset * 2 && h > inset * 2) p.rect(x + inset, y + inset, w - inset * 2, h - inset * 2, color);
}

function drawTool(p, x, y, spec, pal) {
  const metal = spec.tool.metal ?? (spec.theme === 'warrior' ? pal.black : '#cbded2');
  const accent = spec.theme === 'warrior' ? pal.gold : pal.apron;
  switch (spec.tool.kind) {
    case 'pitcher':
      block(p, x, y, 11, 12, spec.theme === 'warrior' ? pal.black : '#cbded2');
      p.rect(x + 1, y + 9, 9, 2, spec.theme === 'warrior' ? pal.gold : '#a8bbae');
      p.rect(x + 3, y + 1, 5, 1, '#f4f3d9');
      p.rect(x + 9, y + 3, 3, 2, spec.theme === 'warrior' ? pal.gold : '#cbded2');
      p.rect(x - 2, y + 3, 2, 4, spec.theme === 'warrior' ? pal.gold : '#92b5a0');
      p.rect(x + 4, y + 4, 3, 3, accent);
      break;
    case 'ring': {
      // 金属圆环：描边 + 外圈 + 内圈暗色，避免只剩一个空心方框。
      p.ellipse(x + 5, y + 6, 5, 5, OUTLINE);
      p.ellipse(x + 5, y + 6, 4, 4, pal.gold);
      p.ellipse(x + 5, y + 6, 2, 2, spec.theme === 'warrior' ? pal.black : pal.apron);
      p.rect(x + 2, y + 3, 2, 1, '#f7edd1');
      break;
    }
    case 'cup':
      block(p, x + 1, y + 2, 8, 7, '#f7edd1');
      p.rect(x + 2, y + 3, 6, 2, pal.trim);
      p.rect(x + 9, y + 4, 2, 2, metal);
      p.rect(x, y + 9, 11, 2, metal);
      break;
    case 'tray':
      p.rect(x, y + 6, 12, 3, metal);
      p.rect(x + 1, y + 7, 10, 1, '#f7edd1');
      block(p, x + 3, y + 1, 6, 6, '#f2e3c4');
      break;
    case 'whisk':
      p.rect(x + 4, y, 3, 6, '#a7764b');
      p.rect(x + 2, y + 6, 7, 5, metal);
      p.rect(x + 3, y + 7, 5, 3, '#f7edd1');
      break;
    case 'shaker': {
      // 双头摇壶：两只圆筒瓶身一高一低，瓶盖用配色滚边区分。
      block(p, x, y + 2, 5, 9, metal);
      block(p, x + 6, y, 5, 10, metal);
      p.rect(x + 1, y + 1, 3, 2, pal.trim);
      p.rect(x + 7, y - 1, 3, 2, pal.trim);
      p.rect(x + 1, y + 3, 1, 7, '#ffffff', 0.5);
      p.rect(x + 7, y + 1, 1, 8, '#ffffff', 0.5);
      p.rect(x + 1, y + 9, 3, 1, pal.apron);
      p.rect(x + 7, y + 8, 3, 1, pal.apron);
      break;
    }
    case 'brush':
      // 焦糖画笔：木柄 + 金箍 + 发光笔尖。
      p.rect(x + 4, y + 4, 3, 8, '#7c4a26');
      p.rect(x + 4, y + 11, 3, 1, '#5a3418');
      p.rect(x + 3, y + 3, 5, 2, pal.gold);
      p.ellipse(x + 5, y, 4, 3, '#f2a93c');
      p.rect(x + 4, y - 1, 2, 1, '#ffe3a0');
      p.rect(x + 8, y + 1, 1, 2, '#ffd27a');
      break;
    case 'book':
      block(p, x + 1, y + 1, 10, 9, pal.trim);
      p.rect(x + 2, y + 2, 8, 7, '#f7edd1');
      p.rect(x + 5, y + 2, 1, 7, pal.trim);
      break;
    default:
      break;
  }
}

function drawFace(p, pal, spec, L, dy, blink) {
  const eyeTop = L.headTop + 11;
  const eyes = spec.face.eyes;
  const height = eyes === 'narrow' ? 4 : 5;
  if (blink || eyes === 'happy') {
    p.rect(L.cx - 6, eyeTop + 2, 4, 1, pal.brow);
    p.rect(L.cx + 2, eyeTop + 2, 4, 1, pal.brow);
  } else {
    for (const x of [L.cx - 6, L.cx + 2]) {
      p.rect(x, eyeTop, 4, height, OUTLINE);
      p.rect(x + 1, eyeTop + 1, 2, height - 1, EYE_WHITE);
      p.rect(x + 1, eyeTop + 2, 2, height - 2, pal.iris);
      p.rect(x + 2, eyeTop + height - 2, 1, 2, pal.pupil);
      p.rect(x + 1, eyeTop + 1, 1, 1, eyes === 'sharp' ? pal.iris : '#ffffff');
    }
  }
  const browW = spec.face.brows === 'thick' ? 2 : 1;
  p.rect(L.headLeft + 4, eyeTop - 2, 5, browW, pal.brow);
  p.rect(L.cx + 2, eyeTop - 2, 5, browW, pal.brow);
  if (spec.face.blush > 0) {
    const w = spec.face.blush >= 2 ? 4 : 3;
    const h = spec.face.blush >= 2 ? 2 : 1;
    p.rect(L.headLeft + 2, eyeTop + 5, w, h, pal.blush);
    p.rect(L.headRight - 5, eyeTop + 5, w, h, pal.blush);
  }
  const mouthY = L.headTop + 18;
  if (spec.face.mouth === 'open') {
    p.rect(L.cx - 1, mouthY, 2, 2, pal.mouth);
    p.rect(L.cx, mouthY + 1, 1, 1, '#f0b3ad');
  } else {
    p.rect(L.cx - 1, mouthY, 2, 1, pal.mouth);
    if (spec.face.mouth === 'smile') {
      p.rect(L.cx - 2, mouthY - 1, 1, 1, pal.mouth);
      p.rect(L.cx + 1, mouthY - 1, 1, 1, pal.mouth);
    }
  }
}

function drawAccessory(p, pal, spec, x, y, dy) {
  const top = y + dy;
  switch (spec.hair.accessory) {
    case 'leaf':
      p.rect(x, top + 3, 4, 3, '#b3cfa3');
      p.rect(x + 3, top + 4, 2, 2, '#c3ddb2');
      break;
    case 'ribbon':
      p.rect(x - 1, top + 2, 6, 3, pal.trim);
      p.rect(x + 1, top + 1, 2, 5, pal.trim);
      break;
    case 'ring':
      p.rect(x - 3, top + 3, 5, 1, pal.gold);
      p.rect(x - 1, top + 2, 2, 3, pal.gold);
      break;
    case 'flower':
      p.rect(x - 1, top + 2, 4, 4, '#f7edd1');
      p.rect(x, top + 3, 2, 2, pal.gold);
      break;
    case 'headband':
      p.rect(x - 10, top + 1, 20, 2, pal.trim);
      p.rect(x - 10, top + 1, 20, 1, pal.gold, 0.5);
      break;
    case 'snowflake':
      p.rect(x, top + 1, 2, 7, '#eaf2ff');
      p.rect(x - 3, top + 3, 8, 2, '#eaf2ff');
      p.rect(x - 1, top + 2, 4, 4, '#bcd7f7', 0.9);
      p.rect(x, top + 3, 2, 2, '#ffffff');
      break;
    default:
      break;
  }
}

/** 正面刘海：五档造型共用同一块发盖，只换额前布块。 */
function drawBangs(p, pal, spec, L, dy) {
  const volume = spec.hair.volume;
  p.rect(L.headLeft - 1, L.headTop + dy, L.headW + 2, 6, OUTLINE);
  p.rect(L.headLeft, L.headTop + 1 + dy, L.headW, 4, pal.hair);
  p.rect(L.headLeft - 1 - volume, L.headTop + 6 + dy, 4 + volume, 9 + spec.hair.length * 4, OUTLINE);
  p.rect(L.headLeft - volume, L.headTop + 7 + dy, 3 + volume, 7 + spec.hair.length * 4, pal.hair);
  p.rect(L.headRight - 3, L.headTop + 6 + dy, 4 + volume, 9 + spec.hair.length * 4, OUTLINE);
  p.rect(L.headRight - 2, L.headTop + 7 + dy, 3 + volume, 7 + spec.hair.length * 4, pal.hair);
  const bangs = spec.hair.bangs;
  const top = L.headTop + dy;
  if (bangs === 'side') {
    p.rect(L.headLeft + 3, top + 5, 8, 3, pal.fringe);
    p.rect(L.headLeft + 11, top + 4, 9, 4, pal.fringe);
  } else if (bangs === 'straight') {
    p.rect(L.headLeft + 2, top + 4, L.headW - 4, 5, pal.fringe);
  } else if (bangs === 'messy') {
    p.rect(L.headLeft + 2, top + 4, L.headW - 4, 4, pal.fringe);
    for (const offset of [4, 10, 16]) p.rect(L.headLeft + offset, top + 8, 3, 3, pal.fringe);
  } else if (bangs === 'parted') {
    p.rect(L.headLeft + 3, top + 5, 7, 4, pal.fringe);
    p.rect(L.cx + 1, top + 5, 7, 4, pal.fringe);
    p.rect(L.cx - 1, top + 4, 2, 2, pal.highlight);
  } else if (bangs === 'none') {
    p.rect(L.headLeft + 3, top + 4, L.headW - 6, 1, pal.fringe);
  }
  p.rect(L.cx - 4, top + 7, 3, 2, pal.highlight);
  drawAccessory(p, pal, spec, L.headRight - 3, top, 0);
}

function drawHairBackFront(p, pal, spec, L, dy) {
  const style = spec.hair.style;
  const length = spec.hair.length;
  const top = L.headTop + dy;
  if (style === 'ponytail-side') {
    const x = L.headRight + 1, y = L.headBottom - 16 + dy, tail = 14 + length * 5;
    block(p, x, y, 4 + spec.hair.volume, tail, pal.hair);
    p.rect(x + 2, y + tail - 3, 3, 3, pal.fringe);
    p.rect(x - 2, y + tail, 2, 5, pal.hair);
  } else if (style === 'curly-side') {
    // 卷马尾：用交错宽度的发团堆出波浪轮廓，比直条更像参考图的大卷。
    const x = L.headRight + 1, y = L.headBottom - 14 + dy;
    const tail = 10 + length * 4;
    const curls = [[0, 0, 7, 5], [2, 4, 6, 5], [-1, 8, 7, 5], [1, 12, 6, tail], [3, 16, 4, Math.max(4, tail - 6)]];
    for (const [ox, oy, width, height] of curls) block(p, x + ox, y + oy, width + spec.hair.volume, height, pal.hair);
    p.rect(x + 4, y + 2, 3, 2, pal.highlight);
    p.rect(x + 3, y + 9, 3, 2, pal.fringe);
  } else if (style === 'ponytail-high') {
    const x = L.cx - 5, y = top - 3, bundle = 9 + length * 3;
    block(p, x, y, 12, bundle, pal.hair);
    p.rect(x + 2, y - 1, 7, 4, pal.highlight);
    p.rect(x + 8, y + 3, 4, 7 + length * 3, pal.hair);
  } else if (style === 'twin-tails') {
    const drop = 8 + length * 5;
    for (const side of [-1, 1]) {
      const x = side < 0 ? L.headLeft - 3 : L.headRight - 1;
      block(p, x, top + 7, 4, drop, pal.hair);
      p.rect(x, top + 5, 4, 3, pal.fringe);
    }
  } else if (style === 'long-loose') {
    block(p, L.headLeft - 2, top + 3, L.headW + 4, 10 + length * 6, pal.hair);
    p.rect(L.headLeft - 2, top + 5, 3, 8 + length * 6, pal.fringe);
    p.rect(L.headRight - 1, top + 5, 3, 8 + length * 6, pal.fringe);
  } else if (style === 'bob') {
    block(p, L.headLeft - 1, top + 4, L.headW + 2, 9 + length * 2, pal.hair);
  } else if (style === 'bun') {
    block(p, L.cx - 4, top - 5, 8, 7, pal.hair);
    p.rect(L.cx - 3, top - 4, 3, 2, pal.highlight);
  }
}

function drawLegs(p, pal, spec, L, dy, phase) {
  const lift = [[0, 0], [1, -1], [0, 0], [-1, 1]][phase] ?? [0, 0];
  const bare = spec.outfit.legs !== 'pants';
  const pantDrop = spec.outfit.legs === 'shorts'
    ? L.hipY + Math.round((FOOT_TOP - L.hipY) * 0.5)
    : FOOT_TOP;
  for (const [offsetX, liftY] of [[-L.legOffset, lift[0]], [L.legOffset, lift[1]]]) {
    const x = L.cx + offsetX - 2;
    block(p, x - 1, L.hipY + dy, 6, FOOT_TOP - L.hipY + 2, bare ? pal.skin : pal.pants);
    p.rect(x - 1, FOOT_TOP + liftY + dy, 6, 4, OUTLINE);
    p.rect(x, FOOT_TOP + 1 + liftY + dy, 4, 3, pal.shoes);
    if (spec.outfit.legs === 'shorts') p.rect(x, pantDrop + dy, 4, FOOT_TOP - pantDrop, pal.skin);
  }
}

function drawWaist(p, pal, spec, L, dy) {
  const y = L.torsoBottom - 4 + dy;
  switch (spec.outfit.waist) {
    case 'belt':
      p.rect(L.torsoLeft, y, L.torsoW, 2, pal.black);
      p.rect(L.cx - 1, y, 3, 2, pal.gold);
      break;
    case 'ribbon':
      p.rect(L.torsoLeft + 2, y, L.torsoW - 4, 2, pal.trim);
      p.rect(L.cx - 3, y - 1, 2, 4, pal.trim);
      p.rect(L.cx + 1, y - 1, 2, 4, pal.trim);
      break;
    case 'sash':
      for (let i = 0; i < L.torsoW - 2; i++) p.rect(L.torsoLeft + 1 + i, y + Math.floor(i / 4), 3, 2, pal.trim);
      break;
    default:
      break;
  }
}

function drawEmblem(p, pal, spec, L, dy) {
  const x = L.cx - 2, y = L.torsoTop + 8 + dy;
  switch (spec.outfit.emblem) {
    case 'buttons':
      p.rect(x, y, 2, 2, pal.gold);
      break;
    case 'badge':
      p.rect(x, y - 1, 4, 4, pal.gold);
      break;
    case 'flower':
      p.rect(x, y, 4, 4, '#f7edd1');
      p.rect(x + 1, y + 1, 2, 2, pal.gold);
      break;
    case 'star':
      p.rect(x + 1, y, 1, 4, pal.gold);
      p.rect(x - 1, y + 1, 5, 1, pal.gold);
      break;
    default:
      break;
  }
}

/** 上衣版型决定围裙/腰带/下摆这些最容易被图片识别的特征。 */
function drawOutfitFront(p, pal, spec, L, dy) {
  const top = spec.outfit.top;
  if (top === 'apron') {
    p.rect(L.torsoLeft + 3, L.torsoTop + 5 + dy, L.torsoW - 6, L.torsoH - 5, pal.apron);
    if (spec.outfit.pocket) p.rect(L.torsoLeft + 5, L.torsoTop + 10 + dy, L.torsoW - 10, 4, pal.pocket);
    p.rect(L.torsoLeft + 4, L.torsoTop + 1 + dy, 2, 5, pal.apron);
    p.rect(L.torsoRight - 6, L.torsoTop + 1 + dy, 2, 5, pal.apron);
    p.rect(L.torsoLeft + 2, L.hipY - 1 + dy, L.torsoW - 4, 5 + spec.outfit.hem, pal.apron);
    p.rect(L.torsoLeft + 3, L.hipY + 3 + spec.outfit.hem + dy, L.torsoW - 6, 2, pal.trim);
  } else if (top === 'vest') {
    p.rect(L.torsoLeft + 1, L.torsoTop + 9 + dy, L.torsoW - 2, 3, pal.trim);
    p.rect(L.cx - 1, L.hipY + 3 + spec.outfit.hem + dy, 3, 2, pal.gold);
  } else if (top === 'jacket') {
    p.rect(L.torsoLeft + 1, L.torsoTop + 1 + dy, 3, L.torsoH - 2, pal.trim);
    p.rect(L.torsoRight - 4, L.torsoTop + 1 + dy, 3, L.torsoH - 2, pal.trim);
    p.rect(L.cx - 1, L.torsoTop + 2 + dy, 2, L.torsoH - 4, pal.shirt);
    p.rect(L.torsoLeft + 1, L.hipY - 2 + dy, L.torsoW - 2, 3, pal.trim);
  } else if (top === 'dress') {
    p.rect(L.cx - 3, L.torsoTop + 1 + dy, 6, 3, pal.trim);
    p.rect(L.torsoLeft - 2, L.hipY - 2 + dy, L.torsoW + 4, 5 + spec.outfit.hem * 2, pal.apron);
    p.rect(L.torsoLeft - 2, L.hipY + 2 + spec.outfit.hem * 2 + dy, L.torsoW + 4, 2, pal.trim);
  } else {
    p.rect(L.cx - 3, L.torsoTop + 1 + dy, 6, 2, pal.trim);
    p.rect(L.torsoLeft + 2, L.torsoBottom - 2 + dy, L.torsoW - 4, 2, pal.pants);
  }
  drawWaist(p, pal, spec, L, dy);
  drawEmblem(p, pal, spec, L, dy);
}

function drawArmsFront(p, pal, spec, L, dy, swing) {
  const long = spec.outfit.sleeves === 'long';
  const fill = L.armH - 2;
  block(p, L.torsoLeft - 5, L.armY + dy, 7, L.armH, pal.shirt);
  block(p, L.torsoRight - 2, L.armY + dy - swing, 7, L.armH, pal.shirt);
  if (!long) {
    const bareTop = L.armY + 1 + Math.round(fill * 0.55);
    p.rect(L.torsoLeft - 4, bareTop + dy, 5, L.armY + fill - bareTop, pal.skin);
    p.rect(L.torsoRight - 1, bareTop + dy - swing, 5, L.armY + fill - bareTop, pal.skin);
  }
  p.rect(L.torsoLeft - 4, L.hipY - 1 + dy, 5, 5, OUTLINE);
  p.rect(L.torsoLeft - 3, L.hipY + dy, 3, 3, pal.skin);
  p.rect(L.torsoRight - 1, L.hipY - 1 + dy - swing, 5, 5, OUTLINE);
  p.rect(L.torsoRight, L.hipY + dy - swing, 3, 3, pal.skin);
}

function drawFront(p, pal, spec, L, { bob, phase, attack, blink }) {
  const dy = -bob;
  const swing = attack >= 0 ? [0, 2, 3, 0][attack] : [0, -1, 0, 1][phase] ?? 0;
  drawHairBackFront(p, pal, spec, L, dy);
  drawLegs(p, pal, spec, L, dy, phase);
  block(p, L.torsoLeft, L.torsoTop + dy, L.torsoW, L.torsoH, pal.shirt);
  drawOutfitFront(p, pal, spec, L, dy);
  drawArmsFront(p, pal, spec, L, dy, swing);
  block(p, L.headLeft, L.headTop + dy, L.headW, L.headH, pal.skin);
  p.rect(L.headLeft - 3, L.headTop + 12 + dy, 4, 5, OUTLINE);
  p.rect(L.headLeft - 2, L.headTop + 13 + dy, 2, 3, pal.skin);
  p.rect(L.headRight - 1, L.headTop + 12 + dy, 4, 5, OUTLINE);
  p.rect(L.headRight, L.headTop + 13 + dy, 2, 3, pal.skin);
  drawBangs(p, pal, spec, L, dy);
  drawFace(p, pal, spec, L, dy, blink);
  const anchor = attack >= 0
    ? [[33, 22], [36, 29], [38, 37], [35, 40]][attack]
    : [35, 38 + swing];
  drawTool(p, anchor[0] + (L.torsoRight - 33), anchor[1] + (L.hipY - 41) + dy, spec, pal);
  if (attack === 1 || attack === 2) {
    p.rect(42, 26 + dy, 3, 1, '#fff8e0');
    p.rect(44, 29 + dy, 2, 1, '#fff1c8', 0.9);
    p.rect(40, 33 + dy, 3, 1, '#fff8e0', 0.8);
  }
}

function drawHairBackBack(p, pal, spec, L, dy) {
  const style = spec.hair.style, length = spec.hair.length;
  const top = L.headTop + dy;
  if (style === 'ponytail-side') {
    block(p, L.headRight + 1, L.headBottom - 18 + dy, 6, 18 + length * 2, pal.hair);
    p.rect(L.headRight - 1, L.headBottom - 2 + dy, 4, 7, OUTLINE);
    p.rect(L.headRight, L.headBottom - 1 + dy, 2, 5, pal.fringe);
  } else if (style === 'curly-side') {
    const x = L.headRight + 1, y = L.headBottom - 18 + dy;
    const tail = 8 + length * 4;
    const curls = [[0, 0, 8, 6], [2, 5, 7, 6], [-1, 10, 8, 6], [2, 15, 6, tail]];
    for (const [ox, oy, width, height] of curls) block(p, x + ox, y + oy, width + spec.hair.volume, height, pal.hair);
    p.rect(x + 4, y + 2, 3, 2, pal.highlight);
    p.rect(x + 3, y + 11, 3, 2, pal.fringe);
  } else if (style === 'ponytail-high') {
    block(p, L.cx - 4, top - 4, 10, 12 + length, pal.hair);
    p.rect(L.cx - 2, top - 4, 5, 3, pal.highlight);
  } else if (style === 'twin-tails') {
    for (const side of [-1, 1]) block(p, L.cx + side * 9 - 2, top + 6, 5, 9 + length * 4, pal.hair);
  }
  if (style === 'long-loose' || style === 'bob') {
    p.rect(L.headLeft - 1, top + 4, L.headW + 2, 8 + length * 5, pal.hair);
  }
  if (style === 'bun') block(p, L.cx - 4, top - 5, 8, 7, pal.hair);
}

function drawBack(p, pal, spec, L, { bob, phase, attack }) {
  const dy = -bob;
  const swing = attack >= 0 ? [0, 2, 3, 0][attack] : [0, -1, 0, 1][phase] ?? 0;
  drawHairBackBack(p, pal, spec, L, dy);
  drawLegs(p, pal, spec, L, dy, phase);
  block(p, L.torsoLeft, L.torsoTop + dy, L.torsoW, L.torsoH, pal.shirt);
  if (spec.outfit.top === 'apron') {
    p.rect(L.torsoLeft + 2, L.hipY - 2 + dy, L.torsoW - 4, 6 + spec.outfit.hem, pal.apron);
    p.rect(L.torsoLeft + 4, L.torsoTop + 1 + dy, 2, L.torsoH - 5, pal.apron);
    p.rect(L.torsoRight - 6, L.torsoTop + 1 + dy, 2, L.torsoH - 5, pal.apron);
    if (spec.outfit.pocket) p.rect(L.cx - 3, L.torsoTop + 7 + dy, 6, 3, pal.pocket);
  } else if (spec.outfit.top === 'dress') {
    p.rect(L.torsoLeft - 2, L.hipY - 2 + dy, L.torsoW + 4, 5 + spec.outfit.hem * 2, pal.apron);
  } else if (spec.outfit.top === 'vest' || spec.outfit.top === 'jacket') {
    p.rect(L.torsoLeft + 1, L.torsoTop + 9 + dy, L.torsoW - 2, 3, pal.trim);
    p.rect(L.cx - 2, L.torsoTop + 7 + dy, 4, 4, pal.black);
    p.rect(L.cx - 1, L.hipY + 3 + spec.outfit.hem + dy, 3, 2, pal.gold);
  } else {
    p.rect(L.cx - 3, L.torsoTop + 1 + dy, 6, 2, pal.trim);
  }
  drawWaist(p, pal, spec, L, dy);
  block(p, L.torsoLeft - 5, L.armY + dy, 7, L.armH + 1, pal.shirt, 1);
  block(p, L.torsoRight - 2, L.armY + dy - swing, 7, L.armH + 1, pal.shirt, 1);
  block(p, L.headLeft, L.headTop + dy, L.headW, L.headH, pal.hair);
  p.rect(L.headLeft + 2, L.headTop + 4 + dy, L.headW - 4, 4, pal.fringe);
  p.rect(L.headLeft + 3, L.headTop + 6 + dy, 6, 2, pal.highlight);
  p.rect(L.headLeft - 3, L.headTop + 12 + dy, 4, 5, OUTLINE);
  p.rect(L.headLeft - 2, L.headTop + 13 + dy, 2, 3, pal.skin);
  p.rect(L.headRight - 1, L.headTop + 12 + dy, 4, 5, OUTLINE);
  p.rect(L.headRight, L.headTop + 13 + dy, 2, 3, pal.skin);
  if (spec.hair.accessory === 'leaf') {
    p.rect(L.cx - 2, L.headTop + 2 + dy, 4, 3, '#b3cfa3');
    p.rect(L.cx + 1, L.headTop + 3 + dy, 2, 2, '#c3ddb2');
  } else if (spec.hair.accessory !== 'none') {
    drawAccessory(p, pal, spec, L.cx + 8, L.headTop, dy);
  }
  const anchor = attack >= 0
    ? [[32, 22], [35, 29], [37, 37], [34, 40]][attack]
    : [34, 38 + swing];
  drawTool(p, anchor[0] + (L.torsoRight - 33), anchor[1] + (L.hipY - 41) + dy, spec, pal);
}

function drawSideBangs(p, pal, spec, L, headTop) {
  // 侧面只露出前额一绺，靠 faceEdge 对齐鼻尖。
  const bangs = spec.hair.bangs;
  if (bangs === 'none') return;
  if (bangs === 'straight' || bangs === 'messy') {
    p.rect(L.headLeft + 4, headTop + 5, L.headW - 6, 4, pal.fringe);
    if (bangs === 'messy') p.rect(L.cx + 5, headTop + 9, 3, 3, pal.fringe);
  } else if (bangs === 'parted') {
    p.rect(L.headLeft + 5, headTop + 5, 5, 3, pal.fringe);
    p.rect(L.cx + 2, headTop + 5, 6, 3, pal.fringe);
  } else {
    p.rect(L.cx + 3, headTop + 5, 8, 3, pal.fringe);
  }
  p.rect(L.cx + 5, headTop + 7, 2, 2, pal.highlight);
}

function drawSide(p, pal, spec, L, { bob, phase, attack, blink }) {
  const dy = -bob;
  const step = attack >= 0 ? [0, 1, 2, 1][attack] : [0, 1, 0, -1][phase] ?? 0;
  const swing = attack >= 0 ? [0, 2, 3, 0][attack] : -step;
  const style = spec.hair.style, length = spec.hair.length;
  const headTop = L.headTop + dy;
  if (style === 'ponytail-side') {
    block(p, 8, headTop + 6, 10, 11 + length * 3, pal.hair);
    block(p, 7, headTop + 10, 4, 6 + length, pal.fringe);
  } else if (style === 'curly-side') {
    block(p, 11, headTop + 4, 8, 9 + length * 2, pal.hair);
    block(p, 8, headTop + 10, 8, 9 + length * 2, pal.hair);
    block(p, 10, headTop + 17, 6, 5 + length, pal.hair);
    p.rect(13, headTop + 6, 3, 2, pal.highlight);
    p.rect(9, headTop + 15, 3, 2, pal.fringe);
  } else if (style === 'ponytail-high') {
    block(p, 12, headTop - 3, 9, 11 + length, pal.hair);
    p.rect(14, headTop - 4, 5, 3, pal.highlight);
  } else if (style === 'long-loose' || style === 'bob') {
    block(p, 12, headTop + 2, 9, 10 + length * 4, pal.hair);
  } else if (style === 'twin-tails') {
    block(p, 10, headTop + 7, 6, 8 + length * 4, pal.hair);
  } else if (style === 'bun') {
    block(p, 12, headTop - 4, 8, 7, pal.hair);
  }
  for (const [x, offset] of [[21, step], [26, -step]]) {
    const bare = spec.outfit.legs !== 'pants';
    p.rect(x - 1, L.hipY + dy, 6, FOOT_TOP - L.hipY + 2, OUTLINE);
    p.rect(x, L.hipY + 1 + dy, 4, FOOT_TOP - L.hipY, bare ? pal.skin : pal.pants);
    p.rect(x - 1 + Math.sign(offset), FOOT_TOP + dy, 7, 4, OUTLINE);
    p.rect(x + Math.sign(offset), FOOT_TOP + 1 + dy, 5, 3, pal.shoes);
  }
  block(p, L.torsoLeft, L.torsoTop + dy, L.torsoW, L.torsoH, pal.shirt);
  if (spec.outfit.top === 'apron') {
    p.rect(L.torsoLeft + 1, L.torsoTop + 5 + dy, L.torsoW - 4, L.torsoH - 5, pal.apron);
    if (spec.outfit.pocket) p.rect(L.torsoLeft + 3, L.torsoTop + 10 + dy, L.torsoW - 8, 4, pal.pocket);
    p.rect(L.torsoLeft + 1, L.hipY - 1 + dy, L.torsoW - 2, 5 + spec.outfit.hem, pal.apron);
  } else if (spec.outfit.top === 'vest' || spec.outfit.top === 'jacket') {
    p.rect(L.torsoLeft + 1, L.torsoTop + 9 + dy, L.torsoW - 2, 3, pal.trim);
    p.rect(L.cx, L.torsoTop + 8 + dy, 3, 4, pal.gold);
  } else if (spec.outfit.top === 'dress') {
    p.rect(L.torsoLeft - 1, L.hipY - 2 + dy, L.torsoW + 3, 5 + spec.outfit.hem * 2, pal.apron);
  }
  drawWaist(p, pal, spec, L, dy);
  drawEmblem(p, pal, spec, L, dy);
  // 后臂在前臂之下，挥击时两臂反向摆动。
  p.rect(L.torsoLeft - 3, L.armY + dy + swing, 6, L.armH - 1, OUTLINE);
  p.rect(L.torsoLeft - 2, L.armY + 1 + dy + swing, 4, L.armH - 3, pal.shirt);
  block(p, L.torsoRight - 5, L.armY + dy - swing, 7, L.armH, pal.shirt);
  p.rect(L.torsoRight - 4, L.hipY - 1 + dy - swing, 5, 5, OUTLINE);
  p.rect(L.torsoRight - 3, L.hipY + dy - swing, 3, 3, pal.skin);
  block(p, L.headLeft, headTop, L.headW, L.headH, pal.skin);
  p.rect(L.headRight - 1, L.headTop + 11 + dy, 4, 5, OUTLINE);
  p.rect(L.headRight, L.headTop + 12 + dy, 2, 3, pal.skin);
  p.rect(L.headLeft - 2, headTop + 2, 6, L.headH - 5, OUTLINE);
  p.rect(L.headLeft - 1, headTop + 3, 4, L.headH - 7, pal.hair);
  p.rect(L.headLeft + 3, headTop + 3, L.headW - 4, 5, OUTLINE);
  p.rect(L.headLeft + 4, headTop + 4, L.headW - 6, 3, pal.hair);
  drawSideBangs(p, pal, spec, L, headTop);
  if (blink || spec.face.eyes === 'happy') {
    p.rect(L.eyeX, L.headTop + 13 + dy, 4, 1, pal.brow);
  } else {
    const narrow = spec.face.eyes === 'narrow';
    p.rect(L.eyeX, L.headTop + 11 + dy, 4, narrow ? 4 : 5, OUTLINE);
    p.rect(L.eyeX + 1, L.headTop + 12 + dy, 2, narrow ? 3 : 4, EYE_WHITE);
    p.rect(L.eyeX + 1, L.headTop + 13 + dy, 2, narrow ? 2 : 3, pal.iris);
    p.rect(L.eyeX + 2, L.headTop + 14 + dy, 1, 2, pal.pupil);
  }
  p.rect(L.eyeX, L.headTop + 9 + dy, 4, spec.face.brows === 'thick' ? 2 : 1, pal.brow);
  if (spec.face.blush > 0) p.rect(L.eyeX, L.headTop + 16 + dy, spec.face.blush >= 2 ? 4 : 3, 1, pal.blush);
  p.rect(L.faceEdge - 4, L.headTop + 18 + dy, 3, spec.face.mouth === 'open' ? 2 : 1, pal.mouth);
  const anchor = attack >= 0
    ? [[31, 22], [35, 28], [38, 36], [35, 40]][attack]
    : [33, 38 + swing];
  drawTool(p, anchor[0] + (L.torsoRight - 33), anchor[1] + (L.hipY - 41) + dy, spec, pal);
  if (attack === 1 || attack === 2) {
    p.rect(41, 24 + dy, 3, 1, '#fff8e0');
    p.rect(43, 28 + dy, 2, 1, '#fff1c8', 0.9);
    p.rect(40, 32 + dy, 3, 1, '#fff8e0', 0.8);
  }
}

/** 帧列表只带 spec 引用，切帧时靠 key 命中 UV。 */
export function heroFrameList(character, colors = character.colors) {
  const spec = resolveSpec({ ...character, colors: { ...character.colors, ...colors } });
  const list = [];
  for (const dir of HERO_DIRECTIONS) {
    for (const [action, count] of Object.entries(HERO_ACTIONS)) {
      for (let index = 0; index < count; index++) {
        list.push({ key: `${dir}:${action}:${index}`, dir, action, index, characterId: character.id, colors, spec });
      }
    }
  }
  return list;
}

export function drawHeroFrame(painter, frame) {
  const { dir, action, index } = frame;
  const spec = frame.spec ?? resolveSpec({ id: frame.characterId, colors: frame.colors });
  const pal = resolvePalette(spec);
  const p = dir === 'left' ? painter.mirrored(HERO_CELL.width) : painter;
  const blink = action === 'idle' && index === 1;
  const bob = action === 'idle' ? index : action === 'walk' ? [0, 1, 0, 0][index] : 0;
  const phase = action === 'walk' ? index : 0;
  const attack = action === 'attack' ? index : -1;
  const state = { bob, phase, attack, blink };
  const L = heroLayout(spec);
  if (dir === 'up') drawBack(p, pal, spec, L, state);
  else if (dir === 'right' || dir === 'left') drawSide(p, pal, spec, sideLayout(L), state);
  else drawFront(p, pal, spec, L, state);
}
