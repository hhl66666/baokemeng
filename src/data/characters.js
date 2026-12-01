import xiaoman from './characters/xiaoman.js';
import xiaolong from './characters/xiaolong.js';
import { STUDIO_CHARACTERS } from './characters/_studio.js';

export const CORE_CHARACTERS = { xiaoman, xiaolong };
// 工坊发布的 spec 与内置角色共用同一套绘制与换装管线。
export const CHARACTERS = { ...CORE_CHARACTERS, ...STUDIO_CHARACTERS };
export const STUDIO_CHARACTER_IDS = Object.keys(STUDIO_CHARACTERS);
export const DEFAULT_CHARACTER = CHARACTERS.xiaoman;
