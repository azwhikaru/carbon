import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "extension");
const outDir = path.join(root, "dist", "carbon-extension");
const crxPath = path.join(root, "dist", "carbon-extension.crx");
const zipPath = path.join(root, "dist", "carbon-extension.zip");
const keyPath = path.join(root, "extension-key.pem");

// --- CRC32 ---
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// --- Minimal spec-compliant ZIP writer ---
function collectFiles(dir, base = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, base));
    } else if (entry.isFile()) {
      const rel = path.relative(base, full).split(path.sep).join("/");
      results.push({ rel, full });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}

function buildZip(dir) {
  const files = collectFiles(dir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.rel, "utf8");
    const raw = fs.readFileSync(file.full);
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header sig
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 flag
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0x5821, 12); // mod date (2024-01-01)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra len

    localParts.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // central dir sig
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 flag
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x5821, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra len
    central.writeUInt16LE(0, 32); // comment len
    central.writeUInt16LE(0, 34); // disk start
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function readZipEntry(zipBuf, targetName) {
  let pos = 0;
  while (pos + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(pos);
    if (sig !== 0x04034b50) break;
    const method = zipBuf.readUInt16LE(pos + 8);
    const compSize = zipBuf.readUInt32LE(pos + 18);
    const crcExpected = zipBuf.readUInt32LE(pos + 14);
    const nameLen = zipBuf.readUInt16LE(pos + 26);
    const extraLen = zipBuf.readUInt16LE(pos + 28);
    const nameStart = pos + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = zipBuf.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const compData = zipBuf.subarray(dataStart, dataStart + compSize);
    if (name === targetName) {
      const raw = method === 8 ? zlib.inflateRawSync(compData) : compData;
      if (crc32(raw) !== crcExpected) {
        throw new Error(`CRC mismatch for ${targetName}`);
      }
      return raw;
    }
    pos = dataStart + compSize;
  }
  throw new Error(`Entry not found in ZIP: ${targetName}`);
}

// --- Minimal Protobuf wire encoder/decoder ---
function encodeVarint(value) {
  const bytes = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function encodeBytesField(fieldNumber, data) {
  const tag = encodeVarint((fieldNumber << 3) | 2);
  const len = encodeVarint(data.length);
  return Buffer.concat([tag, len, data]);
}

function decodeVarint(buf, offset) {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const b = buf[pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: result >>> 0, next: pos };
    shift += 7;
  }
  throw new Error("Truncated protobuf varint");
}

function decodeLengthFields(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const tag = decodeVarint(buf, pos);
    pos = tag.next;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (wireType !== 2) {
      throw new Error(`Unexpected protobuf wireType ${wireType}`);
    }
    const len = decodeVarint(buf, pos);
    pos = len.next;
    const data = buf.subarray(pos, pos + len.value);
    pos += len.value;
    fields.push({ fieldNumber, data });
  }
  return fields;
}

function toExtensionId(crxIdBytes) {
  const chars = "abcdefghijklmnop";
  let id = "";
  for (const b of crxIdBytes) {
    id += chars[(b >>> 4) & 0x0f];
    id += chars[b & 0x0f];
  }
  return id;
}

function loadOrCreateKeyPair() {
  const envKey = process.env.CRX_PRIVATE_KEY?.trim();
  if (envKey) {
    const privatePem = envKey.replace(/\\n/g, "\n");
    const privateKey = crypto.createPrivateKey(privatePem);
    const publicKey = crypto.createPublicKey(privateKey);
    return { privateKey, publicKey };
  }
  if (fs.existsSync(keyPath)) {
    const privatePem = fs.readFileSync(keyPath, "utf8");
    const privateKey = crypto.createPrivateKey(privatePem);
    const publicKey = crypto.createPublicKey(privateKey);
    return { privateKey, publicKey };
  }
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  fs.writeFileSync(keyPath, privateKey, { mode: 0o600 });
  return {
    privateKey: crypto.createPrivateKey(privateKey),
    publicKey: crypto.createPublicKey(publicKey),
  };
}

