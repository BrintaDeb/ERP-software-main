import {
  AurestaState,
  ConciergeRequest,
  HousekeepingRecord,
  InventoryDepartment,
  InventoryItem,
  KOTTicket,
  PurchaseOrder,
  PurchaseOrderItem,
  RoomCategory,
} from '../types/hotel';
import { advanceBusinessDate } from './hotelLogic';

export interface LowStockReplenishmentItem {
  item: InventoryItem;
  orderQty: number;
  estimatedSubtotal: number;
  vendorId: string;
  vendorName: string;
}

export interface DynamicYieldRecommendation {
  occupancyPct: number;
  suggestedDeltaPct: number;
  band: 'high_demand' | 'balanced' | 'low_demand';
  label: string;
  rationale: string;
}

export interface OperationalPrecisionReport {
  pendingDirtyRoomNumbers: string[];
  lowStockNeedingPo: LowStockReplenishmentItem[];
  readyRoomKotsToPost: KOTTicket[];
  unbilledRoomKotValue: number;
  newConciergeRequests: ConciergeRequest[];
  dynamicYield: DynamicYieldRecommendation;
  totalFolioLinesChecked: number;
  folioDiscrepancies: number;
  totalAutomatedActionsPending: number;
  precisionScorePct: number;
}

export interface AutomationExecutionSummary {
  housekeepingDispatched: number;
  purchaseOrdersRaised: number;
  roomKotsPosted: number;
  roomKotsAmountPosted: number;
  conciergeDispatched: number;
  totalActionsExecuted: number;
  summaryLine: string;
}

const DEFAULT_HK_ATTENDANTS = [
  'Sujit Tripura',
  'Mousumi Das',
  'Biplab Deb',
  'Rina Chakma',
];

/**
 * Selects the housekeeping attendant with the lowest active workload (Dirty + In Progress).
 */
export function pickBalancedAttendant(
  housekeeping: HousekeepingRecord[],
  candidates: string[] = DEFAULT_HK_ATTENDANTS
): string {
  const pool = candidates.length > 0 ? candidates : DEFAULT_HK_ATTENDANTS;
  const counts = new Map<string, number>();
  for (const name of pool) counts.set(name, 0);

  for (const rec of housekeeping) {
    if (rec.cleanState === 'Dirty' || rec.cleanState === 'In Progress') {
      const current = counts.get(rec.attendant);
      if (current !== undefined) {
        counts.set(rec.attendant, current + 1);
      }
    }
  }

  let best = pool[0];
  let bestCount = Number.POSITIVE_INFINITY;
  for (const name of pool) {
    const c = counts.get(name) ?? 0;
    if (c < bestCount) {
      bestCount = c;
      best = name;
    }
  }
  return best;
}

/**
 * Computes occupancy-based Best Available Rate (BAR) yield recommendation.
 */
export function computeDynamicYieldRecommendation(
  occupiedRooms: number,
  totalRooms: number
): DynamicYieldRecommendation {
  const safeTotal = Math.max(1, totalRooms);
  const occupancyPct = Math.round((Math.max(0, occupiedRooms) / safeTotal) * 100);

  if (occupancyPct >= 75) {
    return {
      occupancyPct,
      suggestedDeltaPct: 10,
      band: 'high_demand',
      label: '+10% High-Demand Yield Surge',
      rationale: `Occupancy is ${occupancyPct}% (>= 75%). Raising BAR by +10% maximizes RevPAR on remaining inventory.`,
    };
  }
  if (occupancyPct <= 35) {
    return {
      occupancyPct,
      suggestedDeltaPct: -8,
      band: 'low_demand',
      label: '-8% Occupancy Booster Rate',
      rationale: `Occupancy is ${occupancyPct}% (<= 35%). Lowering BAR by 8% accelerates walk-in and OTA pickup.`,
    };
  }
  return {
    occupancyPct,
    suggestedDeltaPct: 0,
    band: 'balanced',
    label: '0% Optimal Rate Parity',
    rationale: `Occupancy is ${occupancyPct}% (36%–74%). Current tariffs sit in the optimal ADR/RevPAR sweet spot.`,
  };
}

