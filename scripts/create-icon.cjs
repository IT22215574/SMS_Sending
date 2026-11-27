// Deterministic vector-style app mark rendered to PNG without extra dependencies.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const size = 512;
const pixels = Buffer.alloc((size * 4 + 1) * size);
function color(x, y) {
  const cx = Math.max(126, Math.min(386, x));
  const cy = Math.max(126, Math.min(386, y));
  if ((x - cx) ** 2 + (y - cy) ** 2 > 98 ** 2) return [0, 0, 0, 0];
  const distance = (x - 241) ** 2 + (y - 259) ** 2;
  const ring = distance < 125 ** 2 && distance > 70 ** 2;
  const opening = x > 243 && y > 265 && y < 303;
  const bar = x > 145 && x < 365 && y > 232 && y < 275;
  if ((x - 374) ** 2 + (y - 230) ** 2 < 25 ** 2) return [165, 213, 255, 255];
  if ((ring && !opening) || bar) return [255, 255, 255, 255];
  return [56, 98, 222, 255];
}
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const total = [0, 0, 0, 0];
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const sample = color(x + sx / 4, y + sy / 4);
      for (let c = 0; c < 4; c++) total[c] += sample[c];
    }
    for (let c = 0; c < 4; c++) pixels[y * (size * 4 + 1) + 1 + x * 4 + c] = Math.round(total[c] / 16);
  }
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(name, data) {
  const type = Buffer.from(name);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([length, type, data, checksum]);
}
const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
fs.mkdirSync(path.join(__dirname, '../build'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '../build/icon.png'), png);