function copyDir(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function buildCrx() {
  copyDir(srcDir, outDir);
  const zipBytes = buildZip(outDir);
  const { privateKey, publicKey } = loadOrCreateKeyPair();

  const pubKeyDer = publicKey.export({ type: "spki", format: "der" });
  const crxId = crypto.createHash("sha256").update(pubKeyDer).digest().subarray(0, 16);
  const signedData = encodeBytesField(1, crxId);

  const signedHeaderLen = Buffer.alloc(4);
  signedHeaderLen.writeUInt32LE(signedData.length, 0);
  const prefix = Buffer.from("CRX3 SignedData\0", "ascii");
  const signaturePayload = Buffer.concat([prefix, signedHeaderLen, signedData, zipBytes]);

  const signature = crypto.sign("sha256", signaturePayload, {
    key: privateKey,
    padding: crypto.constants.RSA_PKCS1_PADDING,
  });

  const proof = Buffer.concat([
    encodeBytesField(1, pubKeyDer),
    encodeBytesField(2, signature),
  ]);

  const header = Buffer.concat([
    encodeBytesField(2, proof),
    encodeBytesField(10000, signedData),
  ]);

  const preamble = Buffer.alloc(12);
  preamble.write("Cr24", 0, "ascii");
  preamble.writeUInt32LE(3, 4); // CRX version 3
  preamble.writeUInt32LE(header.length, 8);

  const crxBytes = Buffer.concat([preamble, header, zipBytes]);
  fs.mkdirSync(path.dirname(crxPath), { recursive: true });
  fs.writeFileSync(zipPath, zipBytes);
  fs.writeFileSync(crxPath, crxBytes);

  const extId = toExtensionId(crxId);
  console.log(`Packed ZIP: ${path.relative(root, zipPath)} (${zipBytes.length} bytes)`);
  console.log(`Packed CRX3: ${path.relative(root, crxPath)} (${crxBytes.length} bytes)`);
  console.log(`Unpacked dir: ${path.relative(root, outDir)}`);
  console.log(`Extension ID: ${extId}`);
}

function verifyCrx() {
  const buf = fs.readFileSync(crxPath);
  const magic = buf.subarray(0, 4).toString("ascii");
  if (magic !== "Cr24") throw new Error(`Invalid CRX magic: ${magic}`);
  const version = buf.readUInt32LE(4);
  if (version !== 3) throw new Error(`Unsupported CRX version: ${version}`);
  const headerLen = buf.readUInt32LE(8);
  const headerBytes = buf.subarray(12, 12 + headerLen);
  const zipBytes = buf.subarray(12 + headerLen);

  const headerFields = decodeLengthFields(headerBytes);
  const proofField = headerFields.find((f) => f.fieldNumber === 2);
  const signedDataField = headerFields.find((f) => f.fieldNumber === 10000);
  if (!proofField || !signedDataField) {
    throw new Error("Missing CRX3 header proof or signed data");
  }

  const proofFields = decodeLengthFields(proofField.data);
  const pubKeyDer = proofFields.find((f) => f.fieldNumber === 1)?.data;
  const signature = proofFields.find((f) => f.fieldNumber === 2)?.data;
  if (!pubKeyDer || !signature) {
    throw new Error("Incomplete AsymmetricKeyProof");
  }

  const signedDataFields = decodeLengthFields(signedDataField.data);
  const crxId = signedDataFields.find((f) => f.fieldNumber === 1)?.data;
  const expectedId = crypto.createHash("sha256").update(pubKeyDer).digest().subarray(0, 16);
  if (!crxId || !crxId.equals(expectedId)) {
    throw new Error("CRX ID does not match public key hash");
  }

  const signedHeaderLen = Buffer.alloc(4);
  signedHeaderLen.writeUInt32LE(signedDataField.data.length, 0);
  const payload = Buffer.concat([
    Buffer.from("CRX3 SignedData\0", "ascii"),
    signedHeaderLen,
    signedDataField.data,
    zipBytes,
  ]);

  const pubKeyObj = crypto.createPublicKey({ key: pubKeyDer, format: "der", type: "spki" });
  const ok = crypto.verify("sha256", payload, {
    key: pubKeyObj,
    padding: crypto.constants.RSA_PKCS1_PADDING,
  }, signature);
  if (!ok) {
    throw new Error("CRX3 RSA-SHA256 signature verification failed");
  }

  const manifestBuf = readZipEntry(zipBytes, "manifest.json");
  const manifest = JSON.parse(manifestBuf.toString("utf8"));
  if (manifest.manifest_version !== 3) {
    throw new Error("manifest.json is not Manifest V3");
  }

  if (!fs.existsSync(zipPath)) {
    throw new Error(`Missing ZIP artifact: ${path.relative(root, zipPath)}`);
  }
  const standaloneZip = fs.readFileSync(zipPath);
  const zipManifestBuf = readZipEntry(standaloneZip, "manifest.json");
  const zipManifest = JSON.parse(zipManifestBuf.toString("utf8"));
  if (zipManifest.manifest_version !== 3) {
    throw new Error("ZIP manifest.json is not Manifest V3");
  }

  console.log(`CRX3 & ZIP verification PASSED (ID: ${toExtensionId(crxId)}, v${manifest.version}, ${zipBytes.length} ZIP bytes)`);
}

if (process.argv.includes("--verify")) {
  verifyCrx();
} else {
  buildCrx();
}