/**
 * Applies a percentage BAR multiplier cleanly rounded to the nearest INR 50.
 */
export function applyDynamicYieldMultiplier(
  categories: RoomCategory[],
  deltaPct: number
): RoomCategory[] {
  if (!Number.isFinite(deltaPct) || deltaPct === 0) return categories;
  const clampedDelta = Math.max(-25, Math.min(35, deltaPct));
  const factor = 1 + clampedDelta / 100;
  return categories.map((cat) => {
    const raw = cat.tariff * factor;
    const rounded = Math.max(1500, Math.round(raw / 50) * 50);
    return {
      ...cat,
      tariff: rounded,
    };
  });
}

function getDepartmentGstRate(dept: InventoryDepartment): number {
  if (dept === 'Kitchen') return 5;
  if (dept === 'Housekeeping') return 12;
  return 18;
}

/**
 * Identifies low-stock SKUs without an already open Draft/Approved Purchase Order.
 */
export function findLowStockReplenishments(
  state: Pick<AurestaState, 'inventory' | 'vendors' | 'purchaseOrders'>
): LowStockReplenishmentItem[] {
  const openPoItemIds = new Set<string>();
  for (const po of state.purchaseOrders) {
    if (po.status === 'Draft' || po.status === 'Approved') {
      for (const item of po.items) {
        openPoItemIds.add(item.inventoryItemId);
      }
    }
  }

  const results: LowStockReplenishmentItem[] = [];
  for (const item of state.inventory) {
    if (item.stock <= item.reorderLevel && !openPoItemIds.has(item.id)) {
      const targetStock = Math.max(item.reorderLevel * 2, item.reorderLevel + 5);
      const orderQty = Math.max(1, targetStock - item.stock);
      const vendor =
        state.vendors.find((v) => v.id === item.vendorId) ??
        state.vendors.find((v) => v.category === item.department) ??
        state.vendors[0];

      results.push({
        item,
        orderQty,
        estimatedSubtotal: Math.round(orderQty * item.unitCost),
        vendorId: vendor?.id ?? 'vnd-default',
        vendorName: vendor?.name ?? 'Approved Local Supplier',
      });
    }
  }
  return results;
}

/**
 * Groups low-stock SKUs by vendor into GST-accurate, Approved Purchase Orders ready for GRN.
 */
export function buildAutoReplenishmentPOs(
  state: Pick<AurestaState, 'inventory' | 'vendors' | 'purchaseOrders' | 'businessDate'>,
  timestampMs: number = Date.now()
): PurchaseOrder[] {
  const replenishments = findLowStockReplenishments(state);
  if (replenishments.length === 0) return [];

  const grouped = new Map<
    string,
    {
      vendorId: string;
      vendorName: string;
      department: InventoryDepartment;
      items: PurchaseOrderItem[];
    }
  >();

  for (const entry of replenishments) {
    const key = `${entry.vendorId}::${entry.item.department}`;
    const existing = grouped.get(key) ?? {
      vendorId: entry.vendorId,
      vendorName: entry.vendorName,
      department: entry.item.department,
      items: [],
    };
    existing.items.push({
      inventoryItemId: entry.item.id,
      itemName: entry.item.name,
      quantity: entry.orderQty,
      unit: entry.item.unit,
      unitCost: entry.item.unitCost,
      total: entry.estimatedSubtotal,
    });
    grouped.set(key, existing);
  }

  const baseSeq = state.purchaseOrders.length + 101;
  const expectedDate = advanceBusinessDate(state.businessDate, 2);
  const pos: PurchaseOrder[] = [];
  let idx = 0;

  for (const group of grouped.values()) {
    idx += 1;
    const subtotal = group.items.reduce((acc, it) => acc + it.total, 0);
    const gstRate = getDepartmentGstRate(group.department);
    const gstAmount = Math.round((subtotal * gstRate) / 100);
    pos.push({
      id: `po-auto-${timestampMs}-${idx}`,
      poNumber: `PO-AUTO-${baseSeq + idx}`,
      vendorId: group.vendorId,
      vendorName: group.vendorName,
      department: group.department,
      createdAt: state.businessDate,
      expectedDate,
      items: group.items,
      subtotal,
      gstAmount,
      grandTotal: subtotal + gstAmount,
      status: 'Approved',
    });
  }

  return pos;
}

