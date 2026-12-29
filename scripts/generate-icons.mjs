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
    raw[y * (stride + 1)] = 0;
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

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Backgroundless flat Graphene-style hexagonal Carbon lattice mark (#737B84)
function renderCarbonIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = size <= 64 ? 4 : 2;
  const invS = 1 / samples;
  const aa = Math.max(0.004, 0.7 / size);

  const fgR = 0x73;
  const fgG = 0x7b;
  const fgB = 0x84;

  const isTiny = size <= 24;
  const R = 0.235;
  const R_OUT = 0.415;
  const ringBondHalf = isTiny ? 0.030 : 0.022;
  const outBondHalf = isTiny ? 0.028 : 0.020;
  const nodeR = isTiny ? 0.068 : 0.056;
  const tipR = isTiny ? 0.052 : 0.042;

  const verts = [];
  const tips = [];
  for (let i = 0; i < 6; i++) {
    const angle = (-Math.PI / 2) + (i * Math.PI) / 3;
    const cx = Math.cos(angle);
    const cy = Math.sin(angle);
    verts.push([cx * R, cy * R]);
    tips.push([cx * R_OUT, cy * R_OUT]);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let aAcc = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) * invS) / size - 0.5;
          const v = (y + (sy + 0.5) * invS) / size - 0.5;

          let minDist = Infinity;

          for (let i = 0; i < 6; i++) {
            const [ax, ay] = verts[i];
            const [bx, by] = verts[(i + 1) % 6];
            const [ox, oy] = tips[i];

            const dEdge = sdSegment(u, v, ax, ay, bx, by) - ringBondHalf;
            const dRadial = sdSegment(u, v, ax, ay, ox, oy) - outBondHalf;
            const dNode = Math.hypot(u - ax, v - ay) - nodeR;
            const dTip = Math.hypot(u - ox, v - oy) - tipR;

            const d = Math.min(dEdge, dRadial, dNode, dTip);
            if (d < minDist) minDist = d;
          }

          aAcc += 1 - smoothstep(-aa, aa, minDist);
        }
      }

      const alpha = aAcc / (samples * samples);
      const idx = (y * size + x) * 4;
      if (alpha > 0) {
        rgba[idx] = fgR;
        rgba[idx + 1] = fgG;
        rgba[idx + 2] = fgB;
        rgba[idx + 3] = Math.round(clamp01(alpha) * 255);
      }
    }
  }

  return encodePngRgba(size, rgba);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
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
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(data.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += data.length;
  }

  return Buffer.concat([header, dir, ...entries.map((e) => e.data)]);
}

function encodeIcns(entries) {
  const chunks = [];
  let totalLen = 8;
  for (const { type, data } of entries) {
    const header = Buffer.alloc(8);
    header.write(type, 0, "ascii");
    header.writeUInt32BE(8 + data.length, 4);
    chunks.push(header, data);
    totalLen += 8 + data.length;
  }
  const preamble = Buffer.alloc(8);
  preamble.write("icns", 0, "ascii");
  preamble.writeUInt32BE(totalLen, 4);
  return Buffer.concat([preamble, ...chunks]);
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
writeFile(
  "src-tauri/icons/icon.icns",
  encodeIcns([
    { type: "icp4", data: getPng(16) },
    { type: "icp5", data: getPng(32) },
    { type: "icp6", data: getPng(64) },
    { type: "ic07", data: getPng(128) },
    { type: "ic08", data: getPng(256) },
    { type: "ic09", data: getPng(512) },
    { type: "ic10", data: getPng(1024) },
  ])
);

writeFile("extension/icons/icon16.png", getPng(16));
writeFile("extension/icons/icon32.png", getPng(32));
writeFile("extension/icons/icon48.png", getPng(48));
writeFile("extension/icons/icon128.png", getPng(128));

console.log("Generated backgroundless Graphene-style Carbon lattice icons.");
