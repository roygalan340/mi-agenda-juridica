// Generates PWA/desktop icons for "Mi Agenda Jurídica" without external deps.
// Draws a gold scales-of-justice motif on the brand navy background.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ---------- Minimal PNG encoder (RGBA, 8-bit, filter 0) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePNG(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(
      raw,
      y * (1 + width * 4) + 1,
    );
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- Canvas ----------
const NAVY = [0x10, 0x23, 0x3f, 0xff];
const GOLD = [0xd9, 0xaf, 0x6a, 0xff];
const IVORY = [0xf4, 0xec, 0xda, 0xff];

class Canvas {
  constructor(size) {
    this.size = size;
    this.px = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      this.px[i * 4] = NAVY[0];
      this.px[i * 4 + 1] = NAVY[1];
      this.px[i * 4 + 2] = NAVY[2];
      this.px[i * 4 + 3] = 0xff;
    }
  }
  set(x, y, color) {
    const s = this.size;
    if (x < 0 || y < 0 || x >= s || y >= s) return;
    const i = (y * s + x) * 4;
    this.px[i] = color[0];
    this.px[i + 1] = color[1];
    this.px[i + 2] = color[2];
    this.px[i + 3] = color[3];
  }
  // Filled circle
  disc(cx, cy, r, color) {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) {
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r * r) this.set(x, y, color);
      }
    }
  }
  // Thick line segment (drawn as overlapping discs)
  line(x0, y0, x1, y1, w, color) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.disc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w / 2, color);
    }
  }
  // Ellipse outline approximated by segments
  ellipseOutline(cx, cy, rx, ry, w, color) {
    const n = Math.max(48, Math.floor((rx + ry) / 2));
    let px = cx + rx;
    let py = cy;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = cx + rx * Math.cos(a);
      const y = cy + ry * Math.sin(a);
      this.line(px, py, x, y, w, color);
      px = x;
      py = y;
    }
  }
  // Filled trapezoid base (scanline fill of polygon)
  polygon(points, color) {
    const ys = points.map((p) => p[1]);
    const minY = Math.floor(Math.min(...ys));
    const maxY = Math.ceil(Math.max(...ys));
    for (let y = minY; y <= maxY; y++) {
      const xs = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        for (let x = Math.ceil(xs[i]); x <= xs[i + 1]; x++) this.set(x, y, color);
      }
    }
  }
}

// ---------- Draw scales of justice in 512 design space ----------
function drawScales(c, cx, cy, s, color) {
  // s = overall scale; coordinates authored for a 512 box centered at cx,cy
  const X = (v) => cx + v * s;
  const Y = (v) => cy + v * s;
  const w = (v) => Math.max(2, v * s);

  // Top finial
  c.disc(X(0), Y(-150), 10 * s, color);
  // Vertical pole
  c.line(X(0), Y(-140), X(0), Y(150), w(10), color);
  // Crossbeam
  c.line(X(-150), Y(-120), X(150), Y(-120), w(9), color);
  // Beam end caps
  c.disc(X(-150), Y(-120), 7 * s, color);
  c.disc(X(150), Y(-120), 7 * s, color);
  // Chains from beam ends to pans (two per side)
  const panY = Y(40);
  const panRX = 62 * s;
  const panRY = 26 * s;
  for (const side of [-1, 1]) {
    const bx = X(side * 150);
    for (const off of [-30, 30]) {
      c.line(bx, Y(-120), X(side * (150 + off * 0.35)), panY - panRY * 0.9, w(4), color);
    }
    c.ellipseOutline(X(side * 128), panY, panRX, panRY, w(7), color);
  }
  // Center hook below beam
  c.line(X(0), Y(-120), X(0), Y(-80), w(7), color);
  // Base: stepped trapezoid
  const base = [
    [X(-95), Y(150)],
    [X(95), Y(150)],
    [X(60), Y(190)],
    [X(-60), Y(190)],
  ];
  c.polygon(base, color);
  // Foot line
  c.line(X(-140), Y(150), X(140), Y(150), w(8), color);
}

function render(size, { maskable = false } = {}) {
  const c = new Canvas(size);
  const cx = size / 2;
  const cy = size / 2;
  // Maskable icons keep critical content inside the central 80% safe circle.
  const s = maskable ? size / 640 : size / 512;
  drawScales(c, cx, cy, s, maskable ? GOLD : IVORY);
  return c.px;
}

const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });
mkdirSync(join(root, 'build'), { recursive: true });

const jobs = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-192.png', 192, { maskable: true }],
  ['icon-maskable-512.png', 512, { maskable: true }],
];
for (const [name, size, opts] of jobs) {
  writeFileSync(join(outDir, name), encodePNG(size, size, render(size, opts)));
  console.log('wrote', join('public', 'icons', name));
}

// Desktop icon: ICO container (Vista+ supports embedded PNG) at 256x256,
// plus 48/32/16 BMP-free PNG entries are unnecessary — single 256 PNG is fine.
function encodeICO(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 2); // type: icon
  header.writeUInt16LE(1, 4); // count
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size; // width (0 = 256)
  entry[1] = size >= 256 ? 0 : size; // height
  entry[2] = 0; // palette
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12); // offset = 6 + 16
  return Buffer.concat([header, entry, pngBuf]);
}

const png256 = encodePNG(256, 256, render(256, {}));
writeFileSync(join(root, 'build', 'icon.ico'), encodeICO(png256, 256));
console.log('wrote build/icon.ico');
