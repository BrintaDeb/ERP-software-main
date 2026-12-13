/**
 * Low-End PC Hotel Deployment Engine (Zero DOM dependencies).
 * Builds lightweight Windows (.bat desktop kiosk app), Linux (.sh + .desktop launcher),
 * and Electron-Lite runtime artifacts tuned for 2 GB - 4 GB RAM hotel reception PCs.
 * Every artifact and launch URL embeds a developer-issued delivery access grant.
 */

export type LowRamProfile = 'ultra_light_2gb' | 'standard_4gb';

export type PcAppArtifactKind =
  | 'windows-bat'
  | 'linux-sh'
  | 'electron-main'
  | 'electron-package'
  | 'portable-kit'
  | 'portable-packager';

export interface PcDeploymentGrantSummary {
  hotelId: string;
  granted: boolean;
  grantedAt: string | null;
  revokedAt: string | null;
  grantedBy: string | null;
  deliveryCode: string | null;
  maxPcTerminals: number;
  lowRamProfile: LowRamProfile;
  downloadCount: number;
  lastDeliveredAt: string | null;
  notes: string;
}

export interface LowEndPcBuildInput {
  hotelId: string;
  licenseKey: string;
  hotelName: string;
  softwareName: string;
  appOrigin: string;
  deliveryCode: string;
  lowRamProfile: LowRamProfile;
  maxPcTerminals: number;
}

export interface LowRamProfileSpec {
  id: LowRamProfile;
  label: string;
  shortBadge: string;
  jsHeapMb: number;
  disableGpuCompositing: boolean;
  chromiumFlags: string[];
  recommendedSpecs: string;
}

export const LOW_RAM_PROFILE_SPECS: Record<LowRamProfile, LowRamProfileSpec> = {
  ultra_light_2gb: {
    id: 'ultra_light_2gb',
    label: 'Ultra-Light (2 GB RAM / Celeron / Dual-Core)',
    shortBadge: '2 GB Ultra-Light',
    jsHeapMb: 384,
    disableGpuCompositing: true,
    chromiumFlags: [
      '--process-per-site',
      '--js-flags="--max-old-space-size=384"',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-gpu-vsync',
      '--disable-extensions',
      '--no-first-run',
      '--disable-default-apps',
    ],
    recommendedSpecs: 'Intel Celeron / Atom / Core2Duo · 2 GB RAM · Windows 7/8/10/11 or Linux Mint',
  },
  standard_4gb: {
    id: 'standard_4gb',
    label: 'Balanced Lite (4 GB RAM / Core i3 / Pentium)',
    shortBadge: '4 GB Lite',
    jsHeapMb: 512,
    disableGpuCompositing: false,
    chromiumFlags: [
      '--process-per-site',
      '--js-flags="--max-old-space-size=512"',
      '--disable-background-networking',
      '--disable-extensions',
      '--no-first-run',
      '--disable-default-apps',
    ],
    recommendedSpecs: 'Core i3 / Pentium Gold · 4 GB RAM · Windows 10/11 or Ubuntu/Mint',
  },
};

export function normalizeLowRamProfile(raw: unknown): LowRamProfile {
  return raw === 'standard_4gb' ? 'standard_4gb' : 'ultra_light_2gb';
}

export function sanitizeHotelSlug(name: string, fallback = 'hotelos'): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return clean || fallback;
}

