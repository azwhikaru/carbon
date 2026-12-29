import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AddTaskRequest,
  AppSettings,
  BridgeConfirmPayload,
  DownloadTask,
  GlobalStats,
  HashAlgorithm,
  ProbeResult,
  ProgressTick,
  RuntimeStatus,
  UpdateChannel,
  UpdateInfo,
} from "../types";

export const api = {
  listTasks: () => invoke<DownloadTask[]>("list_tasks"),
  getTask: (id: string) => invoke<DownloadTask | null>("get_task", { id }),
  getConfirmPayload: (confirmId: string) =>
    invoke<BridgeConfirmPayload | null>("get_confirm_payload", { confirmId }),
  discardConfirmPayload: (confirmId: string) =>
    invoke<void>("discard_confirm_payload", { confirmId }),
  openTaskWindow: (taskId: string) =>
    invoke<void>("open_task_window", { taskId }),
  probeUrl: (url: string, headers?: Record<string, string>) =>
    invoke<ProbeResult>("probe_url", { url, headers }),
  addDownload: (req: AddTaskRequest) =>
    invoke<DownloadTask>("add_download", { req }),
  updateAndStartTask: (id: string, filename?: string, saveDir?: string) =>
    invoke<DownloadTask>("update_and_start_task", { id, filename, saveDir }),
  pauseDownload: (id: string) => invoke<void>("pause_download", { id }),
  resumeDownload: (id: string) => invoke<void>("resume_download", { id }),
  retryDownload: (id: string) => invoke<void>("retry_download", { id }),
  retryAllFailed: () => invoke<void>("retry_all_failed"),
  computeTaskSha256: (id: string) =>
    invoke<string>("compute_task_sha256", { id }),
  computeTaskHash: (id: string, algorithm: HashAlgorithm) =>
    invoke<string>("compute_task_hash", { id, algorithm }),
  resetCategoryRules: () => invoke<AppSettings>("reset_category_rules"),
  deleteDownload: (id: string, deleteFile: boolean) =>
    invoke<void>("delete_download", { id, deleteFile }),
  deleteTasks: (ids: string[], deleteFile: boolean) =>
    invoke<number>("delete_tasks", { ids, deleteFile }),
  pauseTasks: (ids: string[]) => invoke<void>("pause_tasks", { ids }),
  resumeTasks: (ids: string[]) => invoke<void>("resume_tasks", { ids }),
  pauseAll: () => invoke<void>("pause_all"),
  resumeAll: () => invoke<void>("resume_all"),
  clearCompleted: () => invoke<void>("clear_completed"),
  getSettings: () => invoke<AppSettings>("get_settings"),
  getGlobalStats: () => invoke<GlobalStats>("get_global_stats"),
  resetGlobalStats: () => invoke<GlobalStats>("reset_global_stats"),
  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>("update_settings", { settings }),
  openTaskFile: (id: string) => invoke<void>("open_task_file", { id }),
  revealTaskFile: (id: string) => invoke<void>("reveal_task_file", { id }),
  getRuntimeStatus: () => invoke<RuntimeStatus>("get_runtime_status"),
  hideToTray: () => invoke<void>("window_hide_to_tray"),
  checkForUpdates: (channel?: UpdateChannel) =>
    invoke<UpdateInfo>("check_for_updates", { channel }),
  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),
  startDragTaskFile: (id: string) => invoke<void>("start_drag_task_file", { id }),
  pickFolder: async (defaultPath?: string): Promise<string | null> => {
    const res = await open({
      directory: true,
      multiple: false,
      defaultPath,
    });
    return typeof res === "string" ? res : null;
  },
};

export function onProgress(
  handler: (ticks: ProgressTick[]) => void
): Promise<UnlistenFn> {
  return listen<ProgressTick[]>("download:progress", (e) => handler(e.payload));
}

export function onTaskUpdated(
  handler: (task: DownloadTask) => void
): Promise<UnlistenFn> {
  return listen<DownloadTask>("download:updated", (e) => handler(e.payload));
}

export function onTasksChanged(handler: () => void): Promise<UnlistenFn> {
  return listen<null>("download:changed", () => handler());
}

export function onSettingsUpdated(
  handler: (settings: AppSettings) => void
): Promise<UnlistenFn> {
  return listen<AppSettings>("settings:updated", (e) => handler(e.payload));
}

export function onCaptureSwitch(
  handler: (task: DownloadTask) => void
): Promise<UnlistenFn> {
  return listen<DownloadTask>("capture:switch", (e) => handler(e.payload));
}
