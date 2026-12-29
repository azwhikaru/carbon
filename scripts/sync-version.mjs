import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const raw = process.argv[2]?.trim() || "";
const version = raw.replace(/^[vV]/, "");

const match = /^(\d+\.\d+\.\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version);
if (!match) {
  console.error(`Invalid semver version: "${raw}"`);
  process.exit(1);
}
const numericVersion = match[1];

// 1. package.json
const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.version = version;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

// 2. src-tauri/tauri.conf.json
const tauriConfPath = path.join(root, "src-tauri", "tauri.conf.json");
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, "utf8"));
tauriConf.version = version;
fs.writeFileSync(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`, "utf8");

// 3. src-tauri/Cargo.toml (update version inside [package] section only)
const cargoPath = path.join(root, "src-tauri", "Cargo.toml");
const cargoRaw = fs.readFileSync(cargoPath, "utf8");
const eol = cargoRaw.includes("\r\n") ? "\r\n" : "\n";
const lines = cargoRaw.split(/\r?\n/);
let inPackage = false;
let replaced = false;
for (let i = 0; i < lines.length; i++) {
  const trimmed = lines[i].trim();
  if (trimmed.startsWith("[")) {
    inPackage = trimmed === "[package]";
    continue;
  }
  if (inPackage && !replaced && /^version\s*=/.test(trimmed)) {
    lines[i] = `version = "${version}"`;
    replaced = true;
    break;
  }
}
if (!replaced) {
  console.error("Failed to locate [package].version in src-tauri/Cargo.toml");
  process.exit(1);
}
fs.writeFileSync(cargoPath, lines.join(eol), "utf8");

// 4. extension/manifest.json (Chromium MV3 requires numeric dotted version)
const manifestPath = path.join(root, "extension", "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
manifest.version = numericVersion;
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(`Synced version -> ${version} (extension MV3: ${numericVersion})`);
