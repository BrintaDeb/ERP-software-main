import {
  AurestaState,
  OSModule,
  Room,
  RoomCategory,
} from '../types/hotel';
import { EncryptedKycVaultRecord } from '../lib/kycVault';
import { advanceBusinessDate, calculateRoomFolioSummary } from './hotelLogic';

export interface TapeChartDateColumn {
  date: string;
  dayShort: string;
  dayNum: string;
  monthShort: string;
  isToday: boolean;
  occupiedCount: number;
  reservedCount: number;
  availableCount: number;
  oooCount: number;
  occupancyPct: number;
  arrivalsCount: number;
  departuresCount: number;
  projectedRoomRevenue: number;
}

export interface TapeChartStayBar {
  roomNumber: string;
  bookingId: string;
  guestName: string;
  bookingSource: string;
  mealPlan: string;
  status: 'occupied' | 'reserved';
  checkIn: string;
  checkOut: string;
  startCol: number;
  spanCols: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
  isArrivalToday: boolean;
  isDepartureToday: boolean;
  nightlyRate: number;
  pendingBalance: number;
  kycVerified: boolean;
  frroPending: boolean;
  vipTier?: string;
}

export interface TapeChartRoomRow {
  room: Room;
  categoryName: string;
  rackRate: number;
  stayBar: TapeChartStayBar | null;
}

export interface FrontDeskOperationalQueues {
  arrivalsDueRooms: Room[];
  departuresDueRooms: Room[];
  inHouseRooms: Room[];
  kycPendingRooms: Room[];
  frroPendingRooms: Room[];
}

export interface TapeChartGridResult {
  businessDate: string;
  days: number;
  dayMetrics: TapeChartDateColumn[];
  rows: TapeChartRoomRow[];
  queues: FrontDeskOperationalQueues;
  avgSevenDayOccupancyPct: number;
  sevenDayProjectedRoomRevenue: number;
}

export type OperationalAlertSeverity = 'critical' | 'warning' | 'info';

export interface ErpOperationalAlert {
  id: string;
  severity: OperationalAlertSeverity;
  category:
    | 'Front Office'
    | 'KYC & FRRO'
    | 'Kitchen KDS'
    | 'QR Concierge'
    | 'Housekeeping'
    | 'Procurement'
    | 'Corporate AR';
  title: string;
  detail: string;
  actionLabel: string;
  targetModule: OSModule;
  targetRoomNumber?: string;
  targetPmsTab?: 'rack' | 'tape_chart' | 'night_audit' | 'kyc_vault';
}