export function normalizePcAppOrigin(rawOrigin: string): string {
  const trimmed = rawOrigin.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `http://${trimmed}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'http://localhost:3000';
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return 'http://localhost:3000';
  }
}

/**
 * Checks whether the hotel is strictly permitted to download or boot the Low-End PC app.
 * Delivery is always denied unless the developer has explicitly granted access.
 */
export function assertPcDeploymentDeliveryAllowed(
  grant: Pick<PcDeploymentGrantSummary, 'granted' | 'revokedAt' | 'deliveryCode'> | null | undefined,
  subscriptionStatus?: string
): { allowed: true } | { allowed: false; reason: string } {
  if (!grant || !grant.granted || !grant.deliveryCode) {
    return {
      allowed: false,
      reason:
        'Low-End PC Application delivery is locked. Only the Developer can grant access to this hotel.',
    };
  }
  if (grant.revokedAt) {
    return {
      allowed: false,
      reason: 'Low-End PC Application access was revoked by the Developer for this hotel.',
    };
  }
  if (subscriptionStatus === 'Suspended') {
    return {
      allowed: false,
      reason: 'Hotel subscription is currently Suspended. Reactivate account to deliver PC builds.',
    };
  }
  return { allowed: true };
}

export function buildLowEndPcLaunchUrl(
  appOrigin: string,
  hotelId: string,
  deliveryCode: string
): string {
  const origin = normalizePcAppOrigin(appOrigin);
  const qs = new URLSearchParams({
    mode: 'pc',
    hotelId: hotelId.trim(),
    pcKey: deliveryCode.trim(),
  });
  return `${origin}/?${qs.toString()}`;
}

function getSafeBatchDisplay(val: string, fallback: string): string {
  const cleaned = val.replace(/["%^&|<>!`\r\n]/g, '').trim();
  return cleaned || fallback;
}

/**
 * Generates a ready-to-run Windows 7/8/10/11 Low-End PC Reception Application (.bat).
 * Runs in single-process isolated App Mode with capped V8 heap, auto-creates Desktop shortcut,
 * and embeds the developer-approved hotel license & PC key.
 */
export function buildLowEndPcWindowsAppBat(input: LowEndPcBuildInput): string {
  const spec = LOW_RAM_PROFILE_SPECS[input.lowRamProfile];
  const launchUrl = buildLowEndPcLaunchUrl(input.appOrigin, input.hotelId, input.deliveryCode);
  const safeHotel = getSafeBatchDisplay(input.hotelName, 'Hotel Property');
  const safeSoftware = getSafeBatchDisplay(input.softwareName, 'HotelOS ERP');
  const safeLicense = getSafeBatchDisplay(input.licenseKey, 'ERP-LIC');
  const profileDirName = sanitizeHotelSlug(safeLicense, 'hotel-pc').toUpperCase();
  const browserFlags = spec.chromiumFlags.join(' ');

  return [
    '@echo off',
    `title ${safeSoftware} - Low-End PC Reception Edition (${safeHotel})`,
    'setlocal EnableExtensions',
    '',
    `set "HOTEL_NAME=${safeHotel}"`,
    `set "LICENSE_KEY=${safeLicense}"`,
    `set "ERP_URL=${launchUrl}"`,
    `set "DATA_DIR=%LOCALAPPDATA%\\HotelOS_PC_${profileDirName}"`,
    'if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"',
    '',
    'echo ========================================================================',
    `echo   ${safeSoftware} :: LOW-END PC RECEPTION APPLICATION`,
    `echo   Hotel: %HOTEL_NAME%   License: %LICENSE_KEY%`,
    `echo   Profile: ${spec.shortBadge} (${spec.jsHeapMb} MB V8 Heap Cap, Zero-Blur Engine)`,
    `echo   Authorized Terminals: Up to ${input.maxPcTerminals} Reception PCs`,
    'echo   Offline DB Folder: %DATA_DIR%',
    'echo ========================================================================',
    '',
    'REM Find pre-installed lightweight Chromium browser (Edge or Chrome)',
    'set "BROWSER="',
    'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER if exist "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER=%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe"',
    '',
    'REM Auto-create Desktop shortcut once so reception staff just double-click Desktop icon',
    `set "SHORTCUT=%USERPROFILE%\\Desktop\\${safeSoftware} PC.lnk"`,
    'if defined BROWSER if not exist "%SHORTCUT%" (',
    `  powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%SHORTCUT%');$s.TargetPath='%BROWSER%';$s.Arguments='--app=""%ERP_URL%"" --user-data-dir=""%DATA_DIR%"" ${browserFlags.replace(/"/g, '\\"')} --start-maximized';$s.WorkingDirectory='%DATA_DIR%';$s.Save()" >nul 2>&1`,
    ')',
    '',
    'if defined BROWSER (',
    `  start "" "%BROWSER%" --app="%ERP_URL%" --user-data-dir="%DATA_DIR%" ${browserFlags} --start-maximized`,
    '  exit /b 0',
    ')',
    '',
    'echo Microsoft Edge or Chrome not found in standard folder. Opening default browser...',
    'start "" "%ERP_URL%"',
    'exit /b 0',
    '',
  ].join('\r\n');
}

