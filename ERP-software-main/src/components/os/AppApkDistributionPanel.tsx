import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  HardDrive,
  Lock,
  Monitor,
  Package,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Terminal,
  Unlock,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { formatBytesCompact } from '../../lib/localDb';
import { useAurestaStore } from '../../store/useAurestaStore';
import { useSecurityStore } from '../../store/useSecurityStore';
import {
  buildAndroidTwaManifest,
  buildCapacitorAndroidConfig,
  buildClientApkShellScript,
  sanitizeAndroidPackageId,
  summarizeOfflineOutbox,
} from '../../utils/offlineAppEngine';
import {
  buildLowEndPcLaunchUrl,
  LOW_RAM_PROFILE_SPECS,
  PcAppArtifactKind,
} from '../../utils/lowEndPcAppEngine';
import { downloadGatedPcArtifact } from '../../lib/pcAppClient';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { QrCodeSvg } from '../ui/QrCodeSvg';

interface AppApkDistributionPanelProps {
  onNotify?: (msg: string) => void;
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function AppApkDistributionPanel({ onNotify }: AppApkDistributionPanelProps) {
  const {
    state,
    isOnline,
    cloudUser,
    cloudSyncState,
    localDbStats,
    offlineOutbox,
    lastAutoSyncAt,
    flushOfflineOutbox,
    recordOfflineTestMutation,
  } = useAurestaStore();

  const {
    session,
    activeHotel,
    hotelEntitlements,
    refreshEntitlements,
  } = useSecurityStore();

  const { isInstalled, swReady } = usePWAInstall();
  const [pcDownloading, setPcDownloading] = useState<PcAppArtifactKind | null>(null);
  const [pcAccessChecking, setPcAccessChecking] = useState(false);

  const pcDeployment = hotelEntitlements?.pcDeployment;
  const effectiveHotelId = activeHotel?.id || session?.hotelId || 'saas-t-101';
  const effectiveLicenseKey =
    activeHotel?.licenseKey || session?.hotelLicenseKey || hotelEntitlements?.licenseKey || 'ERP-LIC';

  const defaultOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://erp.yourhotel.com';

  const softwareName = state.propertyConfig.softwareName?.trim() || 'HotelOS Enterprise';
  const hotelName = state.propertyConfig.hotelName?.trim() || 'Grand Heritage Hotel';

  const [appOrigin, setAppOrigin] = useState(defaultOrigin);
  const [packageId, setPackageId] = useState(() =>
    sanitizeAndroidPackageId(hotelName, state.propertyConfig.propertyId || 'hotelos')
  );
  const [versionName, setVersionName] = useState('1.0.0');
  const [copiedLink, setCopiedLink] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);

  const normalizedPackageId = useMemo(
    () => sanitizeAndroidPackageId(packageId || hotelName, state.propertyConfig.propertyId),
    [packageId, hotelName, state.propertyConfig.propertyId]
  );

  const outboxSummary = useMemo(() => summarizeOfflineOutbox(offlineOutbox), [offlineOutbox]);

  const apkInput = useMemo(
    () => ({
      softwareName,
      hotelName,
      propertyId: state.propertyConfig.propertyId,
      appOrigin,
      packageId: normalizedPackageId,
      themeColor: state.propertyConfig.brandAccentColor || '#09090B',
      backgroundColor: '#F4F4F5',
      versionName,
      versionCode: 1,
    }),
    [softwareName, hotelName, state.propertyConfig, appOrigin, normalizedPackageId, versionName]
  );

  const handleCopyInstallUrl = async () => {
    try {
      await navigator.clipboard.writeText(appOrigin);
      setCopiedLink(true);
      onNotify?.('Copied client app install link.');
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      onNotify?.('Copy failed — copy the URL directly from the input field.');
    }
  };

  const handleManualSync = async () => {
    setSyncingNow(true);
    try {
      const res = await flushOfflineOutbox();
      onNotify?.(res.message);
    } finally {
      setSyncingNow(false);
    }
  };

