export type DesktopShortcutAction =
  | 'upload'
  | 'new-folder'
  | 'focus-search'
  | 'refresh'
  | 'settings'
  | 'toggle-transfers'
  | 'nav-home'
  | 'nav-drive'
  | 'nav-photos'
  | 'nav-shared'
  | 'nav-bin';

export type DesktopSyncDirection = 'two_way' | 'device_to_cloud' | 'cloud_to_device';

export interface LocalSyncFolderEntry {
  id: string;
  localPath: string;
  cloudFolderId: string | null;
  cloudFolderName: string;
  direction: DesktopSyncDirection;
  paused: boolean;
  addedAt: string;
  lastScannedAt?: string;
  localFileCount?: number;
  localTotalBytes?: number;
}

export interface DesktopConfig {
  backendUrl: string;
  minimizeToTray: boolean;
  launchOnStartup: boolean;
  autoCheckUpdates: boolean;
  askWhereToSave: boolean;
  defaultDownloadDir: string;
  offlineCacheEnabled: boolean;
  syncPaused: boolean;
  globalShortcutEnabled: boolean;
  syncFolders: LocalSyncFolderEntry[];
  offlinePinnedFileIds: string[];
}

export type DesktopUpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'unsupported';

export interface DesktopUpdateStatus {
  state: DesktopUpdateState;
  currentVersion: string;
  availableVersion?: string;
  progressPct?: number;
  message?: string;
  checkedAt?: string;
}

export interface DesktopInfo {
  isElectron: true;
  platform: string;
  arch: string;
  appVersion: string;
  isPackaged: boolean;
  config: DesktopConfig;
  updateStatus: DesktopUpdateStatus;
}

export interface PickedDesktopFile {
  token: string;
  name: string;
  size: number;
  mimeType: string;
  lastModified: number;
}

export interface DownloadProgressEvent {
  downloadId: string;
  fileName: string;
  loadedBytes: number;
  totalBytes: number;
  progressPct: number;
  status: 'downloading' | 'success' | 'error' | 'cancelled';
  savedPath?: string;
  error?: string;
}

export interface KadamDesktopApi {
  isElectron: true;
  getDesktopInfo: () => Promise<DesktopInfo>;
  getWindowState: () => Promise<{ isMaximized: boolean }>;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<{ isMaximized: boolean }>;
  closeWindow: () => Promise<void>;
  onWindowStateChange: (callback: (state: { isMaximized: boolean }) => void) => () => void;

  pickFiles: () => Promise<{ cancelled: boolean; files: PickedDesktopFile[] }>;
  readAuthorizedFileSlice: (token: string, offset: number, length: number) => Promise<Uint8Array>;
  releaseAuthorizedFile: (token: string) => Promise<void>;

  pickFolder: () => Promise<{
    cancelled: boolean;
    folderPath?: string;
    folderName?: string;
    error?: string;
  }>;
  pickDefaultDownloadDir: () => Promise<{
    cancelled: boolean;
    config?: DesktopConfig;
    error?: string;
  }>;

  saveDownload: (params: {
    downloadId: string;
    url: string;
    fileName: string;
    forceSaveAs?: boolean;
    notifyOnComplete?: boolean;
  }) => Promise<{
    cancelled: boolean;
    downloadId: string;
    savedPath?: string;
    bytesWritten?: number;
  }>;
  onDownloadProgress: (callback: (event: DownloadProgressEvent) => void) => () => void;
  showInFolder: (filePath: string) => Promise<void>;

  notify: (payload: { title: string; body: string }) => Promise<void>;
  setTaskbarProgress: (progress: number) => Promise<void>;

  apiRequest: (params: {
    path: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }) => Promise<{ ok: boolean; status: number; body: string }>;

  updateConfig: (patch: Partial<DesktopConfig>) => Promise<DesktopConfig>;
  addSyncFolder: (params: {
    localPath: string;
    cloudFolderId: string | null;
    cloudFolderName: string;
    direction: DesktopSyncDirection;
  }) => Promise<LocalSyncFolderEntry>;
  removeSyncFolder: (id: string) => Promise<DesktopConfig>;
  toggleSyncFolderPause: (id: string) => Promise<DesktopConfig>;
  scanSyncFolder: (id: string) => Promise<LocalSyncFolderEntry>;
  getOfflineCacheSummary: () => Promise<{
    cacheDir: string;
    fileCount: number;
    totalBytes: number;
    pinnedCount: number;
  }>;
  clearOfflineCache: () => Promise<{
    cacheDir: string;
    fileCount: number;
    totalBytes: number;
    pinnedCount: number;
  }>;

  checkForUpdates: () => Promise<DesktopUpdateStatus>;
  downloadUpdate: () => Promise<DesktopUpdateStatus>;
  quitAndInstallUpdate: () => Promise<void>;
  getUpdateStatus: () => Promise<DesktopUpdateStatus>;
  onUpdateStatus: (callback: (status: DesktopUpdateStatus) => void) => () => void;

  onShortcut: (callback: (action: DesktopShortcutAction) => void) => () => void;
  onSyncPausedChange: (callback: (paused: boolean) => void) => () => void;
  openExternal: (url: string) => Promise<void>;
}

declare global {
  interface Window {
    kadamDesktop?: KadamDesktopApi;
  }
}
