import { AurestaState, DiningTable, KOTTicket } from '../types/hotel';
import { calculateAdrAndRevpar, getRoomGstRate } from './hotelLogic';

export interface NightAuditRoomLine {
  roomNumber: string;
  roomCategory: string;
  guestName: string;
  mealPlan: string;
  nightlyRate: number;
  gstRate: number;
  gstAmount: number;
  totalWithGst: number;
}

export interface NightAuditPosLine {
  kotId: string;
  kotNumber: string;
  targetLabel: string;
  targetType: 'table' | 'room';
  targetId: string;
  outlet: string;
  subtotal: number;
  discountAmount: number;
  gstAmount: number;
  total: number;
  settled: boolean;
  settlementMethod?: string;
}

export interface NightAuditTaxBreakdown {
  slab5Base: number;
  slab5Gst: number;
  slab12Base: number;
  slab12Gst: number;
  slab18Base: number;
  slab18Gst: number;
  totalTaxableBase: number;
  totalOutputGst: number;
  cgstHalf: number;
  sgstHalf: number;
}

export interface NightAuditChecklistStep {
  id: 'rooms' | 'pos' | 'arrivals' | 'taxes';
  stepNumber: number;
  title: string;
  plainSummary: string;
  status: 'ready' | 'attention';
  badgeText: string;
}

export interface DailyNightAuditSummary {
  businessDate: string;
  occupiedCount: number;
  totalRooms: number;
  occupancyPct: number;
  adr: number;
  revpar: number;
  pendingArrivalsCount: number;
  dirtyRoomsCount: number;

  roomLines: NightAuditRoomLine[];
  roomBaseTotal: number;
  roomGstTotal: number;
  roomGrossTotal: number;

  posLines: NightAuditPosLine[];
  settledPosCount: number;
  openPosCount: number;
  posBaseTotal: number;
  posGstTotal: number;
  posGrossTotal: number;
  openPosBaseTotal: number;
  openPosGstTotal: number;
  openPosGrossTotal: number;

  banquetCount: number;
  banquetBaseTotal: number;
  banquetGstTotal: number;
  banquetGrossTotal: number;

  taxes: NightAuditTaxBreakdown;

  grandPreTaxRevenue: number;
  grandTotalGst: number;
  grandTotalCloseout: number;

  checklist: NightAuditChecklistStep[];
}

/**
 * Pure deterministic calculator for the Daily Night Audit Summary tab shared by
 * both Front Office PMS and Finance modules. Automatically rolls up Room Revenue,
 * POS & Room Service Sales, Banquet Events, and Indian GST (5% / 12% / 18% & CGST/SGST).
 */