  const handleDownloadTwa = () => {
    const manifest = buildAndroidTwaManifest(apkInput);
    downloadTextFile(
      'twa-manifest.json',
      JSON.stringify(manifest, null, 2),
      'application/json;charset=utf-8'
    );
    onNotify?.(`Downloaded twa-manifest.json for ${normalizedPackageId}.`);
  };

  const handleDownloadCapacitor = () => {
    const config = buildCapacitorAndroidConfig(apkInput);
    downloadTextFile(
      'capacitor.config.json',
      JSON.stringify(config, null, 2),
      'application/json;charset=utf-8'
    );
    onNotify?.(`Downloaded capacitor.config.json for offline bundled Android APK.`);
  };

  const handleDownloadBuildScript = () => {
    const script = buildClientApkShellScript(apkInput);
    downloadTextFile('build-client-apk.sh', script, 'text/x-shellscript;charset=utf-8');
    onNotify?.('Downloaded build-client-apk.sh script.');
  };

  const handleCheckPcAccess = async () => {
    setPcAccessChecking(true);
    try {
      const updated = await refreshEntitlements(effectiveHotelId);
      if (updated?.pcDeployment?.granted) {
        onNotify?.('Developer approval confirmed — Low-End PC App downloads unlocked.');
      } else {
        onNotify?.('Pending Developer approval — Low-End PC App remains locked for this hotel.');
      }
    } finally {
      setPcAccessChecking(false);
    }
  };

  const handleDownloadHotelPcApp = async (artifact: PcAppArtifactKind) => {
    const token = session?.hotelToken;
    if (!token) {
      onNotify?.('Active authenticated hotel session is required to download PC deployment builds.');
      return;
    }
    setPcDownloading(artifact);
    try {
      const res = await downloadGatedPcArtifact({
        artifact,
        hotelId: effectiveHotelId,
        token,
        origin: appOrigin,
        softwareName,
      });
      if (!res.ok) {
        onNotify?.(res.error);
        await refreshEntitlements(effectiveHotelId);
        return;
      }
      onNotify?.(`Downloaded Low-End PC deployment file: ${res.filename}`);
      await refreshEntitlements(effectiveHotelId);
    } finally {
      setPcDownloading(null);
    }
  };

  const handleLaunchPcLiteHere = () => {
    if (!pcDeployment?.granted || !pcDeployment.deliveryCode) {
      onNotify?.('Developer must grant Low-End PC deployment access before launching PC-Lite mode.');
      return;
    }
    const targetUrl = buildLowEndPcLaunchUrl(appOrigin, effectiveHotelId, pcDeployment.deliveryCode);
    window.location.assign(targetUrl);
  };

