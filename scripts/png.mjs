import { writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';

// 只依赖 node:zlib 的极简 PNG 编码，用于在无浏览器、无 canvas 依赖时自检像素图。
const TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let value = n;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[n] = value;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) crc = TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** pixels 为 RGBA 顺序、长度 width*height*4 的缓冲。 */
export function encodePng({ width, height, pixels }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // 不做行内滤波，像素图本来就平坦
    Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function writePng(file, size) {
  writeFileSync(file, encodePng(size));
}

export function hexToRgba(value) {
  const hex = String(value).replace('#', '');
  const full = hex.length === 3 ? hex.split('').map(ch => ch + ch).join('') : hex.padEnd(8, 'ff').slice(0, 8);
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16), parseInt(full.slice(6, 8), 16)];
}

/** 把 Painter 收集的矩形栅格化，等价于浏览器里的 fillRect 结果。 */
export function rasterizeRects({ width, height, rects, scale = 1, background = null }) {
  const w = width * scale, h = height * scale;
  const pixels = new Uint8Array(w * h * 4);
  if (background) {
    const [r, g, b, a] = hexToRgba(background);
    for (let i = 0; i < pixels.length; i += 4) { pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b; pixels[i + 3] = a; }
  }
  for (const rect of rects) {
    const [r, g, b, a] = hexToRgba(rect.color);
    const alpha = Math.round(Math.min(1, rect.alpha ?? 1) * a);
    const x0 = Math.round(rect.x * scale), y0 = Math.round(rect.y * scale);
    const x1 = Math.round((rect.x + rect.width) * scale), y1 = Math.round((rect.y + rect.height) * scale);
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
        const i = (y * w + x) * 4;
        const source = alpha / 255, target = pixels[i + 3] / 255;
        const out = source + target * (1 - source);
        if (out <= 0) continue;
        pixels[i] = Math.round((r * source + pixels[i] * target * (1 - source)) / out);
        pixels[i + 1] = Math.round((g * source + pixels[i + 1] * target * (1 - source)) / out);
        pixels[i + 2] = Math.round((b * source + pixels[i + 2] * target * (1 - source)) / out);
        pixels[i + 3] = Math.round(out * 255);
      }
    }
  }
  return { width: w, height: h, pixels };
}

/** 从 PNG 里读回 RGBA，供特征提取脚本与测试使用。 */
export function decodePng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('不是 PNG 文件');
  let offset = 8;
  const idat = [];
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) throw new Error('仅支持 8 位 RGBA/RGB PNG');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  const pixels = new Uint8Array(width * height * 4);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride));
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? line[x - channels] : 0;
      const up = previous[x];
      const upLeft = x >= channels ? previous[x - channels] : 0;
      if (filter === 1) line[x] = (line[x] + left) & 0xff;
      else if (filter === 2) line[x] = (line[x] + up) & 0xff;
      else if (filter === 3) line[x] = (line[x] + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        line[x] = (line[x] + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 0xff;
      }
    }
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      pixels[i] = line[x * channels];
      pixels[i + 1] = line[x * channels + 1];
      pixels[i + 2] = line[x * channels + 2];
      pixels[i + 3] = channels === 4 ? line[x * channels + 3] : 255;
    }
    previous = line;
  }
  return { width, height, data: pixels };
}
