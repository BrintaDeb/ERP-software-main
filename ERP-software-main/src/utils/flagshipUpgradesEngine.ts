/**
 * Pure domain engines for HotelOS Enterprise Flagship Upgrades:
 * - #2 KDS Kitchen Station Routing & SLA Prep Timers
 * - #4 GST E-Invoice (NIC IRN / QR Payload) & TallyPrime XML Exporter
 * - #5 Dynamic Revenue & Smart Pricing Engine + Direct Promo Calculator
 * - #7 Multi-Branch Chain Rollup & Tamper-Proof Hash-Chained Audit Trail
 * - #12 Developer Vault Portfolio Health, Renewal Countdown & Module Revenue Analytics
 */

export type KitchenStation = 'Main Kitchen' | 'Tandoor' | 'Bar' | 'Bakery';

export interface KdsSlaEvaluation {
  station: KitchenStation;
  elapsedMinutes: number;
  slaStatus: 'on_time' | 'warning' | 'overdue';
  targetMinutes: number;
}

const STATION_KEYWORDS: Record<KitchenStation, string[]> = {
  Bar: ['cocktail', 'mocktail', 'whisky', 'wine', 'beer', 'mojito', 'gin', 'vodka', 'soda', 'cooler', 'juice', 'lassi', 'shake', 'tea', 'coffee', 'espresso', 'latte', 'chai', 'beverage', 'drink'],
  Tandoor: ['tandoor', 'tikka', 'kebab', 'kabab', 'naan', 'roti', 'kulcha', 'paratha', 'seekh', 'malai', 'paneer tikka', 'butter chicken'],
  Bakery: ['cake', 'pastry', 'brownie', 'tiramisu', 'cheesecake', 'gulab', 'jamun', 'rasmalai', 'halwa', 'ice cream', 'dessert', 'croissant', 'muffin', 'bread', 'tart', 'pudding'],
  'Main Kitchen': [],
};

function matchesKeyword(haystack: string, kw: string): boolean {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(haystack);
}

export function inferKitchenStation(itemName: string, category?: string): KitchenStation {
  const haystack = `${itemName} ${category || ''}`.toLowerCase();
  if (STATION_KEYWORDS.Bar.some((kw) => matchesKeyword(haystack, kw))) return 'Bar';
  if (STATION_KEYWORDS.Tandoor.some((kw) => matchesKeyword(haystack, kw))) return 'Tandoor';
  if (STATION_KEYWORDS.Bakery.some((kw) => matchesKeyword(haystack, kw))) return 'Bakery';
  return 'Main Kitchen';
}

export function evaluateKdsTicketSla(
  createdAt: string | number,
  station: KitchenStation,
  nowMs: number = Date.now()
): KdsSlaEvaluation {
  const targetByStation: Record<KitchenStation, number> = {
    Bar: 8,
    Bakery: 10,
    Tandoor: 16,
    'Main Kitchen': 18,
  };
  const targetMinutes = targetByStation[station];
  const createdMs = typeof createdAt === 'number' ? createdAt : Date.parse(createdAt);
  const elapsedMinutes = Number.isFinite(createdMs)
    ? Math.max(0, Math.round((nowMs - createdMs) / 60000))
    : 5;

  const slaStatus: KdsSlaEvaluation['slaStatus'] =
    elapsedMinutes > targetMinutes
      ? 'overdue'
      : elapsedMinutes >= Math.round(targetMinutes * 0.7)
        ? 'warning'
        : 'on_time';

  return { station, elapsedMinutes, slaStatus, targetMinutes };
}

// ---------------------------------------------------------------------------
// #4 GST E-Invoice (NIC IRN / QR) & TallyPrime XML Builder
// ---------------------------------------------------------------------------
export interface GstEInvoiceInput {
  invoiceNo: string;
  invoiceDate: string; // YYYY-MM-DD
  sellerGstin: string;
  sellerLegalName: string;
  buyerName: string;
  buyerGstin?: string;
  hsnSacCode: '996311' | '996331' | '996334';
  taxableValueInr: number;
  gstRatePct: number;
  isInterstate?: boolean;
}

export interface GstEInvoicePayload {
  irn: string;
  ackNo: string;
  ackDate: string;
  hsnSacCode: string;
  taxableValueInr: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  totalInvoiceInr: number;
  qrPayloadString: string;
}

