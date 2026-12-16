import { contextBridge, ipcRenderer } from 'electron';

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

const desktopApi = {
  isElectron: true as const,

  getDesktopInfo: () => ipcRenderer.invoke('kadam:get-desktop-info'),
  getWindowState: () => ipcRenderer.invoke('kadam:window-state'),
  minimizeWindow: () => ipcRenderer.invoke('kadam:window-minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('kadam:window-toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('kadam:window-close'),

  onWindowStateChange: (callback: (state: { isMaximized: boolean }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: { isMaximized: boolean }) => {
      callback(state);
    };
    ipcRenderer.on('kadam:window-state-changed', listener);
    return () => ipcRenderer.removeListener('kadam:window-state-changed', listener);
  },

  pickFiles: () => ipcRenderer.invoke('kadam:pick-files'),
  readAuthorizedFileSlice: (token: string, offset: number, length: number) =>
    ipcRenderer.invoke('kadam:read-file-slice', { token, offset, length }),
  releaseAuthorizedFile: (token: string) =>
    ipcRenderer.invoke('kadam:release-authorized-file', { token }),

  pickFolder: () => ipcRenderer.invoke('kadam:pick-folder'),
  pickDefaultDownloadDir: () => ipcRenderer.invoke('kadam:pick-default-download-dir'),

  saveDownload: (params: {
    downloadId: string;
    url: string;
    fileName: string;
    forceSaveAs?: boolean;
    notifyOnComplete?: boolean;
  }) => ipcRenderer.invoke('kadam:save-download', params),

  onDownloadProgress: (
    callback: (event: {
      downloadId: string;
      fileName: string;
      loadedBytes: number;
      totalBytes: number;
      progressPct: number;
      status: 'downloading' | 'success' | 'error' | 'cancelled';
      savedPath?: string;
      error?: string;
    }) => void
  ) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('kadam:download-progress', listener);
    return () => ipcRenderer.removeListener('kadam:download-progress', listener);
  },

  showInFolder: (filePath: string) => ipcRenderer.invoke('kadam:show-in-folder', { filePath }),

  notify: (payload: { title: string; body: string }) =>
    ipcRenderer.invoke('kadam:notify', payload),

  setTaskbarProgress: (progress: number) =>
    ipcRenderer.invoke('kadam:set-taskbar-progress', { progress }),

  apiRequest: (params: {
    path: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }) => ipcRenderer.invoke('kadam:api-request', params),

  updateConfig: (patch: Record<string, unknown>) =>
    ipcRenderer.invoke('kadam:update-config', patch),

  addSyncFolder: (params: {
    localPath: string;
    cloudFolderId: string | null;
    cloudFolderName: string;
    direction: 'two_way' | 'device_to_cloud' | 'cloud_to_device';
  }) => ipcRenderer.invoke('kadam:sync-add-folder', params),
  removeSyncFolder: (id: string) => ipcRenderer.invoke('kadam:sync-remove-folder', { id }),
  toggleSyncFolderPause: (id: string) =>
    ipcRenderer.invoke('kadam:sync-toggle-pause', { id }),
  scanSyncFolder: (id: string) => ipcRenderer.invoke('kadam:sync-scan-folder', { id }),
  getOfflineCacheSummary: () => ipcRenderer.invoke('kadam:offline-cache-summary'),
  clearOfflineCache: () => ipcRenderer.invoke('kadam:offline-cache-clear'),

  checkForUpdates: () => ipcRenderer.invoke('kadam:updater-check'),
  downloadUpdate: () => ipcRenderer.invoke('kadam:updater-download'),
  quitAndInstallUpdate: () => ipcRenderer.invoke('kadam:updater-install'),
  getUpdateStatus: () => ipcRenderer.invoke('kadam:updater-status'),
  onUpdateStatus: (callback: (status: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: any) => callback(status);
    ipcRenderer.on('kadam:update-status', listener);
    return () => ipcRenderer.removeListener('kadam:update-status', listener);
  },

  onShortcut: (callback: (action: DesktopShortcutAction) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: DesktopShortcutAction) => {
      callback(action);
    };
    ipcRenderer.on('kadam:shortcut', listener);
    return () => ipcRenderer.removeListener('kadam:shortcut', listener);
  },

  onSyncPausedChange: (callback: (paused: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, paused: boolean) => callback(paused);
    ipcRenderer.on('kadam:sync-paused-changed', listener);
    return () => ipcRenderer.removeListener('kadam:sync-paused-changed', listener);
  },

  openExternal: (url: string) => ipcRenderer.invoke('kadam:open-external', { url }),
};

contextBridge.exposeInMainWorld('kadamDesktop', desktopApi);