export function buildDailyNightAuditSummary(
  state: Pick<
    AurestaState,
    'businessDate' | 'rooms' | 'roomCategories' | 'kots' | 'banquetEvents' | 'propertyConfig'
  >,
  includeOpenPosInCloseout = true
): DailyNightAuditSummary {
  const threshold = state.propertyConfig.roomGstThreshold ?? 7500;
  const { adr, revpar } = calculateAdrAndRevpar(state.rooms);
  const categoryMap = new Map(state.roomCategories.map((c) => [c.id, c]));

  const occupiedRooms = state.rooms.filter((r) => r.status === 'occupied' && r.currentGuest);
  const pendingArrivalsCount = state.rooms.filter((r) => r.status === 'reserved').length;
  const dirtyRoomsCount = state.rooms.filter((r) => r.status === 'housekeeping').length;
  const occupancyPct =
    state.rooms.length > 0 ? Math.round((occupiedRooms.length / state.rooms.length) * 100) : 0;

  let slab5Base = 0;
  let slab5Gst = 0;
  let slab12Base = 0;
  let slab12Gst = 0;
  let slab18Base = 0;
  let slab18Gst = 0;

  // 1. Room Revenue Auto-Posting Breakdown
  const roomLines: NightAuditRoomLine[] = occupiedRooms.map((room) => {
    const category = categoryMap.get(room.categoryId);
    const rate = Math.max(
      0,
      Math.round(room.currentGuest?.nightlyRate ?? category?.tariff ?? 0)
    );
    const gstRate = getRoomGstRate(rate, threshold);
    const gstAmount = Math.round((rate * gstRate) / 100);
    if (gstRate >= 18) {
      slab18Base += rate;
      slab18Gst += gstAmount;
    } else {
      slab12Base += rate;
      slab12Gst += gstAmount;
    }
    return {
      roomNumber: room.number,
      roomCategory: category?.name ?? room.categoryId,
      guestName: room.currentGuest?.guestName ?? 'In-House Guest',
      mealPlan: room.currentGuest?.mealPlan ?? 'EP',
      nightlyRate: rate,
      gstRate,
      gstAmount,
      totalWithGst: rate + gstAmount,
    };
  });

  const roomBaseTotal = roomLines.reduce((sum, l) => sum + l.nightlyRate, 0);
  const roomGstTotal = roomLines.reduce((sum, l) => sum + l.gstAmount, 0);
  const roomGrossTotal = roomBaseTotal + roomGstTotal;

  // 2. POS & Restaurant / IRD Sales Breakdown
  const posLines: NightAuditPosLine[] = state.kots.map((kot) => {
    const discountAmount = kot.discountAmount ?? 0;
    const taxableBase = Math.max(0, kot.subtotal - discountAmount);
    return {
      kotId: kot.id,
      kotNumber: kot.kotNumber,
      targetLabel: kot.targetLabel,
      targetType: kot.targetType,
      targetId: kot.targetId,
      outlet: kot.outlet ?? 'Main Dining',
      subtotal: taxableBase,
      discountAmount,
      gstAmount: kot.gstAmount,
      total: kot.total,
      settled: kot.settled,
      settlementMethod: kot.paymentMethod,
    };
  });

  const settledPosLines = posLines.filter((k) => k.settled);
  const openPosLines = posLines.filter((k) => !k.settled);
  const countedPosLines = includeOpenPosInCloseout ? posLines : settledPosLines;

  const posBaseTotal = countedPosLines.reduce((s, k) => s + k.subtotal, 0);
  const posGstTotal = countedPosLines.reduce((s, k) => s + k.gstAmount, 0);
  const posGrossTotal = countedPosLines.reduce((s, k) => s + k.total, 0);

  const openPosBaseTotal = openPosLines.reduce((s, k) => s + k.subtotal, 0);
  const openPosGstTotal = openPosLines.reduce((s, k) => s + k.gstAmount, 0);
  const openPosGrossTotal = openPosLines.reduce((s, k) => s + k.total, 0);

  slab5Base += posBaseTotal;
  slab5Gst += posGstTotal;

  // 3. Banquet Revenue for Active Business Date
  const todaysBanquets = (state.banquetEvents ?? []).filter(
    (b) => (b.status === 'Confirmed' || b.status === 'Completed') && b.date === state.businessDate
  );
  const banquetGrossTotal = todaysBanquets.reduce((s, b) => s + b.totalContractValue, 0);
  const banquetBaseTotal = todaysBanquets.reduce(
    (s, b) => s + Math.round(b.totalContractValue / 1.12),
    0
  );
  const banquetGstTotal = banquetGrossTotal - banquetBaseTotal;

  slab12Base += banquetBaseTotal;
  slab12Gst += banquetGstTotal;

  // 4. Unified GST Computation
  const totalTaxableBase = roomBaseTotal + posBaseTotal + banquetBaseTotal;
  const totalOutputGst = roomGstTotal + posGstTotal + banquetGstTotal;
  const cgstHalf = Math.floor(totalOutputGst / 2);
  const sgstHalf = totalOutputGst - cgstHalf;

  const grandPreTaxRevenue = totalTaxableBase;
  const grandTotalGst = totalOutputGst;
  const grandTotalCloseout = roomGrossTotal + posGrossTotal + banquetGrossTotal;

  // 5. Simple Plain-English 4-Point Checklist
  const checklist: NightAuditChecklistStep[] = [
    {
      id: 'rooms',
      stepNumber: 1,
      title: 'Room Rent & Stay Charges',
      plainSummary:
        occupiedRooms.length > 0
          ? `${occupiedRooms.length} occupied room${occupiedRooms.length === 1 ? '' : 's'} will automatically get tonight's room tariff + GST added to their bill.`
          : 'No rooms are occupied tonight — zero room tariffs to post.',
      status: 'ready',
      badgeText: `${occupiedRooms.length} Occupied`,
    },
    {
      id: 'pos',
      stepNumber: 2,
      title: 'Restaurant & Room Service Sales',
      plainSummary:
        openPosLines.length > 0
          ? includeOpenPosInCloseout
            ? `${openPosLines.length} open food bill${openPosLines.length === 1 ? '' : 's'} will be closed automatically (room orders go to room bill; table bills settle to POS).`
            : `${openPosLines.length} open food bill${openPosLines.length === 1 ? '' : 's'} will stay open for the next shift.`
          : `All ${settledPosLines.length} restaurant bills are already settled and balanced.`,
      status: openPosLines.length > 0 && !includeOpenPosInCloseout ? 'attention' : 'ready',
      badgeText:
        openPosLines.length > 0 ? `${openPosLines.length} Open · ${settledPosLines.length} Paid` : 'All Settled',
    },
    {
      id: 'arrivals',
      stepNumber: 3,
      title: 'Expected Arrivals & Housekeeping',
      plainSummary:
        pendingArrivalsCount > 0 || dirtyRoomsCount > 0
          ? `${pendingArrivalsCount} reserved arrival${pendingArrivalsCount === 1 ? '' : 's'} still pending and ${dirtyRoomsCount} room${dirtyRoomsCount === 1 ? '' : 's'} waiting for cleaning.`
          : 'All expected guests are checked in and rooms are clean.',
      status: pendingArrivalsCount > 0 ? 'attention' : 'ready',
      badgeText: pendingArrivalsCount > 0 ? `${pendingArrivalsCount} Pending` : 'All Clear',
    },
    {
      id: 'taxes',
      stepNumber: 4,
      title: 'Automatic GST Tax Calculation',
      plainSummary: `5% Food GST, 12%/18% Room GST, and 50/50 CGST + SGST split are calculated and balanced automatically.`,
      status: 'ready',
      badgeText: 'Balanced',
    },
  ];

  return {
    businessDate: state.businessDate,
    occupiedCount: occupiedRooms.length,
    totalRooms: state.rooms.length,
    occupancyPct,
    adr,
    revpar,
    pendingArrivalsCount,
    dirtyRoomsCount,
    roomLines,
    roomBaseTotal,
    roomGstTotal,
    roomGrossTotal,
    posLines,
    settledPosCount: settledPosLines.length,
    openPosCount: openPosLines.length,
    posBaseTotal,
    posGstTotal,
    posGrossTotal,
    openPosBaseTotal,
    openPosGstTotal,
    openPosGrossTotal,
    banquetCount: todaysBanquets.length,
    banquetBaseTotal,
    banquetGstTotal,
    banquetGrossTotal,
    taxes: {
      slab5Base,
      slab5Gst,
      slab12Base,
      slab12Gst,
      slab18Base,
      slab18Gst,
      totalTaxableBase,
      totalOutputGst,
      cgstHalf,
      sgstHalf,
    },
    grandPreTaxRevenue,
    grandTotalGst,
    grandTotalCloseout,
    checklist,
  };
}

/**
 * Pure Night Audit closeout transition for open KOTs and Dining Tables.
 * Marks unsettled KOTs as lowercase 'served', sets valid PaymentMethod,
 * and frees restaurant dining tables with cleared activeKotIds.
 */
export function closeoutKotsAndTablesForNightAudit(
  kots: KOTTicket[],
  tables: DiningTable[],
  autoSettleOpenKots: boolean
): { updatedKots: KOTTicket[]; updatedTables: DiningTable[] } {
  if (!autoSettleOpenKots) {
    return { updatedKots: kots, updatedTables: tables };
  }

  const updatedKots: KOTTicket[] = kots.map((k) =>
    k.settled
      ? k
      : {
          ...k,
          status: 'served',
          settled: true,
          paymentMethod: k.targetType === 'room' ? 'Room Folio' : 'Cash',
        }
  );

  const updatedTables: DiningTable[] = tables.map((t) => ({
    ...t,
    status: 'available',
    activeKotIds: [],
  }));

  return { updatedKots, updatedTables };
}
