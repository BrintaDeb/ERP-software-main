import { KOTTicket } from '../types/hotel';

export type KdsOrderAlertKind = 'room-service' | 'dine-in';

export interface KdsChimeNote {
  frequencyHz: number;
  harmonicHz: number;
  startOffsetSec: number;
  durationSec: number;
  gain: number;
  wave: OscillatorType;
}

export interface KdsAlertPreferences {
  soundEnabled: boolean;
  flashEnabled: boolean;
  volume: number;
}

export interface KdsChimePlaybackResult {
  played: boolean;
  kind: KdsOrderAlertKind;
  noteCount: number;
  reason?: 'played' | 'muted' | 'unsupported' | 'blocked';
}

export const KDS_ALERT_PREFS_STORAGE_KEY = 'auresta_kds_alert_prefs_v1';
export const DEFAULT_KDS_FLASH_WINDOW_MS = 20_000;

export const DEFAULT_KDS_ALERT_PREFS: KdsAlertPreferences = {
  soundEnabled: true,
  flashEnabled: true,
  volume: 0.75,
};

/**
 * Classifies a KOT into either Room Service (In-Room Dining / Room QR) or Dine-In (Tables / Lounge)
 * so the KDS can play distinct chimes and visual flash accents.
 */
export function classifyKdsAlertKind(
  kot: Pick<KOTTicket, 'targetType' | 'outlet' | 'orderSource' | 'captain'>
): KdsOrderAlertKind {
  if (
    kot.targetType === 'room' ||
    kot.outlet === 'In-Room Dining' ||
    kot.orderSource === 'Room QR' ||
    kot.captain === 'Guest QR Order'
  ) {
    return 'room-service';
  }
  return 'dine-in';
}

/**
 * Synthesized chime note patterns (Web Audio API — zero external audio dependencies, 100% offline PWA ready).
 * - Dine-In: Classic crisp 2-tone kitchen pass bell (E5 -> B5)
 * - Room Service: Distinct 3-tone ascending hospitality service bell (C5 -> E5 -> G5 -> C6 accent)
 */
export function getKdsChimePattern(kind: KdsOrderAlertKind): KdsChimeNote[] {
  if (kind === 'room-service') {
    return [
      {
        frequencyHz: 523.25, // C5
        harmonicHz: 1046.5,
        startOffsetSec: 0,
        durationSec: 0.34,
        gain: 0.24,
        wave: 'triangle',
      },
      {
        frequencyHz: 659.25, // E5
        harmonicHz: 1318.5,
        startOffsetSec: 0.14,
        durationSec: 0.36,
        gain: 0.26,
        wave: 'triangle',
      },
      {
        frequencyHz: 783.99, // G5
        harmonicHz: 1567.98,
        startOffsetSec: 0.28,
        durationSec: 0.42,
        gain: 0.28,
        wave: 'sine',
      },
      {
        frequencyHz: 1046.5, // C6 bright top shimmer
        harmonicHz: 2093.0,
        startOffsetSec: 0.42,
        durationSec: 0.55,
        gain: 0.22,
        wave: 'sine',
      },
    ];
  }

  return [
    {
      frequencyHz: 659.25, // E5
      harmonicHz: 1318.5,
      startOffsetSec: 0,
      durationSec: 0.38,
      gain: 0.26,
      wave: 'triangle',
    },
    {
      frequencyHz: 987.77, // B5
      harmonicHz: 1975.53,
      startOffsetSec: 0.17,
      durationSec: 0.56,
      gain: 0.3,
      wave: 'sine',
    },
  ];
}

/**
 * Pure diff helper: detects newly dispatched unsettled KOTs in `status === 'new'`
 * that were not present in the previous known ticket ID set.
 */
export function detectNewlyDispatchedKots<
  T extends Pick<KOTTicket, 'id' | 'status' | 'settled' | 'createdAt'>,
