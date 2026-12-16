import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  session,
  shell,
  Tray,
  type IpcMainInvokeEvent,
} from 'electron';
import {
  isAllowedApiPath,
  isAllowedBackendOrigin,
  isAllowedDownloadUrl,
  isAllowedRendererSender,
  isPathInsideBase,
  isSafeExternalUrl,
  isSafeLocalSyncDirectory,
  sanitizeLocalFilename,
} from './security.ts';
import { DesktopSyncFoundation, type SyncDirection } from './syncFoundation.ts';
import { DesktopUpdaterService } from './updater.ts';

const APP_DISPLAY_NAME = 'Kadam Cloud';
const APP_USER_MODEL_ID = 'com.kadamcloud.desktop';
const DEV_SERVER_URL = (process.env.ELECTRON_START_URL || '').trim();
const DIST_DIR = path.resolve(__dirname, '../dist');
const DIST_INDEX = path.join(DIST_DIR, 'index.html');

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.heic': 'image/heic',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.zip': 'application/zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let syncFoundation: DesktopSyncFoundation;
let updaterService: DesktopUpdaterService;

// Only explicit user-picked file tokens and downloaded paths are accessible via IPC
const authorizedFileTokens = new Map<string, { filePath: string; size: number }>();
const authorizedSavedPaths = new Set<string>();

function resolveAssetPath(fileName: string): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'assets', fileName),
    path.resolve(__dirname, '../build', fileName),
    path.resolve(process.cwd(), 'build', fileName),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[1];
}

function loadAppIcon(fileName = 'icon.png') {
  const p = resolveAssetPath(fileName);
  const img = nativeImage.createFromPath(p);
  return img.isEmpty() ? undefined : img;
}

function assertAuthorizedSender(event: IpcMainInvokeEvent): void {
  const senderUrl = event.senderFrame?.url || event.sender.getURL();
  const ok = isAllowedRendererSender(
    senderUrl,
    DEV_SERVER_URL || undefined,
    DIST_DIR
  );
  if (!ok) {
    throw new Error('Blocked IPC call from unauthorized origin.');
  }
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function sendShortcut(action: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  showMainWindow();
  mainWindow.webContents.send('kadam:shortcut', action);
}

function showDesktopNotification(title: string, body: string): void {
  if (!Notification.isSupported()) return;
  const cleanTitle = String(title || APP_DISPLAY_NAME).slice(0, 120);
  const cleanBody = String(body || '').slice(0, 300);
  const notif = new Notification({
    title: cleanTitle,
    body: cleanBody,
    icon: loadAppIcon('icon.png'),
    silent: false,
  });
  notif.on('click', () => {
    showMainWindow();
  });
  notif.show();
}

function updateTrayMenu(): void {
  if (!tray) return;
  const cfg = syncFoundation.getConfig();
  const menu = Menu.buildFromTemplate([
    {
      label: 'Open Kadam Cloud',
      click: () => showMainWindow(),
    },
    {
      label: 'Upload Files...',
      accelerator: 'CmdOrCtrl+U',
      click: () => sendShortcut('upload'),
    },
    { type: 'separator' },
    {
      label: cfg.syncPaused ? 'Resume Background Sync' : 'Pause Background Sync',
      click: async () => {
        const next = await syncFoundation.updateConfig({ syncPaused: !cfg.syncPaused });
        updateTrayMenu();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('kadam:sync-paused-changed', next.syncPaused);
        }
      },
    },
    {
      label: 'Minimize to Tray on Close',
      type: 'checkbox',
      checked: cfg.minimizeToTray,
      click: async (menuItem) => {
        await syncFoundation.updateConfig({ minimizeToTray: menuItem.checked });
        updateTrayMenu();
      },
    },
    {
      label: 'Check for Updates',
      click: async () => {
        showMainWindow();
        await updaterService.checkForUpdates();
      },
    },
    { type: 'separator' },
    {
      label: 'Quit Kadam Cloud',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray(): void {
  if (tray) return;
  const trayImg = loadAppIcon('tray-icon.png') || loadAppIcon('icon.png');
  tray = new Tray(trayImg || nativeImage.createEmpty());
  tray.setToolTip(`${APP_DISPLAY_NAME} — Personal Cloud Drive`);
  tray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow();
      return;
    }
    if (mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.hide();
    } else {
      showMainWindow();
    }
  });
  tray.on('double-click', () => showMainWindow());
  updateTrayMenu();
}

function registerAppShortcuts(win: BrowserWindow): void {
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = input.control || input.meta;

    if (mod && input.shift && input.key.toLowerCase() === 'n') {
      event.preventDefault();
      win.webContents.send('kadam:shortcut', 'new-folder');
      return;
    }
    if (mod && input.shift && input.key.toLowerCase() === 't') {
      event.preventDefault();
      win.webContents.send('kadam:shortcut', 'toggle-transfers');
      return;
    }
    if (mod && !input.shift && !input.alt && input.key.toLowerCase() === 'u') {
      event.preventDefault();
      win.webContents.send('kadam:shortcut', 'upload');
      return;
    }
    if (mod && !input.shift && !input.alt && (input.key.toLowerCase() === 'f' || input.key.toLowerCase() === 'k')) {
      event.preventDefault();
      win.webContents.send('kadam:shortcut', 'focus-search');
      return;
    }
    if ((mod && !input.shift && input.key.toLowerCase() === 'r') || input.key === 'F5') {
      event.preventDefault();
      win.webContents.send('kadam:shortcut', 'refresh');
      return;
    }
    if (mod && input.key === ',') {
      event.preventDefault();
      win.webContents.send('kadam:shortcut', 'settings');
      return;
    }
    if (mod && !input.shift && !input.alt) {
      if (input.key === '1') {
        event.preventDefault();
        win.webContents.send('kadam:shortcut', 'nav-home');
      } else if (input.key === '2') {
        event.preventDefault();
        win.webContents.send('kadam:shortcut', 'nav-drive');
      } else if (input.key === '3') {
        event.preventDefault();
        win.webContents.send('kadam:shortcut', 'nav-photos');
      } else if (input.key === '4') {
        event.preventDefault();
        win.webContents.send('kadam:shortcut', 'nav-shared');
      } else if (input.key === '5') {
        event.preventDefault();
        win.webContents.send('kadam:shortcut', 'nav-bin');
      }
    }
  });
}

