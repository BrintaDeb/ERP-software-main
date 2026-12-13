/**
 * Pure ERP Model Upgrade Engine:
 * 1. Hotel ID Auto-Login Resolution & Multi-Property Session Helpers
 * 2. Executive Revenue & Yield Model (TRevPAR, GOPPAR, Direct Mix, OTA Commission Saved, Score 0-100)
 * 3. Automated Shift Handover Brief Digest for GM / Owner WhatsApp & Desk Handoff
 */

import { AurestaState } from '../types/hotel';
import { calculateDashboardKpis, calculateRoomFolioSummary, formatINR } from './hotelLogic';

export interface HotelDirectoryEntry {
  id: string;
  licenseKey: string;
  businessName: string;
  city: string;
  propertyKind: 'Hotel Only' | 'Banquet Only' | 'Hotel + Banquet';
  roomKeys: number;
  banquetHalls: number;
  tier: string;
  status: 'Active' | 'Trial' | 'Past Due' | 'Suspended';
  adminUsername: string;
  autoLoginAllowed: boolean;
  erpModelId?: string;
  erpModelLabel?: string;
  hasPasswordAssigned?: boolean;
}

export interface ExecutiveModelMetrics {
  trevpar: number;
  goppar: number;
  estimatedOperatingMarginPct: number;
  fnbCapturePct: number;
  directSharePct: number;
  otaSharePct: number;
  otaCommissionSavedInr: number;
  projectedMonthlyRunRateInr: number;
  performanceScore: number;
  performanceGrade: 'A+' | 'A' | 'B+' | 'B' | 'C';
  bottlenecks: string[];
}

export interface ShiftHandoverBrief {
  generatedAtLabel: string;
  businessDate: string;
  hotelName: string;
  occupiedRooms: number;
  totalRooms: number;
  occupancyPct: number;
  dirtyRooms: number;
  openKots: number;
  highBalanceFoliosCount: number;
  highBalanceTotalInr: number;
  upcomingBanquetsCount: number;
  lowStockItemsCount: number;
  todayRevenueInr: number;
  whatsappText: string;
}

export const HOTEL_AUTO_LOGIN_PREF_KEY = 'hotel_erp_auto_login_enabled_v1';
export const LAST_HOTEL_ID_KEY = 'hotel_erp_last_hotel_id_v1';

/**
 * Resolves which Hotel ID should be used for automatic login:
 * priority: explicit query param > persisted last hotel > active propertyId > first active tenant.
 */
export function resolveAutoLoginHotel(
  directory: HotelDirectoryEntry[],
  opts: {
    requestedHotelId?: string | null;
    lastHotelId?: string | null;
    activePropertyId?: string | null;
  }
): HotelDirectoryEntry | null {
  if (!directory.length) return null;

  const eligible = directory.filter(
    (h) => h.status !== 'Suspended' && h.autoLoginAllowed
  );
  const pool = eligible.length > 0 ? eligible : directory;

  const candidates = [opts.requestedHotelId, opts.lastHotelId, opts.activePropertyId]
    .map((v) => (v || '').trim().toLowerCase())
    .filter(Boolean);

  for (const candidate of candidates) {
    const match = pool.find(
      (h) =>
        h.id.toLowerCase() === candidate ||
        h.licenseKey.toLowerCase() === candidate ||
        h.adminUsername.toLowerCase() === candidate
    );
    if (match) return match;
  }

  return pool[0] || null;
}

/**
 * Enforces strict single-property visibility for hotel ERP sessions:
 * returns ONLY the single bound hotel property (never exposing sibling tenants).
 */
export function scopeDirectoryToSingleHotel(
  directory: HotelDirectoryEntry[],
  boundHotelId?: string | null
): HotelDirectoryEntry[] {
  if (!directory.length) return [];
  const target = (boundHotelId || '').trim().toLowerCase();
  if (target) {
    const matched = directory.find(
      (h) =>
        h.id.toLowerCase() === target ||
        h.licenseKey.toLowerCase() === target ||
        h.adminUsername.toLowerCase() === target
    );
    if (matched) return [matched];
  }
  const firstActive = directory.find((h) => h.status !== 'Suspended');
  return [firstActive || directory[0]];
}