/**
 * Runs a complete precision audit of live hotel ERP state to surface exact pending automations.
 */
export function analyzeOperationalPrecision(state: AurestaState): OperationalPrecisionReport {
  const hkMap = new Map(state.housekeeping.map((h) => [h.roomNumber, h]));

  // 1. Dirty rooms needing active HK dispatch
  const pendingDirtyRoomNumbers = state.rooms
    .filter((room) => {
      const hk = hkMap.get(room.number);
      return (
        room.status === 'housekeeping' &&
        (!hk || hk.cleanState === 'Dirty')
      );
    })
    .map((r) => r.number);

  // 2. Low-stock items without an active PO
  const lowStockNeedingPo = findLowStockReplenishments(state);

  // 3. Ready/Served Room Service or Room QR KOTs waiting to be auto-posted to Room Folio
  const occupiedRoomNumbers = new Set(
    state.rooms.filter((r) => r.status === 'occupied' && r.currentGuest).map((r) => r.number)
  );
  const readyRoomKotsToPost = state.kots.filter(
    (k) =>
      k.targetType === 'room' &&
      !k.settled &&
      (k.status === 'ready' || k.status === 'served') &&
      occupiedRoomNumbers.has(k.targetId)
  );
  const unbilledRoomKotValue = readyRoomKotsToPost.reduce((sum, k) => sum + k.total, 0);

  // 4. Unassigned 'New' QR Concierge requests
  const newConciergeRequests = state.conciergeRequests.filter((req) => req.status === 'New');

  // 5. Dynamic yield recommendation
  const occupiedCount = state.rooms.filter((r) => r.status === 'occupied').length;
  const dynamicYield = computeDynamicYieldRecommendation(occupiedCount, state.rooms.length);

  // 6. Folio GST & arithmetic integrity check across all occupied rooms
  let totalFolioLinesChecked = 0;
  let folioDiscrepancies = 0;
  for (const room of state.rooms) {
    if (room.currentGuest && Array.isArray(room.folioCharges)) {
      for (const charge of room.folioCharges) {
        totalFolioLinesChecked += 1;
        const expectedTotal = Math.round(charge.amount + charge.gstAmount);
        if (Math.abs(charge.total - expectedTotal) > 1) {
          folioDiscrepancies += 1;
        }
      }
    }
  }

  const totalAutomatedActionsPending =
    pendingDirtyRoomNumbers.length +
    lowStockNeedingPo.length +
    readyRoomKotsToPost.length +
    newConciergeRequests.length;

  // Precision score: starts at 100%, deducts exact weighted points for pending leakage/discrepancies
  const penalty =
    pendingDirtyRoomNumbers.length * 4 +
    lowStockNeedingPo.length * 4 +
    readyRoomKotsToPost.length * 6 +
    newConciergeRequests.length * 5 +
    folioDiscrepancies * 10;
  const precisionScorePct = Math.max(40, Math.min(100, 100 - penalty));

  return {
    pendingDirtyRoomNumbers,
    lowStockNeedingPo,
    readyRoomKotsToPost,
    unbilledRoomKotValue,
    newConciergeRequests,
    dynamicYield,
    totalFolioLinesChecked,
    folioDiscrepancies,
    totalAutomatedActionsPending,
    precisionScorePct,
  };
}
