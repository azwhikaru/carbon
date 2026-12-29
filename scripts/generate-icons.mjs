import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePngRgba(size, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // no filter
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// Signed distance to rounded rectangle centered at (0,0)
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

// Signed distance to line segment from (ax, ay) to (bx, by)
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function renderCarbonIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = size <= 32 ? 4 : 2;
  const invS = 1 / samples;
  const aa = 0.018;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          // Normalized coords in [-0.5, 0.5]
          const u = (x + (sx + 0.5) * invS) / size - 0.5;
          const v = (y + (sy + 0.5) * invS) / size - 0.5;

          const bgDist = sdRoundedBox(u, v, 0.45, 0.45, 0.145);
          const bgAlpha = 1 - smoothstep(-aa, aa, bgDist);

          if (bgAlpha <= 0) continue;

          // Subtle vertical monochrome gradient on deep charcoal squircle
          const grad = clamp01(0.5 - v);
          let cr = 24 + grad * 10; // #18181b -> #222226
          let cg = 24 + grad * 10;
          let cb = 27 + grad * 11;

          // Crisp geometric downward arrow + base tray mark
          const dShaft = sdSegment(u, v, 0, -0.22, 0, 0.105) - 0.044;
          const dLeft = sdSegment(u, v, -0.165, -0.02, 0, 0.145) - 0.041;
          const dRight = sdSegment(u, v, 0.165, -0.02, 0, 0.145) - 0.041;
          const dBase = sdSegment(u, v, -0.21, 0.255, 0.21, 0.255) - 0.036;

          const markDist = Math.min(dShaft, dLeft, dRight, dBase);
          const markAlpha = 1 - smoothstep(-0.012, 0.012, markDist);

          cr = cr * (1 - markAlpha) + 250 * markAlpha;
          cg = cg * (1 - markAlpha) + 250 * markAlpha;
          cb = cb * (1 - markAlpha) + 250 * markAlpha;

          rAcc += cr * bgAlpha;
          gAcc += cg * bgAlpha;
          bAcc += cb * bgAlpha;
          aAcc += bgAlpha;
        }
      }

      const norm = samples * samples;
      const a = aAcc / norm;
      const idx = (y * size + x) * 4;
      if (a > 0) {
        rgba[idx] = Math.round(clamp01(rAcc / aAcc / 255) * 255);
        rgba[idx + 1] = Math.round(clamp01(gAcc / aAcc / 255) * 255);
        rgba[idx + 2] = Math.round(clamp01(bAcc / aAcc / 255) * 255);
        rgba[idx + 3] = Math.round(clamp01(a) * 255);
      }
    }
  }

  return encodePngRgba(size, rgba);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;

  for (let i = 0; i < entries.length; i++) {
    const { size, data } = entries[i];
    const base = i * 16;
    dir[base] = size >= 256 ? 0 : size;
    dir[base + 1] = size >= 256 ? 0 : size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4); // planes
    dir.writeUInt16LE(32, base + 6); // bpp
    dir.writeUInt32LE(data.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += data.length;
  }

  return Buffer.concat([header, dir, ...entries.map((e) => e.data)]);
}

function writeFile(relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

const cache = new Map();
const getPng = (size) => {
  if (!cache.has(size)) cache.set(size, renderCarbonIcon(size));
  return cache.get(size);
};

writeFile("src-tauri/icons/32x32.png", getPng(32));
writeFile("src-tauri/icons/128x128.png", getPng(128));
writeFile("src-tauri/icons/128x128@2x.png", getPng(256));
writeFile("src-tauri/icons/icon.png", getPng(512));
writeFile(
  "src-tauri/icons/icon.ico",
  encodeIco([
    { size: 16, data: getPng(16) },
    { size: 32, data: getPng(32) },
    { size: 48, data: getPng(48) },
    { size: 256, data: getPng(256) },
  ])
);

writeFile("extension/icons/icon16.png", getPng(16));
writeFile("extension/icons/icon32.png", getPng(32));
writeFile("extension/icons/icon48.png", getPng(48));
writeFile("extension/icons/icon128.png", getPng(128));

console.log("Generated Carbon icons successfully.");
