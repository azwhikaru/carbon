export type TaskStatus =
  | "queued"
  | "downloading"
  | "paused"
  | "completed"
  | "error";

export type ProgressStyle = "bar" | "grid";
export type ProxyMode = "system" | "none" | "custom";
export type VerifyEffect = "wave" | "confetti" | "none";
export type FileConflictPolicy = "rename" | "overwrite" | "skip";
export type UpdateChannel = "stable" | "rolling";
export type CategoryMethod = "extension" | "mime" | "signature";
export type HashAlgorithm =
  | "crc32"
  | "md5"
  | "sha1"
  | "sha256"
  | "sha384"
  | "sha512";

export interface CategoryRule {
  id: string;
  folder: string;
  extensions: string[];
}

export interface HeaderOverride {
  id: string;
  name: string;
  value: string;
  enabled: boolean;
}

export interface GlobalStats {
  totalFiles: number;
  totalBytes: number;
  totalDurationMs: number;
  largestFileBytes: number;
  largestFileName: string;
  peakSpeedBps: number;
  peakSpeedFile: string;
  longestDurationMs: number;
  longestDurationFile: string;
  peakDiskBps: number;
  lastCompletedAt: number | null;
}

export interface SegmentState {
  id: number;
  start: number;
  end: number;
  downloaded: number;
}

export interface SpeedSample {
  netBps: number;
  diskBps: number;
}

export interface TaskStats {
  peakNetBps: number;
  avgNetBps: number;
  peakDiskBps: number;
  avgDiskBps: number;
  durationMs: number;
  samples: SpeedSample[];
}

export interface DownloadTask {
  id: string;
  url: string;
  finalUrl: string;
  filename: string;
  saveDir: string;
  filePath: string;
  tempPath: string;
  totalSize: number | null;
  downloaded: number;
  speed: number;
  diskSpeed: number;
  eta: number | null;
  status: TaskStatus;
  supportsRange: boolean;
  etag: string | null;
  lastModified: string | null;
  mime: string | null;
  headers: Record<string, string>;
  segments: SegmentState[];
  error: string | null;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  fileMissing?: boolean;
  stats: TaskStats;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  tagName: string;
  releaseUrl: string;
  downloadUrl: string | null;
  publishedAt: string | null;
  prerelease: boolean;
  channel: UpdateChannel;
  buildSha: string;
}

export interface AddTaskRequest {
  url: string;
  filename?: string;
  saveDir?: string;
  headers?: Record<string, string>;
  autoStart?: boolean;
}

export interface ProbeResult {
  finalUrl: string;
  filename: string;
  totalSize: number | null;
  supportsRange: boolean;
  etag: string | null;
  lastModified: string | null;
  mime: string | null;
}

export interface AppSettings {
  downloadDir: string;
  segments: number;
  maxConcurrent: number;
  speedLimitBps: number;
  closeToTray: boolean;
  startMinimized: boolean;
  autoStart: boolean;
  confirmBrowserDownloads: boolean;
  theme: "system" | "light" | "dark";
  language: "auto" | "zh" | "en";
  progressStyle: ProgressStyle;
  proxyMode: ProxyMode;
  proxyUrl: string;
  proxyUsername: string;
  proxyPassword: string;
  userAgent: string;
  useBrowserHeaders: boolean;
  verifyEffect: VerifyEffect;
  organizeByCategory: boolean;
  classifyByExtension: boolean;
  classifyByMime: boolean;
  classifyBySignature: boolean;
  categoryPriority: CategoryMethod[];
  categoryRules: CategoryRule[];
  headerOverrides: HeaderOverride[];
  useServerFilename: boolean;
  useServerMime: boolean;
  fileConflict: FileConflictPolicy;
  preallocateFile: boolean;
  keepServerTimestamp: boolean;
  maxRetries: number;
  timeoutSecs: number;
  ignoreTlsErrors: boolean;
  updateChannel: UpdateChannel;
}

export interface ProgressTick {
  id: string;
  downloaded: number;
  totalSize: number | null;
  speed: number;
  diskSpeed: number;
  eta: number | null;
  segments: SegmentState[];
  sample?: SpeedSample | null;
}

export interface RuntimeStatus {
  platform: string;
  browserConnected: boolean;
  version: string;
  buildSha: string;
}

export interface BridgeConfirmPayload {
  url: string;
  filename: string | null;
  headers: Record<string, string>;
  totalSize: number | null;
  mime: string | null;
}

export type FilterTab = "all" | "active" | "completed";
export type NavView = FilterTab | "settings";

export interface CaptureBootstrap {
  task: DownloadTask | null;
  settings: AppSettings;
  resolvedMode?: "light" | "dark";
}

declare global {
  interface Window {
    __CARBON_BOOTSTRAP__?: CaptureBootstrap;
  }
}
