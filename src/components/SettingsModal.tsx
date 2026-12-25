import React, { useState } from 'react';
import {
  CheckCircle2,
  CloudDownload,
  Gamepad2,
  Monitor,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import type { ControlLayout, GameSettings, GraphicsQuality, UpdateState } from '../game/types';
import {
  formatBytes,
  getFirebaseStorageBucketLabel,
  resolveStorageArtifactUrl,
  triggerFileDownload,
} from '../lib/updater';

export type SettingsTab = 'controls' | 'getapp' | 'updates';

interface SettingsModalProps {
  open: boolean;
  initialTab: SettingsTab;
  settings: GameSettings;
  updateState: UpdateState;
  canInstallPwa: boolean;
  onClose: () => void;
  onChangeSettings: (next: GameSettings) => void;
  onCheckUpdates: (channel?: 'stable' | 'beta') => void;
  onStartDownloadUpdate: () => void;
  onInstallPwa: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab,
  settings,
  updateState,
  canInstallPwa,
  onClose,
  onChangeSettings,
  onCheckUpdates,
  onStartDownloadUpdate,
  onInstallPwa,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [kitStatus, setKitStatus] = useState<string | null>(null);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const storageBucket = getFirebaseStorageBucketLabel();

  const handleGetNative = async (platform: 'android' | 'windows') => {
    setKitStatus(`Checking Firebase Storage for ${platform === 'android' ? 'APK' : 'EXE'}…`);
    const storagePath =
      platform === 'android'
        ? updateState.latest?.storagePathApk || 'releases/1.0.0/tetherbound.apk'
        : updateState.latest?.storagePathExe || 'releases/1.0.0/tetherbound-setup.exe';

    const directUrl = await resolveStorageArtifactUrl(storagePath);
    if (directUrl) {
      triggerFileDownload(
        directUrl,
        platform === 'android' ? 'tetherbound.apk' : 'tetherbound-setup.exe',
      );
      setKitStatus(`Started direct Firebase Storage download for ${platform === 'android' ? 'Android APK' : 'Windows EXE'}.`);
      return;
    }

    // No compiled binary uploaded yet in Firebase Storage: download the real packaging kit
    triggerFileDownload(
      `/api/releases/kit/${platform}`,
      `tetherbound-${platform}-build-kit.json`,
    );
    setKitStatus(
      platform === 'android'
        ? 'No signed .apk uploaded yet in Firebase Storage. Downloaded real Capacitor Android APK build kit.'
        : 'No signed .exe uploaded yet in Firebase Storage. Downloaded real Electron Windows EXE build kit.',
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Settings and Get App"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#101828] border border-amber-300/25 shadow-2xl text-slate-100 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700/80">
          <h2 className="text-lg font-black tracking-wide text-amber-50">Settings &amp; Get App</h2>
          <button
            type="button"
            aria-label="Close Settings"
            onClick={onClose}
            className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1.5 px-5 pt-3 border-b border-slate-800">
          {([
            ['controls', 'Controls & Video', Gamepad2],
            ['getapp', 'Get App (APK / EXE)', Smartphone],
            ['updates', 'Cloud Updates', CloudDownload],
          ] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
                tab === key
                  ? 'border-amber-400 text-amber-200'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
          {tab === 'controls' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-200/80 mb-2">
                  Platform Control Layout
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['auto', 'pc', 'android'] as ControlLayout[]).map((layout) => (
                    <button
                      key={layout}
                      type="button"
                      onClick={() => onChangeSettings({ ...settings, controlLayout: layout })}
                      className={`py-2.5 rounded-lg border text-xs font-bold uppercase tracking-wider cursor-pointer ${
                        settings.controlLayout === layout
                          ? 'bg-amber-400 text-slate-950 border-amber-300'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {layout === 'auto' ? 'Auto Detect' : layout === 'pc' ? 'PC Keyboard' : 'Android Touch'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-200/80 mb-2">
                  Graphics Quality
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['high', 'balanced', 'performance'] as GraphicsQuality[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onChangeSettings({ ...settings, graphicsQuality: q })}
                      className={`py-2.5 rounded-lg border text-xs font-bold uppercase tracking-wider cursor-pointer ${
                        settings.graphicsQuality === q
                          ? 'bg-sky-400 text-slate-950 border-sky-300'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Rope Chain Length</span>
                    <span className="tabular-nums text-amber-300">{settings.ropeLength.toFixed(1)}m</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={11}
                    step={0.5}
                    value={settings.ropeLength}
                    onChange={(e) => onChangeSettings({ ...settings, ropeLength: Number(e.target.value) })}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>Camera Sensitivity</span>
                    <span className="tabular-nums text-sky-300">{settings.sensitivity.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.0}
                    step={0.1}
                    value={settings.sensitivity}
                    onChange={(e) => onChangeSettings({ ...settings, sensitivity: Number(e.target.value) })}
                    className="w-full accent-sky-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>SFX Volume</span>
                    <span className="tabular-nums text-amber-300">{Math.round(settings.sfxVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.sfxVolume}
                    onChange={(e) => onChangeSettings({ ...settings, sfxVolume: Number(e.target.value) })}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div className="flex flex-col justify-center gap-2">
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.invertY}
                      onChange={(e) => onChangeSettings({ ...settings, invertY: e.target.checked })}
                      className="accent-amber-400"
                    />
                    Invert Camera Y-Axis
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.muted}
                      onChange={(e) => onChangeSettings({ ...settings, muted: e.target.checked })}
                      className="accent-amber-400"
                    />
                    Mute All Sound
                  </label>
                </div>
              </div>
            </div>
          )}

          {tab === 'getapp' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-slate-900 border border-slate-700/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-amber-100">Install Web App (Instant)</div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Works offline-ready in fullscreen landscape on Android Chrome &amp; Windows Edge.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onInstallPwa}
                  disabled={!canInstallPwa}
                  className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-bold text-xs disabled:opacity-45 hover:bg-emerald-400 cursor-pointer shrink-0"
                >
                  {canInstallPwa ? 'Install Now' : 'Use Browser Install'}
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-900 border border-amber-300/20 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 font-bold text-amber-200">
                      <Smartphone className="w-4 h-4" />
                      Android App (.apk)
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      Fetches signed <code className="text-slate-300">tetherbound.apk</code> from Firebase Storage or downloads the ready Capacitor build kit.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleGetNative('android')}
                    className="w-full py-2.5 rounded-lg bg-amber-400 text-slate-950 font-bold text-xs hover:bg-amber-300 cursor-pointer"
                  >
                    Get Android APK / Kit
                  </button>
                </div>

                <div className="rounded-xl bg-slate-900 border border-sky-300/20 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 font-bold text-sky-200">
                      <Monitor className="w-4 h-4" />
                      Windows App (.exe)
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      Fetches signed <code className="text-slate-300">tetherbound-setup.exe</code> from Firebase Storage or downloads the Electron NSIS kit.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleGetNative('windows')}
                    className="w-full py-2.5 rounded-lg bg-sky-400 text-slate-950 font-bold text-xs hover:bg-sky-300 cursor-pointer"
                  >
                    Get Windows EXE / Kit
                  </button>
                </div>
              </div>

              {kitStatus && (
                <div className="rounded-lg bg-slate-800 border border-amber-300/30 px-3.5 py-2.5 text-xs text-amber-100">
                  {kitStatus}
                </div>
              )}

              <div className="rounded-lg bg-slate-900/70 border border-slate-700/70 px-3.5 py-2.5 text-[11px] text-slate-400 leading-relaxed">
                This cloud sandbox runs without Android SDK/JDK or Windows Wine/NSIS, so native binaries are compiled cleanly via the included <code className="text-slate-200">.github/workflows/build-native.yml</code> workflow (Capacitor APK + Electron EXE). Upload compiled binaries to Firebase Storage <code className="text-slate-200">{storageBucket}</code> to serve direct in-game downloads.
              </div>
            </div>
          )}

          {tab === 'updates' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-900 border border-slate-700/80 p-4">
                <div>
                  <div className="text-xs uppercase tracking-wider text-slate-400 font-bold">
                    Installed Version
                  </div>
                  <div className="text-2xl font-black tabular-nums text-amber-50">
                    v{updateState.currentVersion}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Storage: {storageBucket}
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => onCheckUpdates('stable')}
                    disabled={updateState.status === 'checking' || updateState.status === 'downloading'}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-amber-400 text-slate-950 font-bold text-xs hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${updateState.status === 'checking' ? 'animate-spin' : ''}`} />
                    Check for Updates
                  </button>
                  <button
                    type="button"
                    onClick={() => onCheckUpdates('beta')}
                    disabled={updateState.status === 'checking' || updateState.status === 'downloading'}
                    className="px-4 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-slate-200 font-semibold text-[11px] hover:bg-slate-700 cursor-pointer"
                  >
                    Check Beta Channel
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.autoCheckUpdates}
                  onChange={(e) => onChangeSettings({ ...settings, autoCheckUpdates: e.target.checked })}
                  className="accent-amber-400"
                />
                Automatically check Firebase Storage for updates on startup
              </label>

              {updateState.status === 'up-to-date' && (
                <div className="flex items-center gap-2 rounded-lg bg-emerald-950/60 border border-emerald-500/40 px-3.5 py-2.5 text-xs text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  You are on the latest stable version (v{updateState.currentVersion}).
                </div>
              )}

              {(updateState.status === 'available' ||
                updateState.status === 'downloading' ||
                updateState.status === 'ready') &&
                updateState.latest && (
                  <div className="rounded-xl bg-slate-900 border border-amber-400/35 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="font-bold text-amber-200">
                        Update v{updateState.latest.version} ({updateState.latest.channel})
                      </div>
                      <span className="text-xs text-slate-400 tabular-nums">
                        {formatBytes(updateState.latest.fileSizeBytes)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {updateState.latest.releaseNotes}
                    </p>

                    {(updateState.status === 'downloading' || updateState.status === 'ready') && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-semibold tabular-nums">
                          <span>{updateState.status === 'ready' ? 'Download complete' : 'Downloading in background…'}</span>
                          <span className="text-amber-300">{updateState.progress}%</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-amber-400 transition-all duration-150"
                            style={{ width: `${updateState.progress}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {updateState.status === 'available' && (
                      <button
                        type="button"
                        onClick={onStartDownloadUpdate}
                        className="w-full py-2.5 rounded-lg bg-amber-400 text-slate-950 font-bold text-xs hover:bg-amber-300 cursor-pointer"
                      >
                        Download Update Package
                      </button>
                    )}
                  </div>
                )}

              {updateState.status === 'error' && updateState.errorMessage && (
                <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200">
                  {updateState.errorMessage}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