  return (
    <div data-testid="app-apk-distribution-panel" className="space-y-5 text-xs">
      {/* 0. Low-End PC Hotel Deployment Application (Strictly Developer-Gated) */}
      <div
        data-testid="low-end-pc-distribution-card"
        className="erp-panel p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Monitor className="w-4 h-4 text-[#09090B]" />
              <h3 className="text-sm font-semibold text-[#09090B]">
                Low-End PC Reception Application (2 GB / 4 GB RAM Edition)
              </h3>
              {pcDeployment?.granted ? (
                <span
                  data-testid="pc-app-delivery-unlocked"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-mono font-semibold"
                >
                  <Unlock className="w-3 h-3" />
                  Developer Access Granted
                </span>
              ) : (
                <span
                  data-testid="pc-app-delivery-locked"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-900 text-[10px] font-mono font-semibold"
                >
                  <Lock className="w-3 h-3" />
                  Locked Until Developer Approval
                </span>
              )}
            </div>
            <p className="text-xs text-[#52525B] mt-0.5">
              Zero-blur, RAM-capped Windows &amp; Linux desktop client designed for 2 GB RAM hotel reception PCs. Delivered strictly after Developer authorization.
            </p>
          </div>

          <button
            type="button"
            data-testid="hotel-check-pc-access-btn"
            disabled={pcAccessChecking}
            onClick={() => void handleCheckPcAccess()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#D4D4D8] bg-white hover:border-[#09090B] text-xs font-medium whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${pcAccessChecking ? 'animate-spin' : ''}`} />
            {pcAccessChecking ? 'Checking…' : 'Refresh Access'}
          </button>
        </div>

        {pcDeployment?.granted ? (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-md bg-emerald-50/70 border border-emerald-200">
                <p className="text-[10px] font-mono uppercase text-emerald-800 flex items-center gap-1">
                  <Cpu className="w-3 h-3" /> Hardware Profile
                </p>
                <p className="font-semibold text-[#09090B] mt-0.5">
                  {LOW_RAM_PROFILE_SPECS[pcDeployment.lowRamProfile].shortBadge}
                </p>
                <p className="text-[10px] text-[#52525B] mt-0.5">
                  {LOW_RAM_PROFILE_SPECS[pcDeployment.lowRamProfile].jsHeapMb} MB V8 Heap Cap · Zero-Blur
                </p>
              </div>
              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[10px] font-mono uppercase text-[#71717A]">Authorized PCs</p>
                <p className="font-mono font-semibold text-[#09090B] mt-0.5 tabular-nums">
                  Up to {pcDeployment.maxPcTerminals} Reception PCs
                </p>
                <p className="text-[10px] text-[#71717A] mt-0.5">License: {effectiveLicenseKey}</p>
              </div>
              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[10px] font-mono uppercase text-[#71717A]">Developer PC Key</p>
                <p className="font-mono font-semibold text-[#09090B] mt-0.5 tabular-nums">
                  {pcDeployment.deliveryCode}
                </p>
                <p className="text-[10px] text-[#71717A] mt-0.5">
                  Delivered {pcDeployment.downloadCount}x
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <button
                type="button"
                data-testid="hotel-download-pc-bat-btn"
                disabled={pcDownloading !== null}
                onClick={() => void handleDownloadHotelPcApp('windows-bat')}
                className="p-3 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-left space-y-1 transition-colors disabled:opacity-50"
              >
                <span className="font-semibold inline-flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  {pcDownloading === 'windows-bat' ? 'Preparing…' : 'Windows PC App (.bat)'}
                </span>
                <p className="text-[10px] text-zinc-300">
                  Auto Desktop icon + 2 GB RAM kiosk launcher for Windows 7–11.
                </p>
              </button>

              <button
                type="button"
                data-testid="hotel-download-pc-sh-btn"
                disabled={pcDownloading !== null}
                onClick={() => void handleDownloadHotelPcApp('linux-sh')}
                className="p-3 rounded-md border border-[#D4D4D8] bg-white hover:border-[#09090B] text-left space-y-1 transition-colors disabled:opacity-50"
              >
                <span className="font-semibold text-[#09090B] inline-flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5" />
                  {pcDownloading === 'linux-sh' ? 'Preparing…' : 'Linux PC App (.sh)'}
                </span>
                <p className="text-[10px] text-[#52525B]">
                  Lightweight Ubuntu / Linux Mint reception launcher.
                </p>
              </button>

              <button
                type="button"
                data-testid="hotel-download-pc-packager-btn"
                disabled={pcDownloading !== null}
                onClick={() => void handleDownloadHotelPcApp('portable-packager')}
                className="p-3 rounded-md border border-[#D4D4D8] bg-white hover:border-[#09090B] text-left space-y-1 transition-colors disabled:opacity-50"
              >
                <span className="font-semibold text-[#09090B] inline-flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5" />
                  {pcDownloading === 'portable-packager' ? 'Preparing…' : 'Portable Builder (.ps1)'}
                </span>
                <p className="text-[10px] text-[#52525B]">
                  1-click Windows PowerShell script creating Desktop shortcut &amp; portable folder.
                </p>
              </button>

              <button
                type="button"
                data-testid="hotel-download-pc-kit-btn"
                disabled={pcDownloading !== null}
                onClick={() => void handleDownloadHotelPcApp('portable-kit')}
                className="p-3 rounded-md border border-[#D4D4D8] bg-white hover:border-[#09090B] text-left space-y-1 transition-colors disabled:opacity-50"
              >
                <span className="font-semibold text-[#09090B] inline-flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5" />
                  {pcDownloading === 'portable-kit' ? 'Preparing…' : 'Electron-Lite Kit (.json)'}
                </span>
                <p className="text-[10px] text-[#52525B]">
                  Bundled main.js, package.json &amp; all scripts for offline PC packaging.
                </p>
              </button>

              <button
                type="button"
                data-testid="hotel-launch-pc-mode-btn"
                onClick={handleLaunchPcLiteHere}
                className="p-3 rounded-md border border-emerald-400 bg-emerald-50 hover:bg-emerald-100 text-left space-y-1 transition-colors"
              >
                <span className="font-semibold text-emerald-950 inline-flex items-center gap-1.5">
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-700" />
                  Launch PC-Lite Mode
                </span>
                <p className="text-[10px] text-emerald-900">
                  Switch this browser window into zero-blur 2 GB RAM UI now.
                </p>
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-[#09090B]">
                  Low-End PC Application Delivery is Locked for {hotelName}
                </p>
                <p className="text-[11px] text-[#52525B] leading-relaxed">
                  For licensing and hardware safety, the Windows / Linux Low-End PC desktop package is hidden until the Developer grants delivery access to License{' '}
                  <span className="font-mono font-semibold text-[#09090B]">{effectiveLicenseKey}</span>.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 1. Direct Client App Delivery (1-Tap Installable Offline App + QR Code) */}
      <div className="erp-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3.5">
          <div>
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#09090B]" />
              <h3 className="text-sm font-semibold text-[#09090B]">
                Client Mobile &amp; Desktop App (Online + Offline Auto-Sync)
              </h3>
            </div>
            <p className="text-xs text-[#52525B] mt-0.5">
              Clients scan the QR or tap Install to run <strong>{softwareName}</strong> as a
              standalone home-screen app on Android, iPhone, Windows, and Mac with full offline mode.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isInstalled ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Running as Installed App
              </span>
            ) : (
              <PWAInstallButton variant="full" appName={softwareName} />
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* QR Code for Staff / Client Phone Installation */}
          <div className="lg:col-span-4 p-4 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] flex flex-col items-center text-center gap-2.5">
            <div
              data-testid="client-app-install-qr"
              className="p-2.5 bg-white border border-[#E4E4E7] rounded-md"
            >
              <QrCodeSvg value={appOrigin} size={136} label={`Install ${softwareName} QR`} />
            </div>
            <div>
              <p className="font-semibold text-[#09090B]">Scan to Install on Phone / Tablet</p>
              <p className="text-[11px] text-[#71717A] mt-0.5">
                Android Chrome &amp; iOS Safari · Works offline once opened
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyInstallUrl()}
              className="w-full py-1.5 px-3 rounded-md border border-[#D4D4D8] bg-white text-[#09090B] hover:border-[#09090B] font-medium inline-flex items-center justify-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiedLink ? 'Link Copied' : 'Copy Client App Link'}
            </button>
          </div>

          {/* Live Offline Readiness & Auto-Sync Engine Status */}
          <div className="lg:col-span-8 space-y-3.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                  {isOnline ? (
                    <Wifi className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <WifiOff className="w-3.5 h-3.5 text-amber-700" />
                  )}
                  Network
                </p>
                <p
                  data-testid="apk-panel-network-status"
                  className={`font-semibold mt-1 ${
                    isOnline ? 'text-emerald-800' : 'text-amber-800'
                  }`}
                >
                  {isOnline ? 'Online' : 'Offline Mode'}
                </p>
                <p className="text-[10px] text-[#71717A] mt-0.5">
                  {isOnline ? 'Auto-sync active' : 'Saving to device'}
                </p>
              </div>

              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-[#09090B]" />
                  Offline Shell
                </p>
                <p className="font-semibold text-[#09090B] mt-1">
                  {swReady ? 'Cached Ready' : 'Initializing'}
                </p>
                <p className="text-[10px] text-[#71717A] mt-0.5">Service Worker PWA</p>
              </div>

              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-[#09090B]" />
                  Local Vault
                </p>
                <p className="font-mono font-semibold text-[#09090B] mt-1 tabular-nums">
                  {localDbStats.totalRecords} recs
                </p>
                <p className="font-mono text-[10px] text-[#71717A] mt-0.5 tabular-nums">
                  {formatBytesCompact(localDbStats.estimatedUsageBytes)}
                </p>
              </div>

              <div className="p-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-[#09090B]" />
                  Sync Queue
                </p>
                <p
                  data-testid="apk-panel-queue-count"
                  className="font-mono font-semibold text-[#09090B] mt-1 tabular-nums"
                >
                  {outboxSummary.pendingItems} pending
                </p>
                <p className="text-[10px] text-[#71717A] mt-0.5 truncate">
                  {lastAutoSyncAt ? `Last: ${lastAutoSyncAt}` : cloudSyncState}
                </p>
              </div>
            </div>

            {/* Offline Outbox Queue & Live Sync Controls */}
            <div className="p-3.5 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#09090B]">
                    Offline Operations Outbox &amp; Auto-Sync Queue
                  </p>
                  <p className="text-[11px] text-[#52525B]">
                    Check-ins, POS KOTs, housekeeping updates, and folios created offline queue here
                    and push automatically the instant internet returns.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="simulate-offline-queue-btn"
                    onClick={() => {
                      recordOfflineTestMutation();
                      onNotify?.(
                        isOnline
                          ? 'Queued test change (toggle offline or click Sync Now to flush).'
                          : 'Saved offline test operation to device outbox — will auto-sync when online.'
                      );
                    }}
                    className="px-2.5 py-1.5 rounded-md border border-[#D4D4D8] bg-white text-[#09090B] hover:border-[#09090B] font-medium"
                  >
                    Queue Test Sync Entry
                  </button>
                  <button
                    type="button"
                    data-testid="flush-offline-outbox-btn"
                    disabled={!isOnline || syncingNow}
                    onClick={() => void handleManualSync()}
                    className="px-3 py-1.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] disabled:opacity-45 font-medium inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
                    {syncingNow ? 'Syncing…' : 'Sync Queue Now'}
                  </button>
                </div>
              </div>

              {offlineOutbox.length === 0 ? (
                <div
                  data-testid="offline-outbox-empty"
                  className="p-2.5 rounded bg-white border border-[#E4E4E7] text-[#52525B] flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                    All device records are up to date with{' '}
                    {cloudUser ? 'Firebase Firestore Cloud' : 'Local IndexedDB Vault'}.
                  </span>
                  <span className="font-mono text-[10px] text-[#71717A] tabular-nums">
                    0 pending
                  </span>
                </div>
              ) : (
                <div data-testid="offline-outbox-list" className="space-y-1.5 max-h-40 overflow-y-auto">
                  {offlineOutbox.map((item) => (
                    <div
                      key={item.id}
                      className="p-2 rounded bg-white border border-amber-200 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[#09090B] truncate">{item.moduleLabel}</p>
                        <p className="text-[11px] text-[#52525B] truncate">{item.summary}</p>
                      </div>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 shrink-0 tabular-nums">
                        {item.mutationCount}x queued
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2. White-Label Android APK Packaging Kit (Per Buyer Hotel) */}
      <div className="erp-panel p-5 space-y-4">
        <div className="border-b border-[#E4E4E7] pb-3">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[#09090B]" />
            <h3 className="text-sm font-semibold text-[#09090B]">
              White-Label Android APK Packaging Kit
            </h3>
          </div>
          <p className="text-xs text-[#52525B] mt-0.5">
            Generate a client-branded Android <code>.apk</code> / Play Store <code>.aab</code> for{' '}
            <strong>{hotelName}</strong> using Google Bubblewrap (TWA) or Capacitor offline bundle.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label htmlFor="apk-package-id" className="block font-medium text-[#3F3F46] mb-1">
              Android Package ID
            </label>
            <input
              id="apk-package-id"
              data-testid="apk-package-id-input"
              type="text"
              value={packageId}
              onChange={(e) => setPackageId(e.target.value)}
              placeholder="com.grandheritage.erp"
              className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono text-xs"
            />
            <p className="text-[10px] text-[#71717A] mt-1 font-mono">
              Normalized: {normalizedPackageId}
            </p>
          </div>

          <div>
            <label htmlFor="apk-origin-url" className="block font-medium text-[#3F3F46] mb-1">
              Live Deployed Server URL
            </label>
            <input
              id="apk-origin-url"
              type="url"
              value={appOrigin}
              onChange={(e) => setAppOrigin(e.target.value)}
              placeholder="https://erp.yourhotel.com"
              className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono text-xs"
            />
            <p className="text-[10px] text-[#71717A] mt-1">
              Must be HTTPS so Android TWA &amp; Service Worker verify cleanly.
            </p>
          </div>

          <div>
            <label htmlFor="apk-version" className="block font-medium text-[#3F3F46] mb-1">
              Release Version
            </label>
            <input
              id="apk-version"
              type="text"
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              placeholder="1.0.0"
              className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] font-mono text-xs"
            />
            <p className="text-[10px] text-[#71717A] mt-1">
              Launcher label: <strong>{softwareName.slice(0, 12)}</strong>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <button
            type="button"
            data-testid="download-twa-manifest-btn"
            onClick={handleDownloadTwa}
            className="p-3.5 rounded-md border border-[#D4D4D8] bg-white hover:border-[#09090B] text-left space-y-1.5 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#09090B] inline-flex items-center gap-1.5">
                <FileCode2 className="w-4 h-4" />
                twa-manifest.json
              </span>
              <Download className="w-3.5 h-3.5 text-[#52525B]" />
            </div>
            <p className="text-[11px] text-[#52525B]">
              Google Bubblewrap TWA config for instant Play Store &amp; sideloadable Android APK.
            </p>
          </button>

          <button
            type="button"
            data-testid="download-capacitor-config-btn"
            onClick={handleDownloadCapacitor}
            className="p-3.5 rounded-md border border-[#D4D4D8] bg-white hover:border-[#09090B] text-left space-y-1.5 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#09090B] inline-flex items-center gap-1.5">
                <Package className="w-4 h-4" />
                capacitor.config.json
              </span>
              <Download className="w-3.5 h-3.5 text-[#52525B]" />
            </div>
            <p className="text-[11px] text-[#52525B]">
              Capacitor Android wrapper to bundle <code>dist/</code> inside a standalone offline APK.
            </p>
          </button>

          <button
            type="button"
            data-testid="download-apk-script-btn"
            onClick={handleDownloadBuildScript}
            className="p-3.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-left space-y-1.5 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold inline-flex items-center gap-1.5">
                <Terminal className="w-4 h-4 text-emerald-400" />
                build-client-apk.sh
              </span>
              <Download className="w-3.5 h-3.5 text-zinc-300" />
            </div>
            <p className="text-[11px] text-zinc-300">
              1-command script to compile &amp; sign <code>app-release-signed.apk</code> locally.
            </p>
          </button>
        </div>

        <div className="p-3.5 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
          <p className="font-semibold text-[#09090B]">How to deliver the Android APK to your client</p>
          <ol className="list-decimal list-inside space-y-1 text-[#52525B] leading-relaxed">
            <li>
              <strong>Instant Zero-APK Delivery (Recommended):</strong> Share the QR code or live
              link above — client staff tap <strong>Install App</strong> in Android Chrome to get a
              fullscreen app icon with offline storage &amp; auto-sync immediately.
            </li>
            <li>
              <strong>Signed .APK File Delivery:</strong> Download <code>twa-manifest.json</code>{' '}
              and <code>build-client-apk.sh</code> into an empty folder on your computer and run{' '}
              <code className="px-1.5 py-0.5 rounded bg-white border border-[#E4E4E7] text-[#09090B]">
                bash build-client-apk.sh
              </code>{' '}
              to output a signed <code>.apk</code> you can send on WhatsApp or upload to Google Play.
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