function deterministicHex64(seed: string): string {
  // Deterministic 64-hex NIC-style IRN fingerprint (pure JS, browser + node safe)
  let h1 = 0xdeadbeef ^ seed.length;
  let h2 = 0x41c6ce57 ^ seed.length;
  let h3 = 0x9e3779b9;
  let h4 = 0x85ebca6b;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ (ch + i), 2246822519);
    h4 = Math.imul(h4 ^ (ch * 7), 3266489917);
  }
  const parts = [h1, h2, h3, h4, h1 ^ h3, h2 ^ h4, (h1 + h2) | 0, (h3 + h4) | 0];
  return parts.map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}

export function buildGstEInvoice(input: GstEInvoiceInput): GstEInvoicePayload {
  const taxable = Math.max(0, Math.round(input.taxableValueInr));
  const totalTax = Math.round((taxable * input.gstRatePct) / 100);
  const igstInr = input.isInterstate ? totalTax : 0;
  const cgstInr = input.isInterstate ? 0 : Math.floor(totalTax / 2);
  const sgstInr = input.isInterstate ? 0 : totalTax - cgstInr;
  const totalInvoiceInr = taxable + totalTax;

  const seed = `${input.sellerGstin}|${input.invoiceNo}|${input.invoiceDate}|${totalInvoiceInr}`;
  const irn = deterministicHex64(seed);
  const ackDigits = parseInt(irn.slice(0, 10), 16).toString().slice(0, 12).padStart(12, '1');
  const ackNo = `1126${ackDigits}`;
  const ackDate = `${input.invoiceDate} 23:59:00`;

  const qrPayloadString = JSON.stringify({
    SellerGstin: input.sellerGstin,
    BuyerGstin: input.buyerGstin || 'URP',
    DocNo: input.invoiceNo,
    DocTyp: 'INV',
    DocDt: input.invoiceDate,
    TotInvVal: totalInvoiceInr,
    MainHsnCode: input.hsnSacCode,
    Irn: irn,
    IrnDt: ackDate,
  });

  return {
    irn,
    ackNo,
    ackDate,
    hsnSacCode: input.hsnSacCode,
    taxableValueInr: taxable,
    cgstInr,
    sgstInr,
    igstInr,
    totalInvoiceInr,
    qrPayloadString,
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildTallySalesVoucherXml(
  companyName: string,
  vouchers: Array<{
    invoiceNo: string;
    dateYyyyMmDd: string;
    partyName: string;
    ledgerName: string;
    taxableInr: number;
    cgstInr: number;
    sgstInr: number;
    igstInr: number;
    irn?: string;
  }>
): string {
  const tallyDate = (d: string) => d.replace(/-/g, '');
  const voucherXml = vouchers
    .map((v) => {
      const total = v.taxableInr + v.cgstInr + v.sgstInr + v.igstInr;
      return `      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="Sales" ACTION="Create">
          <DATE>${tallyDate(v.dateYyyyMmDd)}</DATE>
          <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
          <VOUCHERNUMBER>${escapeXml(v.invoiceNo)}</VOUCHERNUMBER>
          <PARTYLEDGERNAME>${escapeXml(v.partyName)}</PARTYLEDGERNAME>
          <NARRATION>${escapeXml(v.irn ? `IRN: ${v.irn}` : `HotelOS Auto-Posted Invoice ${v.invoiceNo}`)}</NARRATION>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${escapeXml(v.partyName)}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-${total.toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${escapeXml(v.ledgerName)}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${v.taxableInr.toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>${
            v.cgstInr > 0
              ? `
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Output CGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${v.cgstInr.toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Output SGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${v.sgstInr.toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`
              : ''
          }${
            v.igstInr > 0
              ? `
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Output IGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${v.igstInr.toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`
              : ''
          }
        </VOUCHER>
      </TALLYMESSAGE>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
${voucherXml}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

// ---------------------------------------------------------------------------
// #5 Dynamic Revenue & Smart Pricing Engine
// ---------------------------------------------------------------------------
export interface DynamicRateRuleConfig {
  weekendSurgeEnabled: boolean;
  weekendSurgePct: number; // e.g., 15
  weddingSeasonEnabled: boolean;
  weddingSeasonPct: number; // e.g., 22
  lastMinuteDiscountEnabled: boolean;
}

export interface DynamicRateSuggestion {
  categoryId: string;
  categoryName: string;
  currentRateInr: number;
  suggestedRateInr: number;
  deltaPct: number;
  demandBand: 'Low Demand' | 'Balanced' | 'High Demand' | 'Peak Surge';
  rationale: string;
  projectedExtraRevInr: number;
}

export function computeDynamicRateSuggestions(
  categories: Array<{ id: string; name: string; baseRate: number }>,
  occupancyPct: number,
  availableRoomsCount: number,
  rules: DynamicRateRuleConfig
): DynamicRateSuggestion[] {
  let baseMultiplier = 1.0;
  let demandBand: DynamicRateSuggestion['demandBand'] = 'Balanced';
  const reasons: string[] = [];

  if (occupancyPct >= 82) {
    baseMultiplier += 0.22;
    demandBand = 'Peak Surge';
    reasons.push(`Occupancy at ${occupancyPct}% (+22% peak yield)`);
  } else if (occupancyPct >= 65) {
    baseMultiplier += 0.12;
    demandBand = 'High Demand';
    reasons.push(`Occupancy at ${occupancyPct}% (+12% high-demand lift)`);
  } else if (occupancyPct <= 35 && rules.lastMinuteDiscountEnabled) {
    baseMultiplier -= 0.08;
    demandBand = 'Low Demand';
    reasons.push(`Occupancy at ${occupancyPct}% (-8% fill-rate incentive)`);
  } else {
    reasons.push(`Steady occupancy (${occupancyPct}%)`);
  }

  if (rules.weekendSurgeEnabled) {
    baseMultiplier += rules.weekendSurgePct / 100;
    reasons.push(`Weekend +${rules.weekendSurgePct}%`);
  }
  if (rules.weddingSeasonEnabled) {
    baseMultiplier += rules.weddingSeasonPct / 100;
    reasons.push(`Wedding Muhurat +${rules.weddingSeasonPct}%`);
  }

  const clampedMult = Math.max(0.75, Math.min(1.65, baseMultiplier));
  const roomsPerCat = Math.max(1, Math.round(availableRoomsCount / Math.max(1, categories.length)));

  return categories.map((cat) => {
    const suggestedRateInr = Math.round((cat.baseRate * clampedMult) / 50) * 50;
    const deltaPct = Math.round(((suggestedRateInr - cat.baseRate) / Math.max(1, cat.baseRate)) * 100);
    const projectedExtraRevInr = Math.max(0, (suggestedRateInr - cat.baseRate) * roomsPerCat);

    return {
      categoryId: cat.id,
      categoryName: cat.name,
      currentRateInr: cat.baseRate,
      suggestedRateInr,
      deltaPct,
      demandBand,
      rationale: reasons.join(' · '),
      projectedExtraRevInr,
    };
  });
}

export function evaluateDirectPromoSavings(
  bookingValueInr: number,
  promoDiscountPct: number,
  otaCommissionPct: number = 18
): {
  directGuestPaysInr: number;
  hotelNetDirectInr: number;
  hotelNetOtaInr: number;
  netSavingsInr: number;
} {
  const safeVal = Math.max(0, Math.round(bookingValueInr));
  const discount = Math.round((safeVal * Math.max(0, Math.min(40, promoDiscountPct))) / 100);
  const directGuestPaysInr = safeVal - discount;
  const hotelNetDirectInr = directGuestPaysInr;
  const hotelNetOtaInr = safeVal - Math.round((safeVal * otaCommissionPct) / 100);
  return {
    directGuestPaysInr,
    hotelNetDirectInr,
    hotelNetOtaInr,
    netSavingsInr: hotelNetDirectInr - hotelNetOtaInr,
  };
}

// ---------------------------------------------------------------------------
// #7 Tamper-Proof Audit Trail Chain Verifier & Chain Rollup
// ---------------------------------------------------------------------------
export interface AuditTrailEntry {
  id: string;
  timestamp: string;
  hotelId: string;
  actorName: string;
  actorRole: string;
  staffBadgeId: string;
  category: 'Discount' | 'Void' | 'Refund' | 'Credential' | 'ModuleUnlock' | 'NightAudit';
  actionSummary: string;
  amountInr?: number;
  prevHash: string;
  entryHash: string;
}

export function computeAuditEntryHash(
  entry: Omit<AuditTrailEntry, 'entryHash'>
): string {
  const canonical = [
    entry.id,
    entry.timestamp,
    entry.hotelId,
    entry.actorName,
    entry.staffBadgeId,
    entry.category,
    entry.actionSummary,
    String(entry.amountInr ?? 0),
    entry.prevHash,
  ].join('|');
  return deterministicHex64(canonical).slice(0, 24);
}

export function verifyAuditChain(entries: AuditTrailEntry[]): {
  valid: boolean;
  checkedCount: number;
  brokenEntryId: string | null;
} {
  // Expect entries ordered oldest -> newest when verifying chain
  const chronological = [...entries].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  for (let i = 0; i < chronological.length; i++) {
    const curr = chronological[i];
    const expectedHash = computeAuditEntryHash({
      id: curr.id,
      timestamp: curr.timestamp,
      hotelId: curr.hotelId,
      actorName: curr.actorName,
      actorRole: curr.actorRole,
      staffBadgeId: curr.staffBadgeId,
      category: curr.category,
      actionSummary: curr.actionSummary,
      amountInr: curr.amountInr,
      prevHash: curr.prevHash,
    });
    if (curr.entryHash !== expectedHash) {
      return { valid: false, checkedCount: i + 1, brokenEntryId: curr.id };
    }
    if (i > 0 && curr.prevHash !== chronological[i - 1].entryHash) {
      return { valid: false, checkedCount: i + 1, brokenEntryId: curr.id };
    }
  }
  return { valid: true, checkedCount: chronological.length, brokenEntryId: null };
}

// ---------------------------------------------------------------------------
// #12 Developer Vault Portfolio Health & Renewal Countdown
// ---------------------------------------------------------------------------
export interface TenantHealthInsight {
  tenantId: string;
  healthScore: number; // 0-100
  healthGrade: 'Healthy' | 'Watch' | 'At Risk';
  daysToRenewal: number;
  adoptionPct: number;
  syncStatus: 'Live Sync' | 'Delayed' | 'Paused';
}

export function evaluateTenantPortfolioHealth(
  tenant: {
    id: string;
    status: string;
    renewalDate: string;
    unlockedFeatureCount?: number;
    totalFeatureCount?: number;
    mau: number;
    storageGb: number;
  },
  todayIso: string = new Date().toISOString().slice(0, 10)
): TenantHealthInsight {
  const unlocked = Math.max(1, tenant.unlockedFeatureCount ?? 1);
  const total = Math.max(1, tenant.totalFeatureCount ?? 16);
  const adoptionPct = Math.round((unlocked / total) * 100);

  const renewalMs = Date.parse(tenant.renewalDate);
  const todayMs = Date.parse(todayIso);
  const daysToRenewal =
    Number.isFinite(renewalMs) && Number.isFinite(todayMs)
      ? Math.round((renewalMs - todayMs) / 86_400_000)
      : 180;

  let score = 68;
  if (tenant.status === 'Active') score += 16;
  else if (tenant.status === 'Trial') score += 6;
  else if (tenant.status === 'Past Due') score -= 24;
  else if (tenant.status === 'Suspended') score -= 45;

  if (tenant.mau >= 500) score += 8;
  if (adoptionPct >= 25) score += 8;
  if (daysToRenewal < 15 && daysToRenewal >= 0) score -= 8;
  if (daysToRenewal < 0) score -= 18;

  const healthScore = Math.max(10, Math.min(100, score));
  const healthGrade: TenantHealthInsight['healthGrade'] =
    healthScore >= 75 ? 'Healthy' : healthScore >= 50 ? 'Watch' : 'At Risk';
  const syncStatus: TenantHealthInsight['syncStatus'] =
    tenant.status === 'Suspended'
      ? 'Paused'
      : tenant.status === 'Past Due'
        ? 'Delayed'
        : 'Live Sync';

  return {
    tenantId: tenant.id,
    healthScore,
    healthGrade,
    daysToRenewal,
    adoptionPct,
    syncStatus,
  };
}
