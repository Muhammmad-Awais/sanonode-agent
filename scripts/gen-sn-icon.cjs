// Generates 'SN' monogram PNG icon for PWA using only Node built-ins.

const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function crc32(buf) {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])) >>> 0, 0);
  return Buffer.concat([len, t, data, crc]);
}

function createIcon(size) {
  // 32-bit RGBA background is theme orange (#d6531b)
  const bg = [214, 83, 27, 255];
  const fg = [255, 255, 255, 255]; // White SN
  const buffer = Buffer.alloc(size * size * 4);

  for (let i = 0; i < buffer.length; i += 4) {
    buffer[i] = bg[0];
    buffer[i+1] = bg[1];
    buffer[i+2] = bg[2];
    buffer[i+3] = bg[3];
  }

  // Draw crude 'SN' monogram by setting pixels
  const drawPixel = (x, y) => {
    if (x >= 0 && x < size && y >= 0 && y < size) {
      const idx = (y * size + x) * 4;
      buffer[idx] = fg[0]; buffer[idx+1] = fg[1]; buffer[idx+2] = fg[2]; buffer[idx+3] = fg[3];
    }
  };

  // 'S' (simplified)
  const s = size / 4;
  for(let x=s; x<3*s; x++) { drawPixel(x, s); drawPixel(x, 2*s); drawPixel(x, 3*s); }
  for(let y=s; y<2*s; y++) drawPixel(s, y);
  for(let y=2*s; y<3*s; y++) drawPixel(3*s-1, y);

  // 'N'
  const offset = 4 * s;
  for(let y=s; y<4*s; y++) { drawPixel(offset, y); drawPixel(offset+2*s, y); }
  for(let i=0; i<2*s; i++) drawPixel(offset+i, s+i);

  const rows = [];
  for (let y = 0; y < size; y++) {
    rows.push(0);
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      rows.push(buffer[idx], buffer[idx+1], buffer[idx+2], buffer[idx+3]);
    }
  }

  const raw = Buffer.from(rows);
  const compressed = zlib.deflateSync(raw, { level: 9 });

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const sig = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
}

for (const size of [192, 512]) {
  fs.writeFileSync(path.resolve('public', `pwa-icon-${size}.png`), createIcon(size));
  console.log(`wrote public/pwa-icon-${size}.png`);
}
