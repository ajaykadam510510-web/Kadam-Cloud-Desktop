import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  isAllowedBackendOrigin,
  isPathInsideBase,
  isSafeLocalSyncDirectory,
} from './security.ts';

export type SyncDirection = 'two_way' | 'device_to_cloud' | 'cloud_to_device';

export interface LocalSyncFolderEntry {
  id: string;
  localPath: string;
  cloudFolderId: string | null;
  cloudFolderName: string;
  direction: SyncDirection;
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

export const DEFAULT_BACKEND_URL = 'https://kadam-cloud.onrender.com';

export class DesktopSyncFoundation {
  private readonly configFilePath: string;
  private readonly offlineCacheDir: string;
  private readonly defaultDownloadsDir: string;
  private config: DesktopConfig;

  constructor(userDataDir: string, defaultDownloadsDir: string, envBackendUrl?: string) {
    this.configFilePath = path.join(userDataDir, 'kadam-desktop-config.json');
    this.offlineCacheDir = path.join(userDataDir, 'offline-cache');
    this.defaultDownloadsDir = defaultDownloadsDir;
    const candidateBackend = (envBackendUrl || '').trim();
    const initialBackend = isAllowedBackendOrigin(candidateBackend, true)
      ? candidateBackend.replace(/\/+$/, '')
      : DEFAULT_BACKEND_URL;

    this.config = {
      backendUrl: initialBackend,
      minimizeToTray: true,
      launchOnStartup: false,
      autoCheckUpdates: true,
      askWhereToSave: true,
      defaultDownloadDir: defaultDownloadsDir,
      offlineCacheEnabled: true,
      syncPaused: false,
      globalShortcutEnabled: true,
      syncFolders: [],
      offlinePinnedFileIds: [],
    };
  }