export interface ExecutiveFlashReport {
  businessDate: string;
  generatedAt: string;
  totalRooms: number;
  occupiedRooms: number;
  reservedRooms: number;
  vacantCleanRooms: number;
  dirtyRooms: number;
  oooRooms: number;
  occupancyPct: number;
  adr: number;
  revpar: number;
  trevpar: number;
  roomBase: number;
  roomGst: number;
  roomTotal: number;
  fnbBase: number;
  fnbGst: number;
  fnbTotal: number;
  banquetBase: number;
  banquetGst: number;
  banquetTotal: number;
  totalGrossRevenue: number;
  totalGstLiability: number;
  totalExpenses: number;
  netOperatingSurplus: number;
  inHouseFolioGross: number;
  inHouseAdvances: number;
  inHousePendingBalance: number;
  corporateArOutstanding: number;
  corporateAccountsActive: number;
  invoicesIssuedCount: number;
  settledPosOrdersCount: number;
  cashierShiftsClosedCount: number;
  kycVerifiedGuests: number;
  kycTotalActiveGuests: number;
  kycCompliancePct: number;
  kycVaultSealedCount: number;
  frroFiledCount: number;
  frroPendingCount: number;
  openMaintenanceCount: number;
  lowStockCount: number;
  activeConciergeCount: number;
  sevenDayForecast: TapeChartDateColumn[];
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseIsoDateUtc(isoDate: string): Date {
  const parts = isoDate.split('-').map((p) => Number(p));
  const y = Number.isFinite(parts[0]) ? parts[0] : 2026;
  const m = Number.isFinite(parts[1]) ? parts[1] - 1 : 0;
  const d = Number.isFinite(parts[2]) ? parts[2] : 1;
  return new Date(Date.UTC(y, m, d));
}

function diffIsoDays(fromIso: string, toIso: string): number {
  const a = parseIsoDateUtc(fromIso).getTime();
  const b = parseIsoDateUtc(toIso).getTime();
  return Math.round((b - a) / 86_400_000);
}

/**
 * Determines whether an active room guest satisfies KYC verification.
 * Reserved arrivals strictly require explicit `kycStatus === 'verified'` before onboarding;
 * already-checked-in rooms with an ID proof on file count as verified unless marked `pending`.
 */
function isRoomGuestKycVerified(room: Room): boolean {
  const guest = room.currentGuest;
  if (!guest) return false;
  if (guest.kycStatus === 'verified') return true;
  if (guest.kycStatus === 'pending') return false;
  return room.status === 'occupied' && Boolean(guest.idProofNumber?.trim());
}

/**
 * Builds a deterministic multi-day Front Office Tape Chart matrix, per-day pickup/occupancy
 * metrics, and live receptionist operational queues (arrivals, departures, KYC/FRRO pending).
 */
export function buildTapeChartGrid(
  rooms: Room[],
  roomCategories: RoomCategory[],
  businessDate: string,
  days = 7
): TapeChartGridResult {
  const safeDays = Math.max(1, Math.min(14, Math.floor(days)));
  const categoryMap = new Map(roomCategories.map((c) => [c.id, c]));
  const totalRooms = Math.max(1, rooms.length);
  const oooCount = rooms.filter((r) => r.status === 'maintenance').length;

  const dates: string[] = [];
  for (let i = 0; i < safeDays; i++) {
    dates.push(advanceBusinessDate(businessDate, i));
  }

  const dayMetrics: TapeChartDateColumn[] = dates.map((date, idx) => {
    const dt = parseIsoDateUtc(date);
    let occupiedCount = 0;
    let reservedCount = 0;
    let arrivalsCount = 0;
    let departuresCount = 0;
    let projectedRoomRevenue = 0;

    for (const room of rooms) {
      const guest = room.currentGuest;
      if (!guest || (room.status !== 'occupied' && room.status !== 'reserved')) continue;

      if (guest.checkIn === date) arrivalsCount += 1;
      if (guest.checkOut === date) departuresCount += 1;

      const staysOverNight = date >= guest.checkIn && date < guest.checkOut;
      // If an occupied guest is due to check out today (idx === 0) and hasn't settled yet,
      // count them as still occupying on today's business date only if checkOut === businessDate.
      const dueDepartureHoldingToday =
        idx === 0 && room.status === 'occupied' && guest.checkOut <= date;

      if (staysOverNight || dueDepartureHoldingToday) {
        if (room.status === 'occupied') {
          occupiedCount += 1;
        } else {
          reservedCount += 1;
        }
        projectedRoomRevenue += staysOverNight ? guest.nightlyRate : 0;
      }
    }

    const totalCommitted = occupiedCount + reservedCount;
    const availableCount = Math.max(0, rooms.length - totalCommitted - oooCount);
    const occupancyPct = Math.min(100, Math.round((totalCommitted / totalRooms) * 100));

    return {
      date,
      dayShort: WEEKDAYS[dt.getUTCDay()] ?? 'Day',
      dayNum: String(dt.getUTCDate()).padStart(2, '0'),
      monthShort: MONTHS[dt.getUTCMonth()] ?? '',
      isToday: idx === 0,
      occupiedCount,
      reservedCount,
      availableCount,
      oooCount,
      occupancyPct,
      arrivalsCount,
      departuresCount,
      projectedRoomRevenue,
    };
  });

  const sortedRooms = [...rooms].sort((a, b) => {
    if (a.floor !== b.floor) return a.floor - b.floor;
    return a.number.localeCompare(b.number, undefined, { numeric: true });
  });

  const rows: TapeChartRoomRow[] = sortedRooms.map((room) => {
    const cat = categoryMap.get(room.categoryId);
    const guest = room.currentGuest;
    let stayBar: TapeChartStayBar | null = null;

    if (guest && (room.status === 'occupied' || room.status === 'reserved')) {
      const startOffset = diffIsoDays(businessDate, guest.checkIn);
      const endOffset = diffIsoDays(businessDate, guest.checkOut); // exclusive night end

      const isDepartureToday = room.status === 'occupied' && guest.checkOut <= businessDate;
      const effectiveEnd = isDepartureToday ? Math.max(1, endOffset) : endOffset;

      if (effectiveEnd > 0 && startOffset < safeDays) {
        const clampedStart = Math.max(0, startOffset);
        const clampedEnd = Math.min(safeDays, Math.max(clampedStart + 1, effectiveEnd));
        const folio = calculateRoomFolioSummary(room);

        stayBar = {
          roomNumber: room.number,
          bookingId: guest.bookingId,
          guestName: guest.guestName,
          bookingSource: guest.bookingSource ?? 'Direct Walk-In',
          mealPlan: guest.mealPlan ?? 'CP',
          status: room.status,
          checkIn: guest.checkIn,
          checkOut: guest.checkOut,
          startCol: clampedStart,
          spanCols: Math.max(1, clampedEnd - clampedStart),
          continuesBefore: startOffset < 0,
          continuesAfter: effectiveEnd > safeDays,
          isArrivalToday: guest.checkIn === businessDate,
          isDepartureToday,
          nightlyRate: guest.nightlyRate,
          pendingBalance: folio.pendingBalance,
          kycVerified: isRoomGuestKycVerified(room),
          frroPending:
            guest.citizenType === 'international' && guest.frroStatus === 'ready_to_file',
          vipTier: guest.vipTier,
        };
      }
    }

    return {
      room,
      categoryName: cat?.name ?? room.categoryId,
      rackRate: cat?.tariff ?? 0,
      stayBar,
    };
  });

  const queues: FrontDeskOperationalQueues = {
    arrivalsDueRooms: sortedRooms.filter(
      (r) => r.status === 'reserved' && r.currentGuest && r.currentGuest.checkIn <= businessDate
    ),
    departuresDueRooms: sortedRooms.filter(
      (r) => r.status === 'occupied' && r.currentGuest && r.currentGuest.checkOut <= businessDate
    ),
    inHouseRooms: sortedRooms.filter((r) => r.status === 'occupied'),
    kycPendingRooms: sortedRooms.filter(
      (r) =>
        (r.status === 'occupied' || r.status === 'reserved') &&
        r.currentGuest &&
        !isRoomGuestKycVerified(r)
    ),
    frroPendingRooms: sortedRooms.filter(
      (r) =>
        (r.status === 'occupied' || r.status === 'reserved') &&
        r.currentGuest?.citizenType === 'international' &&
        r.currentGuest.frroStatus === 'ready_to_file'
    ),
  };

  const avgSevenDayOccupancyPct = Math.round(
    dayMetrics.reduce((acc, d) => acc + d.occupancyPct, 0) / dayMetrics.length
  );
  const sevenDayProjectedRoomRevenue = dayMetrics.reduce(
    (acc, d) => acc + d.projectedRoomRevenue,
    0
  );

  return {
    businessDate,
    days: safeDays,
    dayMetrics,
    rows,
    queues,
    avgSevenDayOccupancyPct,
    sevenDayProjectedRoomRevenue,
  };
}

const SEVERITY_ORDER: Record<OperationalAlertSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * Generates a prioritized, zero-fluff operational exception feed from live ERP state.
 * Never exposes raw unencrypted IDs or sensitive KYC payloads.
 */
export function buildOperationalAlertFeed(
  state: AurestaState,
  kycVaultRecords: EncryptedKycVaultRecord[]
): ErpOperationalAlert[] {
  const alerts: ErpOperationalAlert[] = [];

  // 1. Pre-Onboarding KYC pending on Reserved/Occupied rooms
  for (const room of state.rooms) {
    const guest = room.currentGuest;
    if (!guest) continue;

    if (
      (room.status === 'reserved' || room.status === 'occupied') &&
      !isRoomGuestKycVerified(room)
    ) {
      const isDueToday = guest.checkIn <= state.businessDate;
      alerts.push({
        id: `kyc-pending-${room.number}`,
        severity: isDueToday ? 'critical' : 'warning',
        category: 'KYC & FRRO',
        title: `Room ${room.number} ID Verification Pending`,
        detail: `${guest.guestName} (${room.status === 'reserved' ? 'Reserved Arrival' : 'In-House'}) requires encrypted KYC verification before onboarding.`,
        actionLabel: 'Verify ID',
        targetModule: 'rooms',
        targetRoomNumber: room.number,
        targetPmsTab: 'rack',
      });
    }

    // 2. Due departures today
    if (room.status === 'occupied' && guest.checkOut <= state.businessDate) {
      const folio = calculateRoomFolioSummary(room);
      alerts.push({
        id: `checkout-due-${room.number}`,
        severity: 'warning',
        category: 'Front Office',
        title: `Room ${room.number} Check-Out Due Today`,
        detail: `${guest.guestName} · Pending folio balance Rs. ${folio.pendingBalance.toLocaleString('en-IN')}.`,
        actionLabel: 'Open Folio',
        targetModule: 'rooms',
        targetRoomNumber: room.number,
        targetPmsTab: 'rack',
      });
    }
  }

  // 3. International FRRO Form-C filings pending
  const frroPendingVault = kycVaultRecords.filter(
    (rec) => rec.status === 'verified' && rec.frroRequired && rec.frroStatus === 'ready_to_file'
  );
  if (frroPendingVault.length > 0) {
    alerts.push({
      id: 'frro-filing-pending',
      severity: 'critical',
      category: 'KYC & FRRO',
      title: `${frroPendingVault.length} FRRO Form-C Filing${frroPendingVault.length > 1 ? 's' : ''} Pending`,
      detail: `International guest${frroPendingVault.length > 1 ? 's' : ''} in Room ${frroPendingVault
        .map((r) => r.roomNumber)
        .join(', ')} awaiting 24-hour BoI Form-C submission.`,
      actionLabel: 'Open KYC Vault',
      targetModule: 'rooms',
      targetPmsTab: 'kyc_vault',
    });
  }

  // 4. Urgent / New QR Concierge requests
  const openUrgentQr = state.conciergeRequests.filter(
    (r) => r.status === 'New' && r.priority === 'Urgent'
  );
  const openNormalQr = state.conciergeRequests.filter(
    (r) => r.status === 'New' && r.priority !== 'Urgent'
  );
  if (openUrgentQr.length > 0) {
    alerts.push({
      id: 'qr-concierge-urgent',
      severity: 'critical',
      category: 'QR Concierge',
      title: `${openUrgentQr.length} Urgent In-Room QR Request${openUrgentQr.length > 1 ? 's' : ''}`,
      detail: `Room ${openUrgentQr.map((r) => r.roomNumber).join(', ')} · ${openUrgentQr[0].category}.`,
      actionLabel: 'Dispatch Now',
      targetModule: 'concierge',
    });
  } else if (openNormalQr.length > 0) {
    alerts.push({
      id: 'qr-concierge-new',
      severity: 'warning',
      category: 'QR Concierge',
      title: `${openNormalQr.length} Unassigned QR Concierge Ticket${openNormalQr.length > 1 ? 's' : ''}`,
      detail: `Latest: Room ${openNormalQr[0].roomNumber} (${openNormalQr[0].category}).`,
      actionLabel: 'View Queue',
      targetModule: 'concierge',
    });
  }

  // 5. Kitchen KDS ready room service KOTs awaiting folio posting / new KOTs
  const readyRoomKots = state.kots.filter(
    (k) => !k.settled && k.targetType === 'room' && k.status === 'ready'
  );
  if (readyRoomKots.length > 0) {
    alerts.push({
      id: 'kds-ready-room-kots',
      severity: 'warning',
      category: 'Kitchen KDS',
      title: `${readyRoomKots.length} Room Service KOT${readyRoomKots.length > 1 ? 's' : ''} Ready for Dispatch`,
      detail: `${readyRoomKots.map((k) => `${k.kotNumber} (Rm ${k.targetId})`).join(', ')} awaiting delivery & folio posting.`,
      actionLabel: 'Open POS/KDS',
      targetModule: 'pos',
    });
  }

  const pendingNewKots = state.kots.filter((k) => !k.settled && k.status === 'new');
  if (pendingNewKots.length > 0) {
    alerts.push({
      id: 'kds-new-kots',
      severity: 'info',
      category: 'Kitchen KDS',
      title: `${pendingNewKots.length} New Kitchen Order${pendingNewKots.length > 1 ? 's' : ''} in Queue`,
      detail: `Active tickets: ${pendingNewKots.map((k) => k.kotNumber).join(', ')}.`,
      actionLabel: 'View KDS',
      targetModule: 'pos',
    });
  }

  // 6. Critical Maintenance Tickets
  const criticalMaint = state.maintenanceTickets.filter(
    (t) => t.status !== 'Resolved' && t.priority === 'Critical'
  );
  if (criticalMaint.length > 0) {
    alerts.push({
      id: 'maint-critical',
      severity: 'critical',
      category: 'Housekeeping',
      title: `${criticalMaint.length} Critical Engineering Ticket${criticalMaint.length > 1 ? 's' : ''}`,
      detail: `${criticalMaint[0].roomOrArea} · ${criticalMaint[0].description}`,
      actionLabel: 'Inspect',
      targetModule: 'housekeeping',
    });
  }

  // 7. Dirty Housekeeping Rooms
  const dirtyRooms = state.rooms.filter((r) => r.status === 'housekeeping');
  if (dirtyRooms.length > 0) {
    alerts.push({
      id: 'hk-dirty-rooms',
      severity: 'warning',
      category: 'Housekeeping',
      title: `${dirtyRooms.length} Room${dirtyRooms.length > 1 ? 's' : ''} Awaiting Housekeeping Turnaround`,
      detail: `Rooms ${dirtyRooms.map((r) => r.number).join(', ')} blocked from check-in until inspected.`,
      actionLabel: 'Housekeeping',
      targetModule: 'housekeeping',
    });
  }

  // 8. Low-stock inventory items below reorder threshold
  const lowStockItems = state.inventory.filter((item) => item.stock <= item.reorderLevel);
  if (lowStockItems.length > 0) {
    alerts.push({
      id: 'inventory-low-stock',
      severity: 'warning',
      category: 'Procurement',
      title: `${lowStockItems.length} Store Item${lowStockItems.length > 1 ? 's' : ''} Below Reorder Level`,
      detail: `${lowStockItems
        .slice(0, 3)
        .map((i) => i.name)
        .join(', ')}${lowStockItems.length > 3 ? ` +${lowStockItems.length - 3} more` : ''}.`,
      actionLabel: 'Raise PO',
      targetModule: 'inventory',
    });
  }

  // 9. Corporate Accounts approaching credit ceiling (>= 80%)
  const highCreditCorp = state.corporateAccounts.filter(
    (c) => c.creditLimit > 0 && c.outstandingBalance / c.creditLimit >= 0.8
  );
  if (highCreditCorp.length > 0) {
    alerts.push({
      id: 'corporate-credit-warning',
      severity: 'warning',
      category: 'Corporate AR',
      title: `${highCreditCorp.length} Corporate Account${highCreditCorp.length > 1 ? 's' : ''} Near Credit Limit`,
      detail: `${highCreditCorp[0].companyName} at ${Math.round((highCreditCorp[0].outstandingBalance / highCreditCorp[0].creditLimit) * 100)}% of limit.`,
      actionLabel: 'Review AR',
      targetModule: 'crm',
    });
  }

  return alerts.sort((a, b) => {
    const diff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });
}

/**
 * Generates an executive GM Daily Flash Report snapshot combining room KPIs,
 * departmental revenue & GST, in-house receivables, KYC/FRRO compliance, and 7-day forecast.
 */
export function buildExecutiveFlashReport(
  state: AurestaState,
  kycVaultRecords: EncryptedKycVaultRecord[]
): ExecutiveFlashReport {
  const totalRooms = Math.max(1, state.rooms.length);
  const occupiedRooms = state.rooms.filter((r) => r.status === 'occupied').length;
  const reservedRooms = state.rooms.filter((r) => r.status === 'reserved').length;
  const vacantCleanRooms = state.rooms.filter((r) => r.status === 'vacant_clean').length;
  const dirtyRooms = state.rooms.filter((r) => r.status === 'housekeeping').length;
  const oooRooms = state.rooms.filter((r) => r.status === 'maintenance').length;
  const occupancyPct = Math.round((occupiedRooms / totalRooms) * 100);

  let roomBase = 0;
  let roomGst = 0;
  let fnbBase = 0;
  let fnbGst = 0;
  let banquetBase = 0;
  let banquetGst = 0;
  let totalExpenses = 0;

  for (const entry of state.ledgerEntries) {
    if (entry.type === 'Expense') {
      totalExpenses += entry.totalAmount;
      continue;
    }
    if (entry.category === 'Room Revenue') {
      roomBase += entry.baseAmount;
      roomGst += entry.gstAmount;
    } else if (entry.category === 'F&B POS') {
      fnbBase += entry.baseAmount;
      fnbGst += entry.gstAmount;
    } else if (entry.category === 'Banquet') {
      banquetBase += entry.baseAmount;
      banquetGst += entry.gstAmount;
    }
  }

  const roomTotal = roomBase + roomGst;
  const fnbTotal = fnbBase + fnbGst;
  const banquetTotal = banquetBase + banquetGst;
  const totalGrossRevenue = roomTotal + fnbTotal + banquetTotal;
  const totalGstLiability = roomGst + fnbGst + banquetGst;
  const netOperatingSurplus = totalGrossRevenue - totalExpenses;

  const occupiedNightlySum = state.rooms
    .filter((r) => r.status === 'occupied' && r.currentGuest)
    .reduce((acc, r) => acc + (r.currentGuest?.nightlyRate ?? 0), 0);

  const adr = occupiedRooms > 0 ? Math.round(occupiedNightlySum / occupiedRooms) : 0;
  const revpar = Math.round(occupiedNightlySum / totalRooms);
  const trevpar = Math.round(totalGrossRevenue / totalRooms);

  let inHouseFolioGross = 0;
  let inHouseAdvances = 0;
  let inHousePendingBalance = 0;
  let kycVerifiedGuests = 0;
  let kycTotalActiveGuests = 0;

  for (const room of state.rooms) {
    if (room.status === 'occupied') {
      const folio = calculateRoomFolioSummary(room);
      inHouseFolioGross += folio.grandTotal;
      inHouseAdvances += folio.advancePaid;
      inHousePendingBalance += folio.pendingBalance;
    }
    if ((room.status === 'occupied' || room.status === 'reserved') && room.currentGuest) {
      kycTotalActiveGuests += 1;
      if (isRoomGuestKycVerified(room)) {
        kycVerifiedGuests += 1;
      }
    }
  }

  const kycCompliancePct =
    kycTotalActiveGuests > 0 ? Math.round((kycVerifiedGuests / kycTotalActiveGuests) * 100) : 100;

  const corporateArOutstanding = state.corporateAccounts.reduce(
    (acc, c) => acc + c.outstandingBalance,
    0
  );
  const corporateAccountsActive = state.corporateAccounts.filter(
    (c) => c.status === 'Active'
  ).length;

  const activeVault = kycVaultRecords.filter((r) => r.status === 'verified');
  const frroFiledCount = activeVault.filter((r) => r.frroStatus === 'filed').length;
  const frroPendingCount = activeVault.filter((r) => r.frroStatus === 'ready_to_file').length;

  const openMaintenanceCount = state.maintenanceTickets.filter(
    (t) => t.status !== 'Resolved'
  ).length;
  const lowStockCount = state.inventory.filter((i) => i.stock <= i.reorderLevel).length;
  const activeConciergeCount = state.conciergeRequests.filter(
    (c) => c.status !== 'Completed'
  ).length;

  const tape = buildTapeChartGrid(state.rooms, state.roomCategories, state.businessDate, 7);

  return {
    businessDate: state.businessDate,
    generatedAt: new Date().toISOString(),
    totalRooms: state.rooms.length,
    occupiedRooms,
    reservedRooms,
    vacantCleanRooms,
    dirtyRooms,
    oooRooms,
    occupancyPct,
    adr,
    revpar,
    trevpar,
    roomBase,
    roomGst,
    roomTotal,
    fnbBase,
    fnbGst,
    fnbTotal,
    banquetBase,
    banquetGst,
    banquetTotal,
    totalGrossRevenue,
    totalGstLiability,
    totalExpenses,
    netOperatingSurplus,
    inHouseFolioGross,
    inHouseAdvances,
    inHousePendingBalance,
    corporateArOutstanding,
    corporateAccountsActive,
    invoicesIssuedCount: state.issuedInvoices.length,
    settledPosOrdersCount: state.settledOrders.length,
    cashierShiftsClosedCount: state.cashierShifts.length,
    kycVerifiedGuests,
    kycTotalActiveGuests,
    kycCompliancePct,
    kycVaultSealedCount: activeVault.length,
    frroFiledCount,
    frroPendingCount,
    openMaintenanceCount,
    lowStockCount,
    activeConciergeCount,
    sevenDayForecast: tape.dayMetrics,
  };
}

function csvEscape(value: string | number): string {
  const s = String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates an RFC-4180 compliant Executive Flash Report CSV for Excel / Tally / GM handover.
 */
export function generateExecutiveFlashCsv(
  report: ExecutiveFlashReport,
  propertyName: string,
  gstin: string
): string {
  const lines: (string | number)[][] = [
    ['Section', 'Metric', 'Value', 'Notes'],
    ['Property', 'Hotel Name', propertyName, `GSTIN: ${gstin}`],
    ['Property', 'Business Date', report.businessDate, 'Executive Daily Flash Report'],
    ['Room KPIs', 'Total Inventory', report.totalRooms, `${report.vacantCleanRooms} Clean / ${report.dirtyRooms} Dirty / ${report.oooRooms} OOO`],
    ['Room KPIs', 'Occupied Rooms', report.occupiedRooms, `${report.reservedRooms} Reserved`],
    ['Room KPIs', 'Occupancy %', `${report.occupancyPct}%`, ''],
    ['Room KPIs', 'ADR (INR)', report.adr, 'Average Daily Rate'],
    ['Room KPIs', 'RevPAR (INR)', report.revpar, 'Revenue Per Available Room'],
    ['Room KPIs', 'TRevPAR (INR)', report.trevpar, 'Total Revenue Per Available Room'],
    ['Revenue Mix', 'Room Revenue Gross (INR)', report.roomTotal, `Net ${report.roomBase} + GST ${report.roomGst}`],
    ['Revenue Mix', 'F&B POS Revenue Gross (INR)', report.fnbTotal, `Net ${report.fnbBase} + GST ${report.fnbGst}`],
    ['Revenue Mix', 'Banquet Revenue Gross (INR)', report.banquetTotal, `Net ${report.banquetBase} + GST ${report.banquetGst}`],
    ['Revenue Mix', 'Total Gross Revenue (INR)', report.totalGrossRevenue, `Total GST Liability: ${report.totalGstLiability}`],
    ['Financials', 'Operating Expenses (INR)', report.totalExpenses, ''],
    ['Financials', 'Net Operating Surplus (INR)', report.netOperatingSurplus, ''],
    ['Receivables', 'In-House Folio Pending (INR)', report.inHousePendingBalance, `Gross ${report.inHouseFolioGross} - Advances ${report.inHouseAdvances}`],
    ['Receivables', 'Corporate AR Outstanding (INR)', report.corporateArOutstanding, `${report.corporateAccountsActive} Active Accounts`],
    ['Compliance', 'Guest KYC Compliance %', `${report.kycCompliancePct}%`, `${report.kycVerifiedGuests}/${report.kycTotalActiveGuests} Verified · ${report.kycVaultSealedCount} Encrypted Vault Records`],
    ['Compliance', 'FRRO Form-C Status', `${report.frroFiledCount} Filed / ${report.frroPendingCount} Pending`, 'Bureau of Immigration International Guests'],
    ['', '', '', ''],
    ['7-Day Forecast', 'Date', 'Occupancy %', 'Projected Room Revenue (INR) / Arrivals / Departures'],
    ...report.sevenDayForecast.map((d) => [
      '7-Day Forecast',
      `${d.date} (${d.dayShort})`,
      `${d.occupancyPct}%`,
      `INR ${d.projectedRoomRevenue} | Arr: ${d.arrivalsCount} | Dep: ${d.departuresCount}`,
    ]),
  ];

  return lines.map((row) => row.map(csvEscape).join(',')).join('\n');
}
