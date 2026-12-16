import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  isAllowedApiPath,
  isAllowedBackendOrigin,
  isAllowedDownloadUrl,
  isAllowedRendererSender,
  isPathInsideBase,
  isSafeExternalUrl,
  isSafeLocalSyncDirectory,
  sanitizeLocalFilename,
} from '../electron/security.ts';
import { DesktopSyncFoundation } from '../electron/syncFoundation.ts';
import { getPublicAppOrigin } from '../src/lib/appOrigin.ts';

test('electron security rejects unsafe external URLs and accepts https URLs', () => {
  assert.equal(isSafeExternalUrl('https://kadam-cloud.onrender.com/share/abc'), true);
  assert.equal(isSafeExternalUrl('http://localhost:3000'), true);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('file:///C:/Windows/System32/cmd.exe'), false);
  assert.equal(isSafeExternalUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('electron security enforces backend origin and API path allowlists', () => {
  assert.equal(isAllowedBackendOrigin('https://kadam-cloud.onrender.com', false), true);
  assert.equal(isAllowedBackendOrigin('https://demo.supabase.co', false), true);
  assert.equal(isAllowedBackendOrigin('http://localhost:3000', true), true);
  assert.equal(isAllowedBackendOrigin('http://localhost:3000', false), false);
  assert.equal(isAllowedBackendOrigin('https://evil.example.com', false), false);

  assert.equal(isAllowedApiPath('/api/public-config'), true);
  assert.equal(isAllowedApiPath('/api/shares/create'), true);
  assert.equal(isAllowedApiPath('/api/../etc/passwd'), false);
  assert.equal(isAllowedApiPath('https://evil.example.com/api/public-config'), false);
  assert.equal(isAllowedApiPath('/other/endpoint'), false);
});

test('electron security validates download URLs and sanitizes filenames', () => {
  const backend = 'https://kadam-cloud.onrender.com';
  assert.equal(
    isAllowedDownloadUrl('https://xyz.supabase.co/storage/v1/object/sign/kadam-cloud-files/a.pdf?token=1', backend, false),
    true
  );
  assert.equal(isAllowedDownloadUrl('https://kadam-cloud.onrender.com/api/shares/abc/download', backend, false), true);
  assert.equal(isAllowedDownloadUrl('blob:file:///1234', backend, false), false);
  assert.equal(isAllowedDownloadUrl('http://127.0.0.1:3000/api/download', backend, true), true);
  assert.equal(isAllowedDownloadUrl('https://evil.example.com/payload.exe', backend, false), false);

  assert.equal(sanitizeLocalFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeLocalFilename('report:2026*?.pdf'), 'report_2026__.pdf');
  assert.equal(sanitizeLocalFilename('   '), 'download');
});

test('electron security validates renderer sender origin and path containment', () => {
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndexUrl = `file://${path.join(distDir, 'index.html').replace(/\\/g, '/')}`;
  assert.equal(isAllowedRendererSender(distIndexUrl, undefined, distDir), true);
  assert.equal(isAllowedRendererSender('http://localhost:3000/drive', 'http://localhost:3000', distDir), true);
  assert.equal(isAllowedRendererSender('https://evil.example.com', 'http://localhost:3000', distDir), false);

  const baseDir = path.resolve(os.tmpdir(), 'kadam-base');
  assert.equal(isPathInsideBase(path.join(baseDir, 'sub', 'file.txt'), baseDir), true);
  assert.equal(isPathInsideBase(path.resolve(os.tmpdir(), 'outside.txt'), baseDir), false);
});

test('electron security blocks dangerous system directories for sync', () => {
  assert.equal(isSafeLocalSyncDirectory('/').valid, false);
  assert.equal(isSafeLocalSyncDirectory('C:\\Windows').valid, false);
  assert.equal(isSafeLocalSyncDirectory('C:\\Windows\\System32').valid, false);
  assert.equal(isSafeLocalSyncDirectory('/etc').valid, false);
  assert.equal(isSafeLocalSyncDirectory(path.join(os.homedir(), 'Documents', 'KadamSync')).valid, true);
});

test('DesktopSyncFoundation persists config, scans safe folders, and manages offline cache', async () => {
  const tmpRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kadam-desktop-test-'));
  const userDataDir = path.join(tmpRoot, 'userdata');
  const downloadsDir = path.join(tmpRoot, 'downloads');
  const syncSourceDir = path.join(tmpRoot, 'MySyncFolder');
  await fs.promises.mkdir(syncSourceDir, { recursive: true });
  await fs.promises.writeFile(path.join(syncSourceDir, 'notes.txt'), 'hello desktop', 'utf8');

  try {
    const foundation = new DesktopSyncFoundation(userDataDir, downloadsDir);
    const initial = await foundation.init();
    assert.equal(initial.minimizeToTray, true);
    assert.equal(initial.backendUrl, 'https://kadam-cloud.onrender.com');

    const added = await foundation.addSyncFolder({
      localPath: syncSourceDir,
      cloudFolderId: null,
      cloudFolderName: 'Cloud drive (Root)',
      direction: 'two_way',
    });
    assert.ok(added.id);

    const scanned = await foundation.scanSyncFolder(added.id);
    assert.equal(scanned.localFileCount, 1);
    assert.equal(scanned.localTotalBytes, Buffer.byteLength('hello desktop', 'utf8'));

    const paused = await foundation.toggleSyncFolderPause(added.id);
    assert.equal(paused.syncFolders[0].paused, true);

    const cacheSummary = await foundation.getOfflineCacheSummary();
    assert.equal(cacheSummary.fileCount, 0);

    await assert.rejects(() =>
      foundation.addSyncFolder({
        localPath: '/',
        cloudFolderId: null,
        cloudFolderName: 'Root',
        direction: 'two_way',
      })
    );

    const afterRemove = await foundation.removeSyncFolder(added.id);
    assert.equal(afterRemove.syncFolders.length, 0);
  } finally {
    await fs.promises.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('getPublicAppOrigin never returns file:// for desktop sessions', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window: unknown }).window = {
      location: { origin: 'file://', protocol: 'file:' },
      kadamDesktop: { isElectron: true },
    };
    const origin = getPublicAppOrigin('https://kadam-cloud.onrender.com');
    assert.equal(origin, 'https://kadam-cloud.onrender.com');

    const fallback = getPublicAppOrigin(null);
    assert.equal(fallback, 'https://kadam-cloud.onrender.com');
  } finally {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

test('Electron main & preload enforce contextIsolation, sandbox, no nodeIntegration, and no service-role keys', () => {
  const mainSrc = fs.readFileSync(path.join(process.cwd(), 'electron', 'main.ts'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(process.cwd(), 'electron', 'preload.ts'), 'utf8');

  assert.match(mainSrc, /contextIsolation:\s*true/);
  assert.match(mainSrc, /nodeIntegration:\s*false/);
  assert.match(mainSrc, /sandbox:\s*true/);
  assert.match(mainSrc, /webSecurity:\s*true/);
  assert.equal(mainSrc.includes('SUPABASE_SERVICE_ROLE_KEY'), false);
  assert.equal(preloadSrc.includes('SUPABASE_SERVICE_ROLE_KEY'), false);
  assert.match(preloadSrc, /contextBridge\.exposeInMainWorld\('kadamDesktop'/);
});