/**
 * Generates a Linux / Thin-Client Low-End PC shell launcher (.sh) for Ubuntu, Mint, or Debian reception PCs.
 */
export function buildLowEndPcLinuxAppSh(input: LowEndPcBuildInput): string {
  const spec = LOW_RAM_PROFILE_SPECS[input.lowRamProfile];
  const launchUrl = buildLowEndPcLaunchUrl(input.appOrigin, input.hotelId, input.deliveryCode);
  const slug = sanitizeHotelSlug(input.hotelName, 'hotelos');
  const flags = spec.chromiumFlags.join(' ');

  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    `# ${input.softwareName} - Low-End PC Reception Launcher (${input.hotelName})`,
    `# License: ${input.licenseKey} | Hardware Profile: ${spec.label}`,
    `ERP_URL="${launchUrl}"`,
    `DATA_DIR="$HOME/.local/share/hotelos-pc/${slug}"`,
    'mkdir -p "$DATA_DIR"',
    '',
    'BROWSER=""',
    'for cand in google-chrome chromium chromium-browser microsoft-edge brave-browser; do',
    '  if command -v "$cand" >/dev/null 2>&1; then',
    '    BROWSER="$cand"',
    '    break',
    '  fi',
    'done',
    '',
    'if [ -z "$BROWSER" ]; then',
    '  echo "Error: Install Chromium, Chrome, or Microsoft Edge to run the isolated reception app."',
    '  exit 1',
    'fi',
    '',
    `exec "$BROWSER" --app="$ERP_URL" --user-data-dir="$DATA_DIR" ${flags} --start-maximized`,
    '',
  ].join('\n');
}

/**
 * Generates a minimal hardened Electron-Lite main.js tuned strictly for low-RAM hotel desktop hardware.
 */
export function buildLowEndPcElectronLiteMainJs(input: LowEndPcBuildInput): string {
  const spec = LOW_RAM_PROFILE_SPECS[input.lowRamProfile];
  const launchUrl = buildLowEndPcLaunchUrl(input.appOrigin, input.hotelId, input.deliveryCode);
  const title = JSON.stringify(`${input.softwareName} — ${input.hotelName}`);

  return [
    "const { app, BrowserWindow, dialog } = require('electron');",
    "const path = require('path');",
    '',
    `const ERP_LAUNCH_URL = ${JSON.stringify(launchUrl)};`,
    `const LICENSE_KEY = ${JSON.stringify(input.licenseKey)};`,
    '',
    `app.commandLine.appendSwitch('js-flags', '--max-old-space-size=${spec.jsHeapMb}');`,
    "app.commandLine.appendSwitch('disable-background-networking');",
    "app.commandLine.appendSwitch('disable-renderer-backgrounding');",
    spec.disableGpuCompositing ? 'app.disableHardwareAcceleration();' : '// Balanced GPU mode active',
    '',
    'app.setPath(',
    "  'userData',",
    "  path.join(app.getPath('appData'), `HotelOS_PC_${LICENSE_KEY.replace(/[^a-zA-Z0-9_-]/g, '')}`)",
    ');',
    '',
    'if (!app.requestSingleInstanceLock()) {',
    '  app.quit();',
    '}',
    '',
    'function createReceptionWindow() {',
    '  const win = new BrowserWindow({',
    '    width: 1280,',
    '    height: 800,',
    '    minWidth: 800,',
    '    minHeight: 600,',
    `    title: ${title},`,
    "    backgroundColor: '#F4F4F5',",
    '    autoHideMenuBar: true,',
    '    webPreferences: {',
    '      contextIsolation: true,',
    '      nodeIntegration: false,',
    '      sandbox: true,',
    '      spellcheck: false,',
    '      backgroundThrottling: false,',
    '    },',
    '  });',
    '',
    '  win.maximize();',
    '  win.loadURL(ERP_LAUNCH_URL).catch((err) => {',
    "    dialog.showErrorBox('Hotel ERP Connection Error', String(err && err.message ? err.message : err));",
    '  });',
    '}',
    '',
    'app.whenReady().then(createReceptionWindow);',
    "app.on('window-all-closed', () => {",
    "  if (process.platform !== 'darwin') app.quit();",
    '});',
    '',
  ].join('\n');
}

