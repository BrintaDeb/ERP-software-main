/**
 * Pure Offline Auto-Sync Outbox & White-Label Android APK / PWA Packaging Engine.
 * Zero DOM dependencies in core logic so every operation is deterministically unit-tested.
 */

export interface OfflineSyncQueueItem {
  id: string;
  moduleKey: string;
  moduleLabel: string;
  summary: string;
  queuedAtIso: string;
  mutationCount: number;
  status: 'pending' | 'syncing' | 'synced';
}

export interface OfflineOutboxSummary {
  pendingItems: number;
  totalMutations: number;
  modulesAffected: string[];
  oldestQueuedAtIso: string | null;
}

export interface ClientApkBuildInput {
  softwareName: string;
  hotelName: string;
  propertyId: string;
  appOrigin: string;
  packageId?: string;
  themeColor?: string;
  backgroundColor?: string;
  versionName?: string;
  versionCode?: number;
}

export const OFFLINE_OUTBOX_STORAGE_KEY = 'hotel_erp_offline_outbox_v1';

const MODULE_LABELS: Record<string, string> = {
  propertyConfig: 'Brand & Property Config',
  rooms: 'Front Office & Rooms',
  guests: 'Guest Directory & CRM',
  reservations: 'Reservations & Tape Chart',
  housekeepingTasks: 'Housekeeping Board',
  kotOrders: 'Restaurant POS & KDS',
  diningTables: 'Dining Tables',
  banquetEvents: 'Banquet & BEO Events',
  folios: 'Guest Folios & Billing',
  invoices: 'Tax Invoices & GST',
  inventoryItems: 'Stores & Inventory',
  purchaseOrders: 'Purchase Orders & GRN',
  conciergeRequests: 'QR Room Concierge',
  channelRates: 'Channel Manager & Rates',
  nightAudits: 'Night Audit Ledger',
  staffMembers: 'Staff Accounts & RBAC',
  menuItems: 'Menu & Recipe BOM',
  enterprise: 'Enterprise Upgrades',
};

export function getModuleDisplayLabel(moduleKey: string): string {
  return MODULE_LABELS[moduleKey] || moduleKey.replace(/([A-Z])/g, ' $1').trim() || 'Operations';
}

/**
 * Adds or coalesces offline mutations for one or more changed ERP modules.
 * Coalescing by moduleKey keeps the outbox compact even across hundreds of offline edits.
 */
export function enqueueOfflineOperations(
  existingQueue: OfflineSyncQueueItem[],
  changedModuleKeys: string[],
  summaryOverride?: string,
  nowIso: string = new Date().toISOString()
): OfflineSyncQueueItem[] {
  const uniqueKeys = Array.from(new Set(changedModuleKeys.filter(Boolean)));
  if (uniqueKeys.length === 0) return existingQueue;

  const next = existingQueue.map((item) => ({ ...item }));

  for (const moduleKey of uniqueKeys) {
    const idx = next.findIndex((item) => item.moduleKey === moduleKey && item.status !== 'synced');
    const label = getModuleDisplayLabel(moduleKey);
    if (idx >= 0) {
      const current = next[idx];
      next[idx] = {
        ...current,
        mutationCount: current.mutationCount + 1,
        queuedAtIso: nowIso,
        summary: summaryOverride || `${label} updated (${current.mutationCount + 1} changes queued)`,
        status: 'pending',
      };
    } else {
      next.unshift({
        id: `oq-${moduleKey}-${nowIso}`,
        moduleKey,
        moduleLabel: label,
        summary: summaryOverride || `${label} saved locally offline`,
        queuedAtIso: nowIso,
        mutationCount: 1,
        status: 'pending',
      });
    }
  }

  return next.slice(0, 40);
}

/**
 * Removes synced modules from the outbox (or clears all when syncedModuleKeys is omitted).
 */
export function drainSyncedOperations(
  existingQueue: OfflineSyncQueueItem[],
  syncedModuleKeys?: string[]
): OfflineSyncQueueItem[] {
  if (!syncedModuleKeys) return [];
  const syncedSet = new Set(syncedModuleKeys);
  return existingQueue.filter((item) => !syncedSet.has(item.moduleKey));
}