function registerGlobalHotkeys(): void {
  globalShortcut.unregisterAll();
  const cfg = syncFoundation.getConfig();
  if (!cfg.globalShortcutEnabled) return;
  try {
    globalShortcut.register('CommandOrControl+Alt+K', () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        createMainWindow();
        return;
      }
      if (mainWindow.isVisible() && mainWindow.isFocused()) {
        mainWindow.minimize();
      } else {
        showMainWindow();
      }
    });
  } catch {
    // Ignore global shortcut registration conflicts on host OS
  }
}

function createMainWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: APP_DISPLAY_NAME,
    backgroundColor: '#141414',
    icon: loadAppIcon('icon.png'),
    frame: false,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow = win;

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('maximize', () => {
    win.webContents.send('kadam:window-state-changed', { isMaximized: true });
  });
  win.on('unmaximize', () => {
    win.webContents.send('kadam:window-state-changed', { isMaximized: false });
  });

  win.on('close', (event) => {
    if (!isQuitting && syncFoundation.getConfig().minimizeToTray) {
      event.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  // Security: open external links in default browser only if safe http(s) URL
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Security: keep Electron window locked to the app origin
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const allowed = isAllowedRendererSender(
      targetUrl,
      DEV_SERVER_URL || undefined,
      DIST_DIR
    );
    if (!allowed) {
      event.preventDefault();
      if (isSafeExternalUrl(targetUrl)) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  registerAppShortcuts(win);

  if (DEV_SERVER_URL) {
    void win.loadURL(DEV_SERVER_URL);
  } else {
    void win.loadFile(DIST_INDEX);
  }
}

async function resolveUniqueSavePath(dir: string, fileName: string): Promise<string> {
  const safeName = sanitizeLocalFilename(fileName);
  const ext = path.extname(safeName);
  const stem = ext ? safeName.slice(0, -ext.length) : safeName;
  let candidate = path.join(dir, safeName);
  let counter = 1;
  while (fs.existsSync(candidate) && counter < 1000) {
    candidate = path.join(dir, `${stem} (${counter})${ext}`);
    counter += 1;
  }
  return candidate;
}

function setupIpcHandlers(): void {
  ipcMain.handle('kadam:get-desktop-info', (event) => {
    assertAuthorizedSender(event);
    return {
      isElectron: true,
      platform: process.platform,
      arch: process.arch,
      appVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      config: syncFoundation.getConfig(),
      updateStatus: updaterService.getStatus(),
    };
  });

  ipcMain.handle('kadam:window-state', (event) => {
    assertAuthorizedSender(event);
    return {
      isMaximized: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized()),
    };
  });

  ipcMain.handle('kadam:window-minimize', (event) => {
    assertAuthorizedSender(event);
    mainWindow?.minimize();
  });

  ipcMain.handle('kadam:window-toggle-maximize', (event) => {
    assertAuthorizedSender(event);
    if (!mainWindow || mainWindow.isDestroyed()) return { isMaximized: false };
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return { isMaximized: false };
    }
    mainWindow.maximize();
    return { isMaximized: true };
  });

  ipcMain.handle('kadam:window-close', (event) => {
    assertAuthorizedSender(event);
    mainWindow?.close();
  });

  ipcMain.handle('kadam:pick-files', async (event) => {
    assertAuthorizedSender(event);
    if (!mainWindow || mainWindow.isDestroyed()) return { cancelled: true, files: [] };

    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select files to upload to Kadam Cloud',
      buttonLabel: 'Upload',
      properties: ['openFile', 'multiSelections'],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { cancelled: true, files: [] };
    }

    const picked: Array<{
      token: string;
      name: string;
      size: number;
      mimeType: string;
      lastModified: number;
    }> = [];

    for (const filePath of result.filePaths) {
      try {
        const stat = await fs.promises.stat(filePath);
        if (!stat.isFile()) continue;
        const token = crypto.randomUUID();
        authorizedFileTokens.set(token, { filePath, size: stat.size });
        const ext = path.extname(filePath).toLowerCase();
        picked.push({
          token,
          name: path.basename(filePath),
          size: stat.size,
          mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
          lastModified: Math.round(stat.mtimeMs),
        });
      } catch {
        // Skip unreadable files
      }
    }

    return { cancelled: false, files: picked };
  });

  ipcMain.handle(
    'kadam:read-file-slice',
    async (event, args: { token?: string; offset?: number; length?: number }) => {
      assertAuthorizedSender(event);
      const token = typeof args?.token === 'string' ? args.token : '';
      const entry = authorizedFileTokens.get(token);
      if (!entry) {
        throw new Error('File access token is invalid or expired.');
      }
      const offset = Math.max(0, Math.floor(Number(args?.offset || 0)));
      const maxChunk = 16 * 1024 * 1024;
      const length = Math.max(0, Math.min(maxChunk, Math.floor(Number(args?.length || maxChunk))));
      const toRead = Math.min(length, Math.max(0, entry.size - offset));
      if (toRead === 0) {
        return new Uint8Array(0);
      }

      const handle = await fs.promises.open(entry.filePath, 'r');
      try {
        const buffer = Buffer.allocUnsafe(toRead);
        const { bytesRead } = await handle.read(buffer, 0, toRead, offset);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } finally {
        await handle.close();
      }
    }
  );

  ipcMain.handle('kadam:release-authorized-file', (event, args: { token?: string }) => {
    assertAuthorizedSender(event);
    if (typeof args?.token === 'string') {
      authorizedFileTokens.delete(args.token);
    }
  });

  ipcMain.handle('kadam:pick-folder', async (event) => {
    assertAuthorizedSender(event);
    if (!mainWindow || mainWindow.isDestroyed()) return { cancelled: true };

    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select local folder for Kadam Cloud sync',
      properties: ['openDirectory', 'createDirectory'],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { cancelled: true };
    }

    const folderPath = result.filePaths[0];
    const check = isSafeLocalSyncDirectory(folderPath);
    if (!check.valid) {
      return { cancelled: false, error: check.reason || 'Folder is not allowed for sync.' };
    }

    return {
      cancelled: false,
      folderPath: path.resolve(folderPath),
      folderName: path.basename(folderPath) || folderPath,
    };
  });

  ipcMain.handle('kadam:pick-default-download-dir', async (event) => {
    assertAuthorizedSender(event);
    if (!mainWindow || mainWindow.isDestroyed()) return { cancelled: true };

    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose default download folder',
      defaultPath: syncFoundation.getConfig().defaultDownloadDir,
      properties: ['openDirectory', 'createDirectory'],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { cancelled: true };
    }

    const chosen = path.resolve(result.filePaths[0]);
    const check = isSafeLocalSyncDirectory(chosen);
    if (!check.valid) {
      return { cancelled: false, error: check.reason || 'Invalid download directory.' };
    }

    const updated = await syncFoundation.updateConfig({ defaultDownloadDir: chosen });
    return { cancelled: false, config: updated };
  });

  ipcMain.handle(
    'kadam:save-download',
    async (
      event,
      params: {
        downloadId?: string;
        url?: string;
        fileName?: string;
        forceSaveAs?: boolean;
        notifyOnComplete?: boolean;
      }
    ) => {
      assertAuthorizedSender(event);
      const cfg = syncFoundation.getConfig();
      const url = typeof params?.url === 'string' ? params.url.trim() : '';
      if (!isAllowedDownloadUrl(url, cfg.backendUrl, !app.isPackaged)) {
        throw new Error('Blocked download from unverified URL.');
      }

      const safeName = sanitizeLocalFilename(params?.fileName || 'download');
      const downloadId =
        typeof params?.downloadId === 'string' && params.downloadId
          ? params.downloadId
          : crypto.randomUUID();

      let targetPath = '';
      const shouldPrompt = Boolean(params?.forceSaveAs ?? cfg.askWhereToSave);

      if (shouldPrompt && mainWindow && !mainWindow.isDestroyed()) {
        const dialogRes = await dialog.showSaveDialog(mainWindow, {
          title: 'Save file from Kadam Cloud',
          defaultPath: path.join(cfg.defaultDownloadDir, safeName),
          buttonLabel: 'Save',
        });
        if (dialogRes.canceled || !dialogRes.filePath) {
          return { cancelled: true, downloadId };
        }
        targetPath = path.resolve(dialogRes.filePath);
      } else {
        await fs.promises.mkdir(cfg.defaultDownloadDir, { recursive: true });
        targetPath = await resolveUniqueSavePath(cfg.defaultDownloadDir, safeName);
      }

      const emitProgress = (payload: {
        loadedBytes: number;
        totalBytes: number;
        progressPct: number;
        status: 'downloading' | 'success' | 'error';
        savedPath?: string;
        error?: string;
      }) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('kadam:download-progress', {
            downloadId,
            fileName: safeName,
            ...payload,
          });
        }
      };

      try {
        const res = await fetch(url);
        if (!res.ok || !res.body) {
          throw new Error(`Download failed with status ${res.status}.`);
        }

        const totalBytes = Number(res.headers.get('content-length') || '0');
        let loadedBytes = 0;

        await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
        const writer = fs.createWriteStream(targetPath);

        const nodeStream = Readable.fromWeb(res.body as any);
        await new Promise<void>((resolve, reject) => {
          nodeStream.on('data', (chunk: Buffer) => {
            loadedBytes += chunk.length;
            const pct =
              totalBytes > 0 ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100)) : 50;
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.setProgressBar(totalBytes > 0 ? loadedBytes / totalBytes : 0.5);
            }
            emitProgress({
              loadedBytes,
              totalBytes: totalBytes || loadedBytes,
              progressPct: pct,
              status: 'downloading',
            });
          });
          nodeStream.on('error', (err) => {
            writer.destroy();
            reject(err);
          });
          writer.on('error', reject);
          writer.on('finish', resolve);
          nodeStream.pipe(writer);
        });

        authorizedSavedPaths.add(targetPath);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setProgressBar(-1);
        }
        emitProgress({
          loadedBytes,
          totalBytes: totalBytes || loadedBytes,
          progressPct: 100,
          status: 'success',
          savedPath: targetPath,
        });

        if (params?.notifyOnComplete) {
          showDesktopNotification('Download complete', `${safeName} saved to ${path.dirname(targetPath)}`);
        }

        return {
          cancelled: false,
          downloadId,
          savedPath: targetPath,
          bytesWritten: loadedBytes,
        };
      } catch (err) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setProgressBar(-1);
        }
        const msg = err instanceof Error ? err.message : 'Unable to save file.';
        emitProgress({
          loadedBytes: 0,
          totalBytes: 0,
          progressPct: 0,
          status: 'error',
          error: msg,
        });
        throw new Error(msg);
      }
    }
  );

  ipcMain.handle('kadam:show-in-folder', (event, args: { filePath?: string }) => {
    assertAuthorizedSender(event);
    const target = typeof args?.filePath === 'string' ? path.resolve(args.filePath) : '';
    if (!target) {
      throw new Error('Invalid file path.');
    }
    const isAllowed =
      authorizedSavedPaths.has(target) ||
      syncFoundation.isAuthorizedFolder(target) ||
      isPathInsideBase(target, app.getPath('downloads'));
    if (!isAllowed) {
      throw new Error('Access denied for the requested path.');
    }
    shell.showItemInFolder(target);
  });

  ipcMain.handle('kadam:notify', (event, payload: { title?: string; body?: string }) => {
    assertAuthorizedSender(event);
    showDesktopNotification(payload?.title || APP_DISPLAY_NAME, payload?.body || '');
  });

  ipcMain.handle('kadam:set-taskbar-progress', (event, args: { progress?: number }) => {
    assertAuthorizedSender(event);
    const val = typeof args?.progress === 'number' ? args.progress : -1;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(val < 0 ? -1 : Math.max(0, Math.min(1, val)));
    }
  });

  ipcMain.handle(
    'kadam:api-request',
    async (
      event,
      params: {
        path?: string;
        method?: string;
        headers?: Record<string, string>;
        body?: string;
      }
    ) => {
      assertAuthorizedSender(event);
      const apiPath = typeof params?.path === 'string' ? params.path.trim() : '';
      if (!isAllowedApiPath(apiPath)) {
        return { ok: false, status: 400, body: JSON.stringify({ error: 'Invalid API path.' }) };
      }

      const method = (params?.method || 'GET').toUpperCase();
      if (!['GET', 'POST', 'DELETE'].includes(method)) {
        return { ok: false, status: 405, body: JSON.stringify({ error: 'Method not allowed.' }) };
      }

      const cfg = syncFoundation.getConfig();
      const base =
        DEV_SERVER_URL && isAllowedBackendOrigin(DEV_SERVER_URL, true)
          ? DEV_SERVER_URL.replace(/\/+$/, '')
          : cfg.backendUrl;

      if (!isAllowedBackendOrigin(base, !app.isPackaged || base.includes('localhost') || base.includes('127.0.0.1'))) {
        return {
          ok: false,
          status: 400,
          body: JSON.stringify({ error: 'Backend URL is not allowed.' }),
        };
      }

      const forwardHeaders: Record<string, string> = {};
      if (params?.headers && typeof params.headers === 'object') {
        for (const [k, v] of Object.entries(params.headers)) {
          const lower = k.toLowerCase();
          if ((lower === 'authorization' || lower === 'content-type') && typeof v === 'string') {
            forwardHeaders[k] = v;
          }
        }
      }

      try {
        const res = await fetch(`${base}${apiPath}`, {
          method,
          headers: forwardHeaders,
          body: method === 'GET' ? undefined : params?.body,
        });
        const text = await res.text();
        return {
          ok: res.ok,
          status: res.status,
          body: text,
        };
      } catch (err) {
        return {
          ok: false,
          status: 503,
          body: JSON.stringify({
            error: err instanceof Error ? err.message : 'Unable to reach Kadam Cloud server.',
          }),
        };
      }
    }
  );

  ipcMain.handle('kadam:update-config', async (event, patch: Record<string, unknown>) => {
    assertAuthorizedSender(event);
    const updated = await syncFoundation.updateConfig(patch as any);
    if (typeof patch?.launchOnStartup === 'boolean' && app.isPackaged) {
      app.setLoginItemSettings({
        openAtLogin: updated.launchOnStartup,
        path: process.execPath,
      });
    }
    if (typeof patch?.globalShortcutEnabled === 'boolean') {
      registerGlobalHotkeys();
    }
    updateTrayMenu();
    return updated;
  });

  ipcMain.handle(
    'kadam:sync-add-folder',
    async (
      event,
      params: {
        localPath: string;
        cloudFolderId: string | null;
        cloudFolderName: string;
        direction: SyncDirection;
      }
    ) => {
      assertAuthorizedSender(event);
      return syncFoundation.addSyncFolder(params);
    }
  );

  ipcMain.handle('kadam:sync-remove-folder', async (event, args: { id: string }) => {
    assertAuthorizedSender(event);
    return syncFoundation.removeSyncFolder(args.id);
  });

  ipcMain.handle('kadam:sync-toggle-pause', async (event, args: { id: string }) => {
    assertAuthorizedSender(event);
    return syncFoundation.toggleSyncFolderPause(args.id);
  });

  ipcMain.handle('kadam:sync-scan-folder', async (event, args: { id: string }) => {
    assertAuthorizedSender(event);
    return syncFoundation.scanSyncFolder(args.id);
  });

  ipcMain.handle('kadam:offline-cache-summary', async (event) => {
    assertAuthorizedSender(event);
    return syncFoundation.getOfflineCacheSummary();
  });

  ipcMain.handle('kadam:offline-cache-clear', async (event) => {
    assertAuthorizedSender(event);
    await syncFoundation.clearOfflineCache();
    return syncFoundation.getOfflineCacheSummary();
  });

  ipcMain.handle('kadam:updater-check', async (event) => {
    assertAuthorizedSender(event);
    return updaterService.checkForUpdates();
  });

  ipcMain.handle('kadam:updater-download', async (event) => {
    assertAuthorizedSender(event);
    return updaterService.downloadUpdate();
  });

  ipcMain.handle('kadam:updater-install', (event) => {
    assertAuthorizedSender(event);
    isQuitting = true;
    updaterService.quitAndInstall();
  });

  ipcMain.handle('kadam:updater-status', (event) => {
    assertAuthorizedSender(event);
    return updaterService.getStatus();
  });

  ipcMain.handle('kadam:open-external', async (event, args: { url?: string }) => {
    assertAuthorizedSender(event);
    const url = typeof args?.url === 'string' ? args.url.trim() : '';
    if (!isSafeExternalUrl(url)) {
      throw new Error('Blocked unsafe external URL.');
    }
    await shell.openExternal(url);
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    if (process.platform === 'win32') {
      app.setAppUserModelId(APP_USER_MODEL_ID);
    }

    // Deny unnecessary browser permissions by default
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });

    syncFoundation = new DesktopSyncFoundation(
      app.getPath('userData'),
      app.getPath('downloads'),
      process.env.KADAM_CLOUD_API_URL || process.env.PUBLIC_APP_URL
    );
    await syncFoundation.init();

    updaterService = new DesktopUpdaterService(() => mainWindow);
    updaterService.init();

    setupIpcHandlers();
    createMainWindow();
    createTray();
    registerGlobalHotkeys();

    if (syncFoundation.getConfig().autoCheckUpdates && app.isPackaged) {
      setTimeout(() => {
        void updaterService.checkForUpdates();
      }, 6000);
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      } else {
        showMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !syncFoundation?.getConfig().minimizeToTray) {
      app.quit();
    }
  });
}
