import type { HashAlgorithm } from "../types";

export const HASH_LABELS: Record<HashAlgorithm, string> = {
  crc32: "CRC32",
  md5: "MD5",
  sha1: "SHA-1",
  sha256: "SHA-256",
  sha384: "SHA-384",
  sha512: "SHA-512",
};

const PREFIX_MAP: Record<string, HashAlgorithm> = {
  crc32: "crc32",
  "crc-32": "crc32",
  md5: "md5",
  sha1: "sha1",
  "sha-1": "sha1",
  sha256: "sha256",
  "sha-256": "sha256",
  sha384: "sha384",
  "sha-384": "sha384",
  sha512: "sha512",
  "sha-512": "sha512",
};

const LENGTH_MAP: Record<number, HashAlgorithm> = {
  8: "crc32",
  32: "md5",
  40: "sha1",
  64: "sha256",
  96: "sha384",
  128: "sha512",
};

export interface DetectedChecksum {
  algo: HashAlgorithm;
  label: string;
  normalized: string;
}

export function detectChecksum(raw: string): DetectedChecksum | null {
  let cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;

  let explicitAlgo: HashAlgorithm | undefined;
  const colonIdx = cleaned.indexOf(":");
  if (colonIdx > 0) {
    const prefix = cleaned.slice(0, colonIdx).trim();
    if (PREFIX_MAP[prefix]) {
      explicitAlgo = PREFIX_MAP[prefix];
      cleaned = cleaned.slice(colonIdx + 1).trim();
    }
  }

  // Strip embedded spaces or hyphens often pasted from checksum tables
  cleaned = cleaned.replace(/[\s-]+/g, "");
  if (!/^[0-9a-f]+$/.test(cleaned)) return null;

  const algo = explicitAlgo ?? LENGTH_MAP[cleaned.length];
  if (!algo) return null;

  // Verify length matches explicit prefix if provided
  const expectedLen = Object.entries(LENGTH_MAP).find(([, v]) => v === algo)?.[0];
  if (expectedLen && cleaned.length !== Number(expectedLen)) return null;

  return {
    algo,
    label: HASH_LABELS[algo],
    normalized: cleaned,
  };
}