export function summarizeOfflineOutbox(queue: OfflineSyncQueueItem[]): OfflineOutboxSummary {
  const pending = queue.filter((item) => item.status !== 'synced');
  if (pending.length === 0) {
    return {
      pendingItems: 0,
      totalMutations: 0,
      modulesAffected: [],
      oldestQueuedAtIso: null,
    };
  }

  const totalMutations = pending.reduce((sum, item) => sum + Math.max(1, item.mutationCount), 0);
  const oldest = pending.reduce(
    (min, item) => (item.queuedAtIso < min ? item.queuedAtIso : min),
    pending[0].queuedAtIso
  );

  return {
    pendingItems: pending.length,
    totalMutations,
    modulesAffected: pending.map((item) => item.moduleLabel),
    oldestQueuedAtIso: oldest,
  };
}

export function readOfflineOutboxFromStorage(): OfflineSyncQueueItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeOfflineOutboxToStorage(queue: OfflineSyncQueueItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // ignore storage quota error
  }
}

/**
 * Produces a valid reverse-domain Android applicationId / packageId (e.g. "com.grandheritage.erp").
 * Android segments must start with a letter and contain only [a-z0-9_].
 */
export function sanitizeAndroidPackageId(rawNameOrId: string, fallbackSlug = 'hotelos'): string {
  const trimmed = rawNameOrId.trim().toLowerCase();

  // If user already supplied a dot-separated reverse-domain package ID, sanitize each segment
  if (trimmed.includes('.')) {
    const segments = trimmed
      .split('.')
      .map((seg) => seg.replace(/[^a-z0-9_]/g, ''))
      .map((seg) => (/^[0-9]/.test(seg) ? `app${seg}` : seg))
      .filter((seg) => seg.length > 0);
    if (segments.length >= 2) {
      return segments.slice(0, 4).join('.');
    }
  }

  const cleanSlug = trimmed.replace(/[^a-z0-9]/g, '') || fallbackSlug;
  const safeSegment = /^[0-9]/.test(cleanSlug) ? `h${cleanSlug}` : cleanSlug;
  return `com.${safeSegment.slice(0, 24)}.erp`;
}

export function normalizeAppOrigin(rawOrigin: string): { host: string; origin: string } {
  const cleaned = rawOrigin.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(cleaned.startsWith('http') ? cleaned : `https://${cleaned}`);
    return {
      host: parsed.host,
      origin: `${parsed.protocol}//${parsed.host}`,
    };
  } catch {
    return {
      host: 'erp.yourhotel.com',
      origin: 'https://erp.yourhotel.com',
    };
  }
}

/**
 * Generates a ready-to-build Google Bubblewrap Trusted Web Activity (TWA) manifest
 * (`twa-manifest.json`) to compile a white-label Android `.apk` / `.aab` for any buyer hotel.
 */
