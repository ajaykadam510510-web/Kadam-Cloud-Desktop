import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  DownloadCloud,
  Keyboard,
  Minus,
  PauseCircle,
  Square,
  X,
} from 'lucide-react';
import { isDesktopApp } from '../lib/desktopBridge';
import { DesktopUpdateStatus } from '../types/desktop';

interface DesktopTitleBarProps {
  onOpenUpdates?: () => void;
}

const SHORTCUTS = [
  { keys: 'Ctrl + U', label: 'Upload files' },
  { keys: 'Ctrl + Shift + N', label: 'New folder' },
  { keys: 'Ctrl + F / K', label: 'Search drive' },
  { keys: 'Ctrl + R / F5', label: 'Refresh workspace' },
  { keys: 'Ctrl + Shift + T', label: 'Toggle transfers' },
  { keys: 'Ctrl + 1..5', label: 'Switch sections' },
  { keys: 'Ctrl + ,', label: 'Open Settings' },
  { keys: 'Ctrl + Alt + K', label: 'Show / hide window (Global)' },
];

export function DesktopTitleBar({ onOpenUpdates }: DesktopTitleBarProps) {
  const isDesktop = isDesktopApp();
  const [isMaximized, setIsMaximized] = useState(false);
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [syncPaused, setSyncPaused] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<DesktopUpdateStatus | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcutsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDesktop || !window.kadamDesktop) return;
    let mounted = true;

    void window.kadamDesktop
      .getDesktopInfo()
      .then((info) => {
        if (!mounted) return;
        setAppVersion(info.appVersion || '1.0.0');
        setSyncPaused(Boolean(info.config?.syncPaused));
        if (info.updateStatus) setUpdateStatus(info.updateStatus);
      })
      .catch(() => {});

    void window.kadamDesktop
      .getWindowState()
      .then((st) => {
        if (mounted) setIsMaximized(Boolean(st.isMaximized));
      })
      .catch(() => {});

    const unsubWin = window.kadamDesktop.onWindowStateChange((st) => {
      setIsMaximized(Boolean(st.isMaximized));
    });
    const unsubUpdate = window.kadamDesktop.onUpdateStatus((status) => {
      setUpdateStatus(status);
    });
    const unsubSync = window.kadamDesktop.onSyncPausedChange((paused) => {
      setSyncPaused(paused);
    });

    return () => {
      mounted = false;
      unsubWin();
      unsubUpdate();
      unsubSync();
    };
  }, [isDesktop]);

  useEffect(() => {
    if (!shortcutsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (shortcutsRef.current && !shortcutsRef.current.contains(e.target as Node)) {
        setShortcutsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [shortcutsOpen]);

  if (!isDesktop || !window.kadamDesktop) return null;

  const hasReadyUpdate = updateStatus?.state === 'downloaded';
  const hasAvailableUpdate = updateStatus?.state === 'available';

  return (
    <div className="h-[34px] w-full bg-[#101010] border-b border-[#242424] flex items-center justify-between select-none shrink-0 z-50 desktop-drag">
      {/* Left Brand + Version */}
      <div className="flex items-center gap-2.5 px-3 min-w-0">
        <span className="w-[18px] h-[18px] rounded-[4px] bg-[#D91B23] flex items-center justify-center text-white font-bold text-[11px] shrink-0">
          K
        </span>
        <span className="text-[12.5px] font-semibold text-[#F0F0F0] tracking-tight truncate">
          Kadam Cloud
        </span>
        <span className="text-[11px] text-[#7A7A7A] font-mono tabular-nums">
          v{appVersion}
        </span>

        {syncPaused && (
          <span className="desktop-no-drag ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-[#2B2416] border border-[#5B481F] text-[#F5A623] text-[10.5px] font-medium">
            <PauseCircle size={11} />
            <span>Sync paused</span>
          </span>
        )}

        {hasReadyUpdate && (
          <button
            type="button"
            onClick={() => window.kadamDesktop?.quitAndInstallUpdate()}
            className="desktop-no-drag ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#16C79A]/15 border border-[#16C79A]/40 text-[#16C79A] hover:bg-[#16C79A]/25 text-[11px] font-semibold transition-colors"
          >
            <CheckCircle2 size={11} />
            <span>Restart to update ({updateStatus?.availableVersion})</span>
          </button>
        )}

        {hasAvailableUpdate && !hasReadyUpdate && (
          <button
            type="button"
            onClick={() => {
              if (onOpenUpdates) onOpenUpdates();
              else void window.kadamDesktop?.downloadUpdate();
            }}
            className="desktop-no-drag ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#262626] border border-[#3A3A3A] text-[#E5E5E5] hover:bg-[#333333] text-[11px] font-medium transition-colors"
          >
            <DownloadCloud size={11} />
            <span>Update {updateStatus?.availableVersion} available</span>
          </button>
        )}
      </div>

      {/* Right Shortcuts + Native Window Controls */}
      <div className="flex items-center h-full desktop-no-drag">
        <div className="relative h-full flex items-center" ref={shortcutsRef}>
          <button
            type="button"
            onClick={() => setShortcutsOpen((v) => !v)}
            title="Keyboard shortcuts"
            aria-label="Keyboard shortcuts"
            className={`h-full px-2.5 flex items-center justify-center transition-colors ${
              shortcutsOpen
                ? 'bg-[#262626] text-white'
                : 'text-[#8E8E8E] hover:text-white hover:bg-[#222222]'
            }`}
          >
            <Keyboard size={14} />
          </button>

          {shortcutsOpen && (
            <div className="absolute right-0 top-[34px] w-[290px] bg-[#1D1D1D] border border-[#323232] rounded-[8px] shadow-2xl p-3 z-[80]">
              <p className="text-[12px] font-semibold text-white mb-2">
                Desktop Keyboard Shortcuts
              </p>
              <div className="space-y-1.5">
                {SHORTCUTS.map((s) => (
                  <div
                    key={s.keys}
                    className="flex items-center justify-between gap-2 text-[11.5px]"
                  >
                    <span className="text-[#A3A3A3]">{s.label}</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-[#282828] border border-[#383838] text-[#E5E5E5] font-mono text-[10.5px] whitespace-nowrap">
                      {s.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void window.kadamDesktop?.minimizeWindow()}
          title="Minimize"
          aria-label="Minimize window"
          className="h-full w-[42px] flex items-center justify-center text-[#B5B5B5] hover:text-white hover:bg-[#262626] transition-colors"
        >
          <Minus size={14} />
        </button>

        <button
          type="button"
          onClick={() => void window.kadamDesktop?.toggleMaximizeWindow()}
          title={isMaximized ? 'Restore' : 'Maximize'}
          aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
          className="h-full w-[42px] flex items-center justify-center text-[#B5B5B5] hover:text-white hover:bg-[#262626] transition-colors"
        >
          {isMaximized ? <Copy size={12} /> : <Square size={12} />}
        </button>

        <button
          type="button"
          onClick={() => void window.kadamDesktop?.closeWindow()}
          title="Close"
          aria-label="Close window"
          className="h-full w-[46px] flex items-center justify-center text-[#B5B5B5] hover:text-white hover:bg-[#D91B23] transition-colors"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
