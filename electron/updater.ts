import { app, BrowserWindow } from 'electron';
import electronUpdaterPkg from 'electron-updater';

const { autoUpdater } = electronUpdaterPkg;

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

export class DesktopUpdaterService {
  private status: DesktopUpdateStatus;
  private initialized = false;
  private getWindow: () => BrowserWindow | null;

  constructor(getWindow: () => BrowserWindow | null) {
    this.getWindow = getWindow;
    this.status = {
      state: 'idle',
      currentVersion: app.getVersion(),
    };
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      this.emit({
        state: 'checking',
        currentVersion: app.getVersion(),
        message: 'Checking for updates...',
        checkedAt: new Date().toISOString(),
      });
    });

    autoUpdater.on('update-available', (info) => {
      this.emit({
        state: 'available',
        currentVersion: app.getVersion(),
        availableVersion: info?.version,
        message: `Kadam Cloud ${info?.version || 'update'} is available.`,
        checkedAt: new Date().toISOString(),
      });
    });

    autoUpdater.on('update-not-available', () => {
      this.emit({
        state: 'not-available',
        currentVersion: app.getVersion(),
        message: 'You are on the latest version of Kadam Cloud.',
        checkedAt: new Date().toISOString(),
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      const pct = Math.max(0, Math.min(100, Math.round(progress?.percent || 0)));
      const win = this.getWindow();
      if (win && !win.isDestroyed()) {
        win.setProgressBar(pct / 100);
      }
      this.emit({
        state: 'downloading',
        currentVersion: app.getVersion(),
        availableVersion: this.status.availableVersion,
        progressPct: pct,
        message: `Downloading update (${pct}%)...`,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      const win = this.getWindow();
      if (win && !win.isDestroyed()) {
        win.setProgressBar(-1);
      }
      this.emit({
        state: 'downloaded',
        currentVersion: app.getVersion(),
        availableVersion: info?.version || this.status.availableVersion,
        progressPct: 100,
        message: 'Update downloaded. Restart Kadam Cloud to install.',
      });
    });

    autoUpdater.on('error', (err) => {
      const win = this.getWindow();
      if (win && !win.isDestroyed()) {
        win.setProgressBar(-1);
      }
      this.emit({
        state: 'error',
        currentVersion: app.getVersion(),
        message: err?.message || 'Unable to check for updates right now.',
        checkedAt: new Date().toISOString(),
      });
    });
  }

  getStatus(): DesktopUpdateStatus {
    return { ...this.status };
  }

  async checkForUpdates(): Promise<DesktopUpdateStatus> {
    if (!app.isPackaged) {
      this.emit({
        state: 'unsupported',
        currentVersion: app.getVersion(),
        message: 'Auto-updates run automatically in the installed Windows build.',
        checkedAt: new Date().toISOString(),
      });
      return this.getStatus();
    }

    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      this.emit({
        state: 'error',
        currentVersion: app.getVersion(),
        message: err instanceof Error ? err.message : 'Update check failed.',
        checkedAt: new Date().toISOString(),
      });
    }
    return this.getStatus();
  }

  async downloadUpdate(): Promise<DesktopUpdateStatus> {
    if (!app.isPackaged) {
      return this.checkForUpdates();
    }
    try {
      await autoUpdater.downloadUpdate();
    } catch (err) {
      this.emit({
        state: 'error',
        currentVersion: app.getVersion(),
        message: err instanceof Error ? err.message : 'Update download failed.',
      });
    }
    return this.getStatus();
  }

  quitAndInstall(): void {
    if (app.isPackaged && this.status.state === 'downloaded') {
      autoUpdater.quitAndInstall(false, true);
    }
  }

  private emit(next: DesktopUpdateStatus): void {
    this.status = next;
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('kadam:update-status', next);
    }
  }
}