>(previousIds: ReadonlySet<string>, currentKots: ReadonlyArray<T>): T[] {
  return currentKots
    .filter((kot) => !kot.settled && kot.status === 'new' && !previousIds.has(kot.id))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Pure selector returning the set of KOT IDs that should actively display visual flash animations.
 * A ticket flashes if it is unsettled, still in `new` status, not explicitly acknowledged,
 * and either recently created within `flashWindowMs` or explicitly flagged as newly arrived.
 */
export function computeActiveFlashingIds(
  kots: ReadonlyArray<Pick<KOTTicket, 'id' | 'status' | 'settled' | 'createdAt'>>,
  acknowledgedIds: ReadonlySet<string>,
  nowMs: number,
  flashWindowMs: number = DEFAULT_KDS_FLASH_WINDOW_MS,
  explicitAlertIds?: ReadonlySet<string>
): Set<string> {
  const active = new Set<string>();
  for (const kot of kots) {
    if (kot.settled || kot.status !== 'new') continue;
    if (acknowledgedIds.has(kot.id)) continue;
    const ageMs = Math.max(0, nowMs - kot.createdAt);
    const isFresh = ageMs <= flashWindowMs;
    const isExplicit = explicitAlertIds ? explicitAlertIds.has(kot.id) : false;
    if (isFresh || isExplicit) {
      active.add(kot.id);
    }
  }
  return active;
}

export function formatKdsAlertAnnouncement(
  kot: Pick<
    KOTTicket,
    'kotNumber' | 'targetType' | 'targetLabel' | 'outlet' | 'orderSource' | 'captain' | 'items'
  >
): {
  kind: KdsOrderAlertKind;
  headline: string;
  badgeLabel: string;
  detail: string;
} {
  const kind = classifyKdsAlertKind(kot);
  const itemCount = kot.items.reduce((sum, item) => sum + item.quantity, 0);
  const isQr = kot.orderSource === 'Room QR' || kot.captain === 'Guest QR Order';

  if (kind === 'room-service') {
    return {
      kind,
      headline: isQr ? 'New Room QR Dining Order' : 'New Room Service Order',
      badgeLabel: isQr ? 'New Room QR' : 'New Room Service',
      detail: `${kot.kotNumber} · ${kot.targetLabel} · ${itemCount} ${itemCount === 1 ? 'dish' : 'dishes'}`,
    };
  }

  return {
    kind,
    headline: 'New Dine-In Kitchen Order',
    badgeLabel: 'New Dine-In',
    detail: `${kot.kotNumber} · ${kot.targetLabel} · ${itemCount} ${itemCount === 1 ? 'dish' : 'dishes'}`,
  };
}

export function loadKdsAlertPreferences(): KdsAlertPreferences {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_KDS_ALERT_PREFS;
    }
    const raw = window.localStorage.getItem(KDS_ALERT_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_KDS_ALERT_PREFS;
    const parsed = JSON.parse(raw) as Partial<KdsAlertPreferences>;
    return {
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_KDS_ALERT_PREFS.soundEnabled,
      flashEnabled:
        typeof parsed.flashEnabled === 'boolean'
          ? parsed.flashEnabled
          : DEFAULT_KDS_ALERT_PREFS.flashEnabled,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.min(1, Math.max(0.1, parsed.volume))
          : DEFAULT_KDS_ALERT_PREFS.volume,
    };
  } catch {
    return DEFAULT_KDS_ALERT_PREFS;
  }
}

export function saveKdsAlertPreferences(prefs: KdsAlertPreferences): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(KDS_ALERT_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

let sharedAudioCtx: AudioContext | null = null;

function getBrowserAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Plays a crisp, harmonic kitchen bell chime using the browser Web Audio API.
 * Gracefully degrades without throwing when muted, unsupported, or blocked by autoplay policy.
 */
export function playKdsChime(
  kind: KdsOrderAlertKind,
  options?: { enabled?: boolean; volume?: number }
): KdsChimePlaybackResult {
  const pattern = getKdsChimePattern(kind);
  const enabled = options?.enabled ?? true;
  if (!enabled) {
    return { played: false, kind, noteCount: pattern.length, reason: 'muted' };
  }

  const volume = Math.min(1, Math.max(0.05, options?.volume ?? DEFAULT_KDS_ALERT_PREFS.volume));
  const ctx = getBrowserAudioContext();
  if (!ctx) {
    return { played: false, kind, noteCount: pattern.length, reason: 'unsupported' };
  }

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Autoplay may require a direct click gesture; silently ignore.
      });
    }

    const now = ctx.currentTime + 0.015;
    const master = ctx.createGain();
    master.gain.setValueAtTime(volume, now);
    master.connect(ctx.destination);

    for (const note of pattern) {
      const start = now + note.startOffsetSec;
      const end = start + note.durationSec;

      // Primary tone
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.wave;
      osc.frequency.setValueAtTime(note.frequencyHz, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(note.gain, start + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(master);
      osc.start(start);
      osc.stop(end + 0.02);

      // Soft metallic bell overtone (2x harmonic)
      const overtone = ctx.createOscillator();
      const overtoneGain = ctx.createGain();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(note.harmonicHz, start);

      overtoneGain.gain.setValueAtTime(0.0001, start);
      overtoneGain.gain.linearRampToValueAtTime(note.gain * 0.28, start + 0.01);
      overtoneGain.gain.exponentialRampToValueAtTime(0.0001, start + note.durationSec * 0.65);

      overtone.connect(overtoneGain);
      overtoneGain.connect(master);
      overtone.start(start);
      overtone.stop(end + 0.02);
    }

    return { played: true, kind, noteCount: pattern.length, reason: 'played' };
  } catch {
    return { played: false, kind, noteCount: pattern.length, reason: 'blocked' };
  }
}