/**
 * Computes upgraded hospitality financial & operational model metrics:
 * TRevPAR, GOPPAR, Direct Booking Share, OTA Commission Savings, 30-Day Run-Rate, and 0-100 Score.
 */
export function computeExecutiveModelMetrics(state: AurestaState): ExecutiveModelMetrics {
  const kpis = calculateDashboardKpis(state, state.businessDate);
  const totalRooms = Math.max(1, state.rooms.length);

  // Total daily revenue across Rooms + F&B + Banquet
  const trevpar = Math.round(kpis.totalRevenue / totalRooms);

  // Estimate departmental operating cost ratio (Rooms ~24%, F&B ~46%, Banquet ~38%)
  const estimatedOperatingCost =
    kpis.roomRevenue * 0.24 + kpis.fnbRevenue * 0.46 + kpis.banquetRevenue * 0.38;
  const gop = Math.max(0, kpis.totalRevenue - estimatedOperatingCost);
  const goppar = Math.round(gop / totalRooms);
  const estimatedOperatingMarginPct =
    kpis.totalRevenue > 0 ? Math.round((gop / kpis.totalRevenue) * 100) : 0;

  // F&B capture ratio against room revenue
  const fnbCapturePct =
    kpis.roomRevenue > 0 ? Math.min(200, Math.round((kpis.fnbRevenue / kpis.roomRevenue) * 100)) : 0;

  // Direct vs OTA booking share across occupied/reserved rooms
  const activeRooms = state.rooms.filter(
    (r) => r.status === 'occupied' || r.status === 'reserved'
  );
  const directSources = new Set([
    'Hotel Website',
    'Direct Walk-In',
    'Corporate',
    'Direct Website',
    'Walk-In',
    'Direct Phone',
  ]);
  const directCount = activeRooms.filter((r) =>
    directSources.has(r.currentGuest?.bookingSource || 'Direct Walk-In')
  ).length;
  const totalActive = Math.max(1, activeRooms.length);
  const directSharePct = activeRooms.length > 0 ? Math.round((directCount / totalActive) * 100) : 65;
  const otaSharePct = Math.max(0, 100 - directSharePct);

  // Estimated OTA commission saved by direct bookings (avg 18% OTA commission saved)
  const directRoomValue = activeRooms
    .filter((r) => directSources.has(r.currentGuest?.bookingSource || 'Direct Walk-In'))
    .reduce((sum, r) => sum + (r.currentGuest?.nightlyRate || 0), 0);
  const otaCommissionSavedInr = Math.round(directRoomValue * 0.18);

  // Projected 30-day revenue run-rate
  const projectedMonthlyRunRateInr = Math.round(kpis.totalRevenue * 30);

  // Operational Health Score (0-100)
  const dirtyRooms = state.rooms.filter((r) => r.status === 'housekeeping').length;
  const oooRooms = state.rooms.filter((r) => r.status === 'maintenance').length;
  const openKots = (state.kots || []).filter((k) => k.status !== 'served').length;
  const lowStockCount = (state.inventory || []).filter((i) => i.stock <= i.reorderLevel).length;

  let score = 55;
  score += Math.min(25, Math.round(kpis.occupancyPct * 0.3));
  score += Math.min(12, Math.round(directSharePct * 0.14));
  score += Math.min(8, Math.round(estimatedOperatingMarginPct * 0.12));
  score -= Math.min(12, dirtyRooms * 2);
  score -= Math.min(10, oooRooms * 4);
  score -= Math.min(8, Math.max(0, openKots - 3) * 2);
  score -= Math.min(8, lowStockCount * 2);

  const performanceScore = Math.max(20, Math.min(100, Math.round(score)));
  const performanceGrade: ExecutiveModelMetrics['performanceGrade'] =
    performanceScore >= 90
      ? 'A+'
      : performanceScore >= 80
        ? 'A'
        : performanceScore >= 70
          ? 'B+'
          : performanceScore >= 60
            ? 'B'
            : 'C';

  const bottlenecks: string[] = [];
  if (dirtyRooms >= 3) {
    bottlenecks.push(`${dirtyRooms} rooms awaiting Housekeeping turnaround`);
  }
  if (oooRooms > 0) {
    bottlenecks.push(`${oooRooms} room(s) blocked Out-of-Order`);
  }
  if (lowStockCount > 0) {
    bottlenecks.push(`${lowStockCount} store SKU(s) at or below reorder threshold`);
  }
  if (directSharePct < 45) {
    bottlenecks.push(`High OTA dependency (${otaSharePct}%) — push Direct Booking link`);
  }
  if (openKots >= 4) {
    bottlenecks.push(`${openKots} active KOTs in kitchen queue`);
  }
  if (bottlenecks.length === 0) {
    bottlenecks.push('All departments operating within target SLA.');
  }

  return {
    trevpar,
    goppar,
    estimatedOperatingMarginPct,
    fnbCapturePct,
    directSharePct,
    otaSharePct,
    otaCommissionSavedInr,
    projectedMonthlyRunRateInr,
    performanceScore,
    performanceGrade,
    bottlenecks,
  };
}

