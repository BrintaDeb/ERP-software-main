import { useState } from 'react';
import { CheckCircle2, Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
  appName?: string;
  onOpenApkCenter?: () => void;
}

export function PWAInstallButton({
  variant = 'compact',
  appName = 'HotelOS ERP',
  onOpenApkCenter,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);

  // Per PWA standard: hide install trigger when already running in standalone installed mode
  if (isInstalled && !justInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        setJustInstalled(true);
      }
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          data-testid="pwa-install-btn"
          onClick={() => void handleInstallClick()}
          title={`Install ${appName} for offline mobile & desktop access`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#D4D4D8] bg-white text-[#09090B] hover:border-[#09090B] hover:bg-[#FAFAFA] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
        >
          {justInstalled ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
          ) : (
            <Smartphone className="w-3.5 h-3.5 text-[#09090B]" />
          )}
          <span className="hidden sm:inline">
            {justInstalled ? 'App Installed' : 'Install App'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          data-testid="pwa-install-btn-full"
          onClick={() => void handleInstallClick()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold transition-colors"
        >
          <Download className="w-4 h-4" />
          {justInstalled
            ? `${appName} Installed`
            : isInstallable
              ? `Install ${appName} App Now`
              : `Install ${appName} (Android / iOS / PC)`}
        </button>
      )}

      {guideOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install Offline App Guide"
          data-testid="pwa-install-guide-modal"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-lg bg-white border border-[#D4D4D8] shadow-2xl text-xs">
            <div className="px-4 py-3 bg-[#09090B] text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold">Install {appName} (Online &amp; Offline)</h3>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 text-[#27272A]">
              <p className="text-xs text-[#52525B] leading-relaxed">
                Installing saves the full app shell and IndexedDB database on the device so reception,
                POS, housekeeping, and banquet staff work smoothly even without internet, and changes
                auto-sync when connectivity returns.
              </p>

              {isIOS ? (
                <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <p className="font-semibold text-[#09090B] flex items-center gap-1.5">
                    <Share className="w-3.5 h-3.5" />
                    iPhone / iPad (Safari)
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-[#52525B]">
                    <li>Open this URL in Safari on the client device.</li>
                    <li>Tap the <strong>Share</strong> icon in Safari&apos;s bottom bar.</li>
                    <li>Select <strong>Add to Home Screen</strong> and tap <strong>Add</strong>.</li>
                  </ol>
                </div>
              ) : (
                <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <p className="font-semibold text-[#09090B]">
                    {isAndroid ? 'Android Phone / Tablet (Chrome)' : 'Android, Windows & Mac (Chrome / Edge)'}
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-[#52525B]">
                    <li>Open the live app link in Chrome or Edge.</li>
                    <li>Tap the <strong>Install App</strong> icon in the address bar (or menu <strong>⋮ → Install app</strong>).</li>
                    <li>Launch directly from the home screen or desktop — works 100% offline.</li>
                  </ol>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E4E4E7]">
                {onOpenApkCenter ? (
                  <button
                    type="button"
                    onClick={() => {
                      setGuideOpen(false);
                      onOpenApkCenter();
                    }}
                    className="px-3 py-1.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] font-medium"
                  >
                    Open Android APK &amp; QR Kit
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="px-3 py-1.5 rounded-md border border-[#D4D4D8] text-[#27272A] hover:border-[#09090B] font-medium"
                >
                  Got it
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