export function buildAndroidTwaManifest(input: ClientApkBuildInput): Record<string, unknown> {
  const { host, origin } = normalizeAppOrigin(input.appOrigin);
  const packageId = sanitizeAndroidPackageId(
    input.packageId || input.hotelName || input.softwareName,
    input.propertyId || 'hotelos'
  );
  const launcherName = (input.softwareName || input.hotelName || 'HotelOS ERP').trim().slice(0, 12);
  const fullName = `${input.hotelName || 'Hotel'} — ${input.softwareName || 'HotelOS ERP'}`.trim();
  const themeColor = input.themeColor || '#09090B';
  const backgroundColor = input.backgroundColor || '#F4F4F5';

  return {
    packageId,
    host,
    name: fullName,
    launcherName,
    display: 'standalone',
    themeColor,
    themeColorDark: '#09090B',
    navigationColor: '#09090B',
    navigationColorDark: '#09090B',
    navigationDividerColor: '#27272A',
    navigationDividerColorDark: '#27272A',
    backgroundColor,
    enableNotifications: true,
    startUrl: '/',
    iconUrl: `${origin}/pwa-512x512.png`,
    maskableIconUrl: `${origin}/pwa-maskable-512x512.png`,
    splashScreenFadeOutDuration: 300,
    signingKey: {
      path: './android-release.keystore',
      alias: 'hotelos-release',
    },
    appVersionName: input.versionName || '1.0.0',
    appVersionCode: input.versionCode || 1,
    shortcuts: [
      {
        name: 'Front Office PMS',
        shortName: 'Front Desk',
        url: `${origin}/?module=rooms`,
        chosenIconUrl: `${origin}/pwa-192x192.png`,
      },
      {
        name: 'POS & KDS',
        shortName: 'POS',
        url: `${origin}/?module=pos`,
        chosenIconUrl: `${origin}/pwa-192x192.png`,
      },
      {
        name: 'Banquet & BEO',
        shortName: 'Banquet',
        url: `${origin}/?module=banquet`,
        chosenIconUrl: `${origin}/pwa-192x192.png`,
      },
    ],
    generatorApp: 'hotelos-apk-packager',
    webManifestUrl: `${origin}/manifest.webmanifest`,
    fallbackType: 'customtabs',
    features: {
      playBilling: { enabled: false },
      locationDelegation: { enabled: false },
    },
    orientation: 'default',
    fingerprints: [],
    additionalTrustedOrigins: [],
    retainedBundles: [],
    appVersion: input.versionName || '1.0.0',
  };
}

/**
 * Generates a Capacitor Android configuration (`capacitor.config.json`) for building
 * a 100% self-contained offline bundled Android APK (no internet required even on first launch).
 */
export function buildCapacitorAndroidConfig(input: ClientApkBuildInput): Record<string, unknown> {
  const { origin } = normalizeAppOrigin(input.appOrigin);
  const appId = sanitizeAndroidPackageId(
    input.packageId || input.hotelName || input.softwareName,
    input.propertyId || 'hotelos'
  );
  const appName = (input.softwareName || input.hotelName || 'HotelOS ERP').trim();

  return {
    appId,
    appName,
    webDir: 'dist',
    bundledWebRuntime: false,
    server: {
      androidScheme: 'https',
      allowNavigation: [origin.replace(/^https?:\/\//, ''), '*.firebaseapp.com', '*.googleapis.com'],
    },
    android: {
      allowMixedContent: false,
      captureInput: true,
      webContentsDebuggingEnabled: false,
    },
    plugins: {
      SplashScreen: {
        launchShowDuration: 1200,
        backgroundColor: input.themeColor || '#09090B',
        showSpinner: false,
      },
    },
  };
}

/**
 * Generates a clean 1-step shell script to compile a signed Android APK using Bubblewrap CLI.
 */
export function buildClientApkShellScript(input: ClientApkBuildInput): string {
  const { origin } = normalizeAppOrigin(input.appOrigin);
  const packageId = sanitizeAndroidPackageId(
    input.packageId || input.hotelName || input.softwareName,
    input.propertyId || 'hotelos'
  );
  const safeFile = packageId.replace(/\./g, '-');

  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    `# White-Label Android APK Builder for ${input.hotelName || 'Client Property'}`,
    `# Package ID: ${packageId}`,
    `# Live Origin: ${origin}`,
    '',
    'echo "1/3 Checking Node.js and Google Bubblewrap CLI..."',
    'if ! command -v npx >/dev/null 2>&1; then',
    '  echo "Error: Node.js (v18+) is required. Install from https://nodejs.org"',
    '  exit 1',
    'fi',
    '',
    'echo "2/3 Initializing / Updating Android project from twa-manifest.json..."',
    'if [ ! -f "./twa-manifest.json" ]; then',
    `  npx --yes @bubblewrap/cli init --manifest="${origin}/manifest.webmanifest"`,
    'else',
    '  npx --yes @bubblewrap/cli update',
    'fi',
    '',
    'echo "3/3 Building signed release Android APK & Play Store AAB..."',
    'npx --yes @bubblewrap/cli build',
    '',
    `echo "Done! Signed APK generated as app-release-signed.apk (rename to ${safeFile}.apk for client delivery)."`,
    '',
  ].join('\n');
}
