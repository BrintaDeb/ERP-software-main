import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';

/**
 * Unobtrusive global Offline & Auto-Sync Recovery Toast/Pill.
 * Visible only while offline OR during the brief auto-sync transition right after
 * internet connectivity returns, so the main workspace stays clean while online.
 */
export function OfflineIndicator() {
  const {
    isOnline,
    offlineOutbox,
    pendingCloudModules,
    cloudSyncState,
    autoSyncMessage,
    flushOfflineOutbox,
  } = useAurestaStore();

  const wasOfflineRef = useRef(!isOnline);
  const [recoveryState, setRecoveryState] = useState<'idle' | 'syncing' | 'synced'>('idle');
  const [syncedCountNotice, setSyncedCountNotice] = useState(0);

  const queuedCount = Math.max(offlineOutbox.length, pendingCloudModules);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      setRecoveryState('idle');
      return;
    }

    // Connectivity just recovered from offline -> online
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      const countAtRecovery = queuedCount;
      setSyncedCountNotice(countAtRecovery);
      setRecoveryState('syncing');

      const doneTimer = window.setTimeout(() => {
        setRecoveryState('synced');
      }, 900);

      const hideTimer = window.setTimeout(() => {
        setRecoveryState('idle');
      }, 5200);

      return () => {
        window.clearTimeout(doneTimer);
        window.clearTimeout(hideTimer);
      };
    }
  }, [isOnline]);

  if (isOnline && recoveryState === 'idle' && !autoSyncMessage) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="global-offline-sync-indicator"
      className="fixed bottom-24 lg:bottom-4 left-3 right-3 sm:left-auto sm:right-4 sm:w-full z-50 max-w-sm shadow-lg rounded-lg text-xs transition-all"
    >
      {!isOnline ? (
        <div className="bg-amber-50 border-amber-300 text-amber-950 rounded-lg px-3.5 py-2.5 flex items-start gap-2.5 border">
          <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold text-amber-950">Offline Mode Active</p>
            <p className="text-[11px] text-amber-900 mt-0.5 leading-snug">
              All operations save locally on device.{' '}
              {queuedCount > 0 ? (
                <strong className="font-mono">{queuedCount} queued update(s)</strong>
              ) : (
                'Changes'
              )}{' '}
              will auto-sync when internet returns.
            </p>
          </div>
        </div>
      ) : recoveryState === 'syncing' || cloudSyncState === 'connecting' ? (
        <div className="bg-zinc-950 border-zinc-800 text-white rounded-lg px-3.5 py-2.5 flex items-center gap-2.5 border">
          <RefreshCw className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
          <div className="min-w-0">
            <p className="font-semibold">Back Online — Auto-Syncing…</p>
            <p className="text-[11px] text-zinc-300 mt-0.5">
              {syncedCountNotice > 0
                ? `Uploading ${syncedCountNotice} offline change(s) to cloud.`
                : 'Reconnecting local IndexedDB state with cloud.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="bg-emerald-50 border-emerald-300 text-emerald-950 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3 border">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold">Online &amp; Auto-Synced</p>
              <p className="text-[11px] text-emerald-900 truncate">
                {autoSyncMessage ||
                  (syncedCountNotice > 0
                    ? `${syncedCountNotice} offline update(s) synced.`
                    : 'Device database synchronized.')}
              </p>
            </div>
          </div>
          {queuedCount > 0 && (
            <button
              type="button"
              onClick={() => void flushOfflineOutbox()}
              className="px-2 py-1 rounded bg-emerald-700 text-white text-[10px] font-medium shrink-0 hover:bg-emerald-800"
            >
              Sync Now
            </button>
          )}
        </div>
      )}
    </div>
  );
}