  async init(): Promise<DesktopConfig> {
    await fs.promises.mkdir(path.dirname(this.configFilePath), { recursive: true });
    await fs.promises.mkdir(this.offlineCacheDir, { recursive: true });

    try {
      const raw = await fs.promises.readFile(this.configFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DesktopConfig>;
      this.config = this.mergeConfig(parsed);
    } catch {
      await this.save();
    }
    return this.getConfig();
  }

  private mergeConfig(patch: Partial<DesktopConfig>): DesktopConfig {
    const nextBackend =
      typeof patch.backendUrl === 'string' && isAllowedBackendOrigin(patch.backendUrl, true)
        ? patch.backendUrl.trim().replace(/\/+$/, '')
        : this.config.backendUrl;

    const nextDownloadDir =
      typeof patch.defaultDownloadDir === 'string' &&
      patch.defaultDownloadDir.trim() &&
      isSafeLocalSyncDirectory(patch.defaultDownloadDir).valid
        ? path.resolve(patch.defaultDownloadDir.trim())
        : this.config.defaultDownloadDir;

    const nextSyncFolders = Array.isArray(patch.syncFolders)
      ? patch.syncFolders.filter(
          (item) =>
            item &&
            typeof item.id === 'string' &&
            typeof item.localPath === 'string' &&
            isSafeLocalSyncDirectory(item.localPath).valid
        )
      : this.config.syncFolders;

    return {
      backendUrl: nextBackend,
      minimizeToTray:
        typeof patch.minimizeToTray === 'boolean'
          ? patch.minimizeToTray
          : this.config.minimizeToTray,
      launchOnStartup:
        typeof patch.launchOnStartup === 'boolean'
          ? patch.launchOnStartup
          : this.config.launchOnStartup,
      autoCheckUpdates:
        typeof patch.autoCheckUpdates === 'boolean'
          ? patch.autoCheckUpdates
          : this.config.autoCheckUpdates,
      askWhereToSave:
        typeof patch.askWhereToSave === 'boolean'
          ? patch.askWhereToSave
          : this.config.askWhereToSave,
      defaultDownloadDir: nextDownloadDir,
      offlineCacheEnabled:
        typeof patch.offlineCacheEnabled === 'boolean'
          ? patch.offlineCacheEnabled
          : this.config.offlineCacheEnabled,
      syncPaused:
        typeof patch.syncPaused === 'boolean' ? patch.syncPaused : this.config.syncPaused,
      globalShortcutEnabled:
        typeof patch.globalShortcutEnabled === 'boolean'
          ? patch.globalShortcutEnabled
          : this.config.globalShortcutEnabled,
      syncFolders: nextSyncFolders,
      offlinePinnedFileIds: Array.isArray(patch.offlinePinnedFileIds)
        ? patch.offlinePinnedFileIds.filter((x) => typeof x === 'string' && x.length <= 128)
        : this.config.offlinePinnedFileIds,
    };
  }

  getConfig(): DesktopConfig {
    return {
      ...this.config,
      syncFolders: this.config.syncFolders.map((s) => ({ ...s })),
      offlinePinnedFileIds: [...this.config.offlinePinnedFileIds],
    };
  }

  getOfflineCacheDir(): string {
    return this.offlineCacheDir;
  }

  async updateConfig(patch: Partial<DesktopConfig>): Promise<DesktopConfig> {
    this.config = this.mergeConfig(patch);
    await this.save();
    return this.getConfig();
  }

  async addSyncFolder(input: {
    localPath: string;
    cloudFolderId: string | null;
    cloudFolderName: string;
    direction: SyncDirection;
  }): Promise<LocalSyncFolderEntry> {
    const check = isSafeLocalSyncDirectory(input.localPath);
    if (!check.valid) {
      throw new Error(check.reason || 'Invalid sync folder.');
    }
    const resolved = path.resolve(input.localPath);
    const stat = await fs.promises.stat(resolved);
    if (!stat.isDirectory()) {
      throw new Error('Selected path is not a directory.');
    }

    const existing = this.config.syncFolders.find(
      (f) => path.resolve(f.localPath).toLowerCase() === resolved.toLowerCase()
    );
    if (existing) {
      existing.cloudFolderId = input.cloudFolderId;
      existing.cloudFolderName = input.cloudFolderName || 'Cloud drive';
      existing.direction = input.direction;
      await this.scanSyncFolder(existing.id);
      return { ...existing };
    }

    const entry: LocalSyncFolderEntry = {
      id: crypto.randomUUID(),
      localPath: resolved,
      cloudFolderId: input.cloudFolderId,
      cloudFolderName: input.cloudFolderName || 'Cloud drive',
      direction: input.direction,
      paused: false,
      addedAt: new Date().toISOString(),
    };
    this.config.syncFolders.push(entry);
    await this.save();
    await this.scanSyncFolder(entry.id);
    return { ...(this.config.syncFolders.find((f) => f.id === entry.id) || entry) };
  }

  async removeSyncFolder(id: string): Promise<DesktopConfig> {
    this.config.syncFolders = this.config.syncFolders.filter((f) => f.id !== id);
    await this.save();
    return this.getConfig();
  }

  async toggleSyncFolderPause(id: string): Promise<DesktopConfig> {
    this.config.syncFolders = this.config.syncFolders.map((f) =>
      f.id === id ? { ...f, paused: !f.paused } : f
    );
    await this.save();
    return this.getConfig();
  }

  async scanSyncFolder(id: string): Promise<LocalSyncFolderEntry> {
    const entry = this.config.syncFolders.find((f) => f.id === id);
    if (!entry) {
      throw new Error('Sync folder configuration not found.');
    }
    const check = isSafeLocalSyncDirectory(entry.localPath);
    if (!check.valid) {
      throw new Error(check.reason || 'Sync folder is no longer permitted.');
    }

    let fileCount = 0;
    let totalBytes = 0;
    const queue: string[] = [entry.localPath];
    const maxEntriesToScan = 5000;
    let visited = 0;

    while (queue.length > 0 && visited < maxEntriesToScan) {
      const current = queue.shift()!;
      if (!isPathInsideBase(current, entry.localPath)) continue;
      let dirEntries: fs.Dirent[];
      try {
        dirEntries = await fs.promises.readdir(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const item of dirEntries) {
        visited += 1;
        if (visited >= maxEntriesToScan) break;
        const fullPath = path.join(current, item.name);
        if (item.isSymbolicLink()) continue;
        if (item.isDirectory()) {
          queue.push(fullPath);
        } else if (item.isFile()) {
          fileCount += 1;
          try {
            const st = await fs.promises.stat(fullPath);
            totalBytes += st.size;
          } catch {
            // ignore unreadable file
          }
        }
      }
    }

    entry.lastScannedAt = new Date().toISOString();
    entry.localFileCount = fileCount;
    entry.localTotalBytes = totalBytes;
    await this.save();
    return { ...entry };
  }

  async getOfflineCacheSummary(): Promise<{
    cacheDir: string;
    fileCount: number;
    totalBytes: number;
    pinnedCount: number;
  }> {
    let fileCount = 0;
    let totalBytes = 0;
    try {
      const items = await fs.promises.readdir(this.offlineCacheDir, { withFileTypes: true });
      for (const item of items) {
        if (!item.isFile()) continue;
        const full = path.join(this.offlineCacheDir, item.name);
        if (!isPathInsideBase(full, this.offlineCacheDir)) continue;
        const st = await fs.promises.stat(full);
        fileCount += 1;
        totalBytes += st.size;
      }
    } catch {
      // ignore
    }
    return {
      cacheDir: this.offlineCacheDir,
      fileCount,
      totalBytes,
      pinnedCount: this.config.offlinePinnedFileIds.length,
    };
  }

  async clearOfflineCache(): Promise<void> {
    try {
      const items = await fs.promises.readdir(this.offlineCacheDir, { withFileTypes: true });
      for (const item of items) {
        const full = path.join(this.offlineCacheDir, item.name);
        if (!isPathInsideBase(full, this.offlineCacheDir)) continue;
        await fs.promises.rm(full, { recursive: true, force: true });
      }
    } catch {
      // ignore
    }
    this.config.offlinePinnedFileIds = [];
    await this.save();
  }

  isAuthorizedFolder(targetPath: string): boolean {
    if (isPathInsideBase(targetPath, this.defaultDownloadsDir)) return true;
    if (isPathInsideBase(targetPath, this.config.defaultDownloadDir)) return true;
    if (isPathInsideBase(targetPath, this.offlineCacheDir)) return true;
    return this.config.syncFolders.some((f) => isPathInsideBase(targetPath, f.localPath));
  }

  private async save(): Promise<void> {
    const tmpPath = `${this.configFilePath}.tmp`;
    await fs.promises.writeFile(tmpPath, JSON.stringify(this.config, null, 2), 'utf8');
    await fs.promises.rename(tmpPath, this.configFilePath);
  }
}
