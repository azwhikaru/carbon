import { isHttpUrl } from "./format";

const MAX_RANGE_EXPANSION = 100;
const RANGE_RE = /\[(\d+)-(\d+)\]/;

/**
 * Expands newline-separated URLs and IDM-style numeric wildcard ranges
 * like `https://example.com/part_[01-05].zip`.
 */
export function expandUrls(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  const push = (candidate: string) => {
    const trimmed = candidate.trim();
    if (isHttpUrl(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  };

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const match = RANGE_RE.exec(trimmed);
    if (match) {
      const startStr = match[1];
      const endStr = match[2];
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        const count = Math.min(MAX_RANGE_EXPANSION, end - start + 1);
        const padLen = startStr.startsWith("0") ? startStr.length : 0;
        for (let i = 0; i < count; i++) {
          const val = String(start + i);
          const formatted = padLen > 0 ? val.padStart(padLen, "0") : val;
          push(trimmed.replace(match[0], formatted));
        }
        continue;
      }
    }

    push(trimmed);
  }

  return out;
}
