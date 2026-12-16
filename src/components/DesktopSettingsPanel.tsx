import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  DownloadCloud,
  FolderOpen,
  FolderSync,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { CloudFolder } from '../types/cloud';
import {
  DesktopConfig,
  DesktopSyncDirection,
  DesktopUpdateStatus,
} from '../types/desktop';
import { formatBytes } from '../lib/format';
import { isDesktopApp } from '../lib/desktopBridge';

interface DesktopSettingsPanelProps {
  folders: CloudFolder[];
}

function DesktopSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`w-9 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
        checked ? 'bg-[#16C79A]' : 'bg-[#3A3A3A]'
      }`}
    >
      <span
        className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function DesktopSettingsPanel({ folders }: DesktopSettingsPanelProps) {
  const isDesktop = isDesktopApp();
  const [config, setConfig] = useState<DesktopConfig | null>(null);
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [updateStatus, setUpdateStatus] = useState<DesktopUpdateStatus | null>(null);
  const [cacheSummary, setCacheSummary] = useState<{
    cacheDir: string;
    fileCount: number;
    totalBytes: number;
    pinnedCount: number;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncDirection, setSyncDirection] = useState<DesktopSyncDirection>('two_way');
  const [selectedCloudFolderId, setSelectedCloudFolderId] = useState<string>('');
  const [scanningId, setScanningId] = useState<string | null>(null);

  const activeCloudFolders = folders.filter((f) => !f.deletedAt && !f.isTrashed);

  useEffect(() => {
    if (!isDesktop || !window.kadamDesktop) return;
    let active = true;

    void window.kadamDesktop
      .getDesktopInfo()
      .then((info) => {
        if (!active) return;
        setConfig(info.config);
        setAppVersion(info.appVersion || '1.0.0');
        setUpdateStatus(info.updateStatus);
      })
      .catch(() => {});

    void window.kadamDesktop
      .getOfflineCacheSummary()
      .then((summary) => {
        if (active) setCacheSummary(summary);
      })
      .catch(() => {});

    const unsubUpdate = window.kadamDesktop.onUpdateStatus((status) => {
      if (active) setUpdateStatus(status);
    });
    const unsubSync = window.kadamDesktop.onSyncPausedChange((paused) => {
      if (active) {
        setConfig((prev) => (prev ? { ...prev, syncPaused: paused } : prev));
      }
    });

    return () => {
      active = false;
      unsubUpdate();
      unsubSync();
    };
  }, [isDesktop]);

  if (!isDesktop || !window.kadamDesktop || !config) return null;

  const flashStatus = (msg: string) => {
    setErrorMsg(null);
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 2600);
  };

  const updateDesktopConfig = async (patch: Partial<DesktopConfig>) => {
    try {
      const next = await window.kadamDesktop!.updateConfig(patch);
      setConfig(next);
      flashStatus('Desktop preference saved');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save desktop setting.');
    }
  };

  const handleChangeDownloadDir = async () => {
    try {
      const res = await window.kadamDesktop!.pickDefaultDownloadDir();
      if (res.error) {
        setErrorMsg(res.error);
        return;
      }
      if (!res.cancelled && res.config) {
        setConfig(res.config);
        flashStatus('Default download folder updated');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to select download folder.');
    }
  };

  const handleAddSyncFolder = async () => {
    setErrorMsg(null);
    try {
      const picked = await window.kadamDesktop!.pickFolder();
      if (picked.error) {
        setErrorMsg(picked.error);
        return;
      }
      if (picked.cancelled || !picked.folderPath) return;

      const cloudFolder = activeCloudFolders.find((f) => f.id === selectedCloudFolderId) || null;
      await window.kadamDesktop!.addSyncFolder({
        localPath: picked.folderPath,
        cloudFolderId: cloudFolder ? cloudFolder.id : null,
        cloudFolderName: cloudFolder ? cloudFolder.name : 'Cloud drive (Root)',
        direction: syncDirection,
      });

      const info = await window.kadamDesktop!.getDesktopInfo();
      setConfig(info.config);
      flashStatus(`Linked local folder: ${picked.folderName || picked.folderPath}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to link local sync folder.');
    }
  };

  const handleScanSyncFolder = async (id: string) => {
    setScanningId(id);
    setErrorMsg(null);
    try {
      await window.kadamDesktop!.scanSyncFolder(id);
      const info = await window.kadamDesktop!.getDesktopInfo();
      setConfig(info.config);
      flashStatus('Local folder scanned');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to scan local folder.');
    } finally {
      setScanningId(null);
    }
  };

  const handleClearOfflineCache = async () => {
    try {
      const next = await window.kadamDesktop!.clearOfflineCache();
      setCacheSummary(next);
      flashStatus('Offline cache cleared');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to clear offline cache.');
    }
  };

  return (
    <div className="space-y-10">
      {statusMessage && (
        <div className="px-4 py-2.5 rounded-[6px] bg-[#16C79A]/15 border border-[#16C79A]/40 text-[#16C79A] text-[13px] flex items-center gap-2">
          <CheckCircle2 size={15} />
          <span>{statusMessage}</span>
        </div>
      )}
      {errorMsg && (
        <div className="px-4 py-2.5 rounded-[6px] bg-[#D91B23]/15 border border-[#D91B23]/40 text-[#FCA5A5] text-[13px]">
          {errorMsg}
        </div>
      )}

      {/* Windows Window & System Tray Behavior */}
      <section
        id="settings-desktop-app"
        className="flex flex-col md:flex-row gap-6 md:gap-10 pb-8 border-b border-[#282828]"
      >
        <div className="md:w-[200px] shrink-0">
          <h2 className="text-[16px] font-semibold text-white">Windows integration</h2>
          <p className="text-[12px] text-[#7A7A7A] mt-1 leading-relaxed">
            Configure system tray behavior, startup launch, and desktop shortcuts.
          </p>
        </div>

        <div className="flex-1 min-w-0 divide-y divide-[#282828]">
          <div className="pb-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="text-[13.5px] font-medium text-white">Minimize to System Tray on close</p>
              <p className="text-[12px] text-[#7A7A7A] mt-0.5">
                Keep background uploads, downloads, and sync active when closing the window.
              </p>
            </div>
            <DesktopSwitch
              checked={config.minimizeToTray}
              label="Minimize to System Tray on close"
              onChange={(next) => void updateDesktopConfig({ minimizeToTray: next })}
            />
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="text-[13.5px] font-medium text-white">Launch Kadam Cloud at startup</p>
              <p className="text-[12px] text-[#7A7A7A] mt-0.5">
                Start automatically in the background when you sign in to Windows.
              </p>
            </div>
            <DesktopSwitch
              checked={config.launchOnStartup}
              label="Launch Kadam Cloud at startup"
              onChange={(next) => void updateDesktopConfig({ launchOnStartup: next })}
            />
          </div>

          <div className="pt-3.5 flex items-center justify-between gap-4">
            <div>
              <p className="text-[13.5px] font-medium text-white">
                Global quick-summon shortcut (Ctrl + Alt + K)
              </p>
              <p className="text-[12px] text-[#7A7A7A] mt-0.5">
                Show or minimize Kadam Cloud from anywhere on Windows.
              </p>
            </div>
            <DesktopSwitch
              checked={config.globalShortcutEnabled}
              label="Global quick-summon shortcut"
              onChange={(next) => void updateDesktopConfig({ globalShortcutEnabled: next })}
            />
          </div>
        </div>
      </section>

      {/* Downloads & Local Storage */}
      <section
        id="settings-desktop-downloads"
        className="flex flex-col md:flex-row gap-6 md:gap-10 pb-8 border-b border-[#282828]"
      >
        <div className="md:w-[200px] shrink-0">
          <h2 className="text-[16px] font-semibold text-white">Downloads &amp; folders</h2>
          <p className="text-[12px] text-[#7A7A7A] mt-1 leading-relaxed">
            Control where downloaded cloud files are saved on your PC.
          </p>
        </div>

        <div className="flex-1 min-w-0 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[13.5px] font-medium text-white">Ask where to save each file</p>
              <p className="text-[12px] text-[#7A7A7A] mt-0.5">
                Show a Windows Save dialog before downloading files.
              </p>
            </div>
            <DesktopSwitch
              checked={config.askWhereToSave}
              label="Ask where to save each file"
              onChange={(next) => void updateDesktopConfig({ askWhereToSave: next })}
            />
          </div>

          <div className="rounded-[8px] border border-[#2C2C2C] bg-[#181818] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[#A3A3A3]">Default download folder</p>
              <p className="text-[13px] font-mono text-white truncate mt-0.5">
                {config.defaultDownloadDir}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void window.kadamDesktop?.showInFolder(config.defaultDownloadDir)}
                className="h-[34px] px-3 rounded-[4px] bg-[#262626] hover:bg-[#333333] text-white text-[12.5px] font-medium inline-flex items-center gap-1.5"
              >
                <FolderOpen size={14} />
                <span>Open</span>
              </button>
              <button
                type="button"
                onClick={() => void handleChangeDownloadDir()}
                className="h-[34px] px-3.5 rounded-[4px] bg-white hover:bg-[#E5E5E5] text-[#141414] text-[12.5px] font-semibold"
              >
                Change folder
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Folder Sync & Offline Foundation */}
      <section
        id="settings-desktop-sync"
        className="flex flex-col md:flex-row gap-6 md:gap-10 pb-8 border-b border-[#282828]"
      >
        <div className="md:w-[200px] shrink-0">
          <h2 className="text-[16px] font-semibold text-white">Local sync &amp; offline</h2>
          <p className="text-[12px] text-[#7A7A7A] mt-1 leading-relaxed">
            Link local Windows folders to Cloud drive and manage offline cache storage.
          </p>
        </div>

        <div className="flex-1 min-w-0 space-y-5">
          <div className="rounded-[8px] border border-[#2C2C2C] bg-[#181818] p-4 space-y-3">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold text-white">
              <FolderSync size={16} className="text-[#16C79A]" />
              <span>Link a local Windows folder</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11.5px] text-[#9A9A9A] mb-1">
                  Target Cloud drive folder
                </label>
                <select
                  value={selectedCloudFolderId}
                  onChange={(e) => setSelectedCloudFolderId(e.target.value)}
                  className="w-full h-[36px] px-3 rounded-[4px] bg-[#141414] border border-[#343434] text-[13px] text-white outline-none"
                >
                  <option value="">Cloud drive (Root)</option>
                  {activeCloudFolders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11.5px] text-[#9A9A9A] mb-1">Sync direction</label>
                <select
                  value={syncDirection}
                  onChange={(e) => setSyncDirection(e.target.value as DesktopSyncDirection)}
                  className="w-full h-[36px] px-3 rounded-[4px] bg-[#141414] border border-[#343434] text-[13px] text-white outline-none"
                >
                  <option value="two_way">Two-way sync</option>
                  <option value="device_to_cloud">Windows PC to Cloud</option>
                  <option value="cloud_to_device">Cloud to Windows PC</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleAddSyncFolder()}
              className="h-[36px] px-4 rounded-[4px] bg-[#16C79A] hover:bg-[#13B38A] text-[#09221B] text-[13px] font-bold inline-flex items-center gap-2"
            >
              <FolderOpen size={15} />
              <span>Choose local folder</span>
            </button>
          </div>

          {config.syncFolders.length > 0 && (
            <div className="rounded-[8px] border border-[#2C2C2C] bg-[#181818] divide-y divide-[#252525]">
              {config.syncFolders.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-white truncate">
                      {item.localPath}
                    </p>
                    <p className="text-[11.5px] text-[#9A9A9A] mt-0.5">
                      Cloud: {item.cloudFolderName} ·{' '}
                      {item.direction === 'two_way'
                        ? 'Two-way'
                        : item.direction === 'device_to_cloud'
                          ? 'PC → Cloud'
                          : 'Cloud → PC'}
                      {typeof item.localFileCount === 'number'
                        ? ` · ${item.localFileCount} files (${formatBytes(item.localTotalBytes || 0)})`
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={scanningId === item.id}
                      onClick={() => void handleScanSyncFolder(item.id)}
                      title="Scan local folder"
                      className="h-[30px] px-2.5 rounded-[4px] bg-[#262626] hover:bg-[#323232] text-white text-[12px] inline-flex items-center gap-1"
                    >
                      <RefreshCw size={12} className={scanningId === item.id ? 'animate-spin' : ''} />
                      <span>Scan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void window.kadamDesktop?.toggleSyncFolderPause(item.id).then(setConfig)
                      }
                      title={item.paused ? 'Resume' : 'Pause'}
                      className="h-[30px] px-2.5 rounded-[4px] bg-[#262626] hover:bg-[#323232] text-white text-[12px] inline-flex items-center gap-1"
                    >
                      {item.paused ? <Play size={12} /> : <Pause size={12} />}
                      <span>{item.paused ? 'Resume' : 'Pause'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void window.kadamDesktop?.removeSyncFolder(item.id).then(setConfig)
                      }
                      title="Unlink folder"
                      className="h-[30px] px-2 rounded-[4px] bg-[#262626] hover:bg-[#3B1E20] text-[#FCA5A5]"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Offline Cache Foundation */}
          <div className="rounded-[8px] border border-[#2C2C2C] bg-[#181818] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <HardDrive size={18} className="text-[#A3A3A3] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-white">Offline cache storage</p>
                <p className="text-[11.5px] text-[#9A9A9A] mt-0.5 tabular-nums">
                  {cacheSummary
                    ? `${cacheSummary.fileCount} cached files · ${formatBytes(cacheSummary.totalBytes)}`
                    : 'Ready for offline access'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleClearOfflineCache()}
              className="h-[32px] px-3 rounded-[4px] bg-[#262626] hover:bg-[#333333] text-white text-[12px] font-medium shrink-0"
            >
              Clear cache
            </button>
          </div>
        </div>
      </section>

      {/* Automatic Updates */}
      <section
        id="settings-desktop-updates"
        className="flex flex-col md:flex-row gap-6 md:gap-10 pb-6"
      >
        <div className="md:w-[200px] shrink-0">
          <h2 className="text-[16px] font-semibold text-white">Desktop updates</h2>
          <p className="text-[12px] text-[#7A7A7A] mt-1 leading-relaxed">
            Keep your Kadam Cloud Windows app up to date.
          </p>
        </div>

        <div className="flex-1 min-w-0 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[13.5px] font-medium text-white">Automatically check for updates</p>
              <p className="text-[12px] text-[#7A7A7A] mt-0.5">
                Current version: <span className="font-mono text-[#D4D4D4]">v{appVersion}</span>
              </p>
            </div>
            <DesktopSwitch
              checked={config.autoCheckUpdates}
              label="Automatically check for updates"
              onChange={(next) => void updateDesktopConfig({ autoCheckUpdates: next })}
            />
          </div>

          <div className="rounded-[8px] border border-[#2C2C2C] bg-[#181818] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-white">
                {updateStatus?.message || 'Ready to check for Kadam Cloud Desktop updates.'}
              </p>
              {updateStatus?.state === 'downloading' &&
                typeof updateStatus.progressPct === 'number' && (
                  <div className="mt-2 w-48 h-1.5 bg-[#2A2A2A] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#16C79A]"
                      style={{ width: `${updateStatus.progressPct}%` }}
                    />
                  </div>
                )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {updateStatus?.state === 'available' && (
                <button
                  type="button"
                  onClick={() => void window.kadamDesktop?.downloadUpdate()}
                  className="h-[34px] px-3.5 rounded-[4px] bg-[#16C79A] hover:bg-[#13B38A] text-[#09221B] text-[12.5px] font-bold inline-flex items-center gap-1.5"
                >
                  <DownloadCloud size={14} />
                  <span>Download update</span>
                </button>
              )}
              {updateStatus?.state === 'downloaded' && (
                <button
                  type="button"
                  onClick={() => window.kadamDesktop?.quitAndInstallUpdate()}
                  className="h-[34px] px-3.5 rounded-[4px] bg-[#16C79A] hover:bg-[#13B38A] text-[#09221B] text-[12.5px] font-bold"
                >
                  Restart &amp; install
                </button>
              )}
              <button
                type="button"
                disabled={updateStatus?.state === 'checking'}
                onClick={() => void window.kadamDesktop?.checkForUpdates()}
                className="h-[34px] px-3.5 rounded-[4px] bg-[#262626] hover:bg-[#333333] disabled:opacity-50 text-white text-[12.5px] font-medium inline-flex items-center gap-1.5"
              >
                <RefreshCw
                  size={13}
                  className={updateStatus?.state === 'checking' ? 'animate-spin' : ''}
                />
                <span>Check for updates</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
