import React from 'react';
import { CloudDownload, X } from 'lucide-react';
import type { UpdateState } from '../game/types';
import { formatBytes } from '../lib/updater';

interface UpdateModalProps {
  updateState: UpdateState;
  onDownload: () => void;
  onDismiss: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  updateState,
  onDownload,
  onDismiss,
}) => {
  const showPopup =
    !updateState.dismissed &&
    updateState.latest &&
    (updateState.status === 'available' ||
      updateState.status === 'downloading' ||
      updateState.status === 'ready');

  if (!showPopup || !updateState.latest) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70"
      role="dialog"
      aria-modal="true"
      aria-label="New Game Update Available"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#101828] border border-amber-400/45 shadow-2xl p-6 text-slate-100 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-400/20 text-amber-300 flex items-center justify-center">
              <CloudDownload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-amber-50">New Update Available</h2>
              <p className="text-xs text-amber-200/80 tabular-nums">
                v{updateState.currentVersion} → v{updateState.latest.version} ({formatBytes(updateState.latest.fileSizeBytes)})
              </p>
            </div>
          </div>
          {!updateState.latest.mandatory && (
            <button
              type="button"
              aria-label="Dismiss Update Popup"
              onClick={onDismiss}
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">
          {updateState.latest.releaseNotes}
        </p>

        {(updateState.status === 'downloading' || updateState.status === 'ready') && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold tabular-nums">
              <span>
                {updateState.status === 'ready'
                  ? 'Package downloaded!'
                  : `Downloading… ${formatBytes(updateState.downloadedBytes)} / ${formatBytes(updateState.totalBytes)}`}
              </span>
              <span className="text-amber-300">{updateState.progress}%</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-150"
                style={{ width: `${updateState.progress}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex gap-2 pt-1">
          {updateState.status === 'available' && (
            <button
              type="button"
              onClick={onDownload}
              className="flex-1 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-sm hover:bg-amber-300 cursor-pointer"
            >
              Download in Background
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className={`${updateState.status === 'available' ? 'px-4' : 'flex-1'} py-2.5 rounded-xl bg-slate-800 text-slate-200 font-semibold text-sm hover:bg-slate-700 cursor-pointer`}
          >
            {updateState.status === 'ready' ? 'Done' : 'Later'}
          </button>
        </div>
      </div>
    </div>
  );
};