export function buildLowEndPcElectronPackageJson(input: LowEndPcBuildInput): Record<string, unknown> {
  const slug = sanitizeHotelSlug(input.hotelName, 'hotelos');
  return {
    name: `hotelos-pc-${slug}`,
    version: '1.0.0',
    description: `${input.softwareName} Low-End PC Reception Client for ${input.hotelName} (${input.licenseKey})`,
    main: 'main.js',
    scripts: {
      start: 'electron .',
    },
    hotelDeployment: {
      hotelId: input.hotelId,
      licenseKey: input.licenseKey,
      lowRamProfile: input.lowRamProfile,
      maxPcTerminals: input.maxPcTerminals,
    },
    devDependencies: {
      electron: '^35.0.0',
    },
  };
}

export function buildLowEndPcPortablePackagerPs1(input: LowEndPcBuildInput): string {
  const spec = LOW_RAM_PROFILE_SPECS[input.lowRamProfile];
  const slug = sanitizeHotelSlug(input.hotelName, 'hotelos');
  const launchUrl = buildLowEndPcLaunchUrl(input.appOrigin, input.hotelId, input.deliveryCode);
  return [
    `# Portable Low-End PC Reception Packager for ${input.hotelName} (${input.licenseKey})`,
    `$ErrorActionPreference = "Stop"`,
    `$OutDir = "$env:USERPROFILE\\Desktop\\HotelOS-PC-${slug}"`,
    'New-Item -ItemType Directory -Force -Path $OutDir | Out-Null',
    `Write-Host "Packaging ${input.softwareName} (${spec.shortBadge}) into $OutDir..."`,
    `$BatPath = Join-Path $OutDir "Launch-${slug}-PC.bat"`,
    `$BatContent = @'\r\n${buildLowEndPcWindowsAppBat(input)}\r\n'@`,
    'Set-Content -Path $BatPath -Value $BatContent -Encoding Ascii',
    `Set-Content -Path (Join-Path $OutDir "launch-url.txt") -Value "${launchUrl}" -Encoding Ascii`,
    'Write-Host "Portable folder ready! Double-click Launch-*.bat on any reception PC."',
    '',
  ].join('\r\n');
}

export function buildLowEndPcDeliveryManifest(input: LowEndPcBuildInput): Record<string, unknown> {
  const spec = LOW_RAM_PROFILE_SPECS[input.lowRamProfile];
  const launchUrl = buildLowEndPcLaunchUrl(input.appOrigin, input.hotelId, input.deliveryCode);
  const slug = sanitizeHotelSlug(input.hotelName, 'hotelos');

  return {
    kitVersion: '1.0',
    generatedAt: new Date().toISOString(),
    hotelId: input.hotelId,
    hotelName: input.hotelName,
    licenseKey: input.licenseKey,
    deliveryCode: input.deliveryCode,
    lowRamProfile: input.lowRamProfile,
    profileLabel: spec.label,
    maxPcTerminals: input.maxPcTerminals,
    launchUrl,
    files: {
      [`Launch-${slug}-PC.bat`]: buildLowEndPcWindowsAppBat(input),
      [`launch-${slug}-pc.sh`]: buildLowEndPcLinuxAppSh(input),
      [`Package-${slug}-Portable.ps1`]: buildLowEndPcPortablePackagerPs1(input),
      'main.js': buildLowEndPcElectronLiteMainJs(input),
      'package.json': JSON.stringify(buildLowEndPcElectronPackageJson(input), null, 2),
    },
  };
}
