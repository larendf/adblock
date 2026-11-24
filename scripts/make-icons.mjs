// Draws the shield icons (on = green, off = grey) as PNGs. Zero dependencies.
// Run: node scripts/make-icons.mjs
import { writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SIZES = [16, 32, 48, 128];
const COLORS = { on: [22, 163, 74], off: [156, 163, 175] };
const SS = 4; // supersampling per axis

// Shape in unit coordinates (0..1). Returns 0 = outside, 1 = shield, 2 = white bar.
function shape(x, y) {
  const top = 0.06, bend = 0.52, bottom = 0.95, half = 0.4;
  if (y < top || y > bottom) return 0;
  let hw = half;
  if (y > bend) {
    const t = (y - bend) / (bottom - bend);
    hw = half * Math.sqrt(Math.max(0, 1 - t * t));
  }
  const dx = Math.abs(x - 0.5);
  if (dx > hw) return 0;
  // White "block" bar across the middle.
  if (Math.abs(y - 0.45) < 0.075 && dx < 0.24) return 2;
  return 1;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

function png(size, rgb) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      let shield = 0, bar = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) {
          const v = shape((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size);
          if (v === 1) shield++;
          else if (v === 2) bar++;
        }
      const n = SS * SS;
      const cover = (shield + bar) / n;
      const white = cover ? bar / (shield + bar) : 0;
      const o = py * (size * 4 + 1) + 1 + px * 4;
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round(rgb[c] * (1 - white) + 255 * white);
      raw[o + 3] = Math.round(cover * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

for (const [state, rgb] of Object.entries(COLORS))
  for (const size of SIZES) writeFileSync(join(root, `icons/${state}-${size}.png`), png(size, rgb));
console.log(`wrote ${SIZES.length * 2} icons`);