/**
 * Generates an instant structured Shift Handover Brief + WhatsApp summary text
 * for Front Desk, Night Audit, and Property Owner sign-off.
 */
export function buildShiftHandoverBrief(
  state: AurestaState,
  generatedAtLabel = 'Just now'
): ShiftHandoverBrief {
  const kpis = calculateDashboardKpis(state, state.businessDate);
  const occupiedRooms = state.rooms.filter((r) => r.status === 'occupied').length;
  const dirtyRooms = state.rooms.filter((r) => r.status === 'housekeeping').length;
  const openKots = (state.kots || []).filter((k) => k.status !== 'served').length;
  const lowStockItemsCount = (state.inventory || []).filter(
    (i) => i.stock <= i.reorderLevel
  ).length;
  const upcomingBanquetsCount = state.banquetEvents.filter(
    (b) => b.status === 'Confirmed' || b.status === 'Inquiry'
  ).length;

  let highBalanceFoliosCount = 0;
  let highBalanceTotalInr = 0;
  for (const room of state.rooms) {
    if (room.status === 'occupied') {
      const summary = calculateRoomFolioSummary(room);
      if (summary.pendingBalance >= 5000) {
        highBalanceFoliosCount += 1;
        highBalanceTotalInr += summary.pendingBalance;
      }
    }
  }

  const hotelName = state.propertyConfig.hotelName || 'Hotel Property';
  const whatsappText = [
    `*${hotelName} — Shift Handover Brief (${state.businessDate})*`,
    `• Occupancy: ${occupiedRooms}/${state.rooms.length} rooms (${kpis.occupancyPct}%) | ADR: ${formatINR(kpis.adr)} | RevPAR: ${formatINR(kpis.revpar)}`,
    `• Revenue Today: ${formatINR(kpis.totalRevenue)} (Rooms ${formatINR(kpis.roomRevenue)} · F&B ${formatINR(kpis.fnbRevenue)} · Banquet ${formatINR(kpis.banquetRevenue)})`,
    `• Operations: ${dirtyRooms} dirty rooms · ${openKots} open KOTs · ${upcomingBanquetsCount} active banquets`,
    `• Risk Watch: ${highBalanceFoliosCount} high-balance folios (${formatINR(highBalanceTotalInr)}) · ${lowStockItemsCount} low-stock store SKUs`,
    `Generated via ${state.propertyConfig.softwareName || 'HotelOS Enterprise'} (${generatedAtLabel})`,
  ].join('\n');

  return {
    generatedAtLabel,
    businessDate: state.businessDate,
    hotelName,
    occupiedRooms,
    totalRooms: state.rooms.length,
    occupancyPct: kpis.occupancyPct,
    dirtyRooms,
    openKots,
    highBalanceFoliosCount,
    highBalanceTotalInr,
    upcomingBanquetsCount,
    lowStockItemsCount,
    todayRevenueInr: kpis.totalRevenue,
    whatsappText,
  };
}
