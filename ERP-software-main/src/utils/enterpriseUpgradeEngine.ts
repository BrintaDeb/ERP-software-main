import {
  AurestaState,
  BanquetEvent,
  CartItem,
  CorporateAccount,
  InventoryItem,
  IssuedTaxInvoice,
  KOTTicket,
  LedgerEntry,
  MealPlan,
  MenuItem,
  OSModule,
  PropertyConfig,
  RatePlanConfig,
  RoomCategory,
} from '../types/hotel';

// ============================================================================
// PILLAR 1: MULTI-PROPERTY CHAIN ROLLUP & RESELLER LICENSING ENGINE
// ============================================================================
export type LicensePlanTier = 'Starter PMS' | 'Pro PMS + POS' | 'Enterprise Full Suite';
export type LicenseStatus = 'Active' | 'Trial' | 'Expiring Soon' | 'Suspended';

export type ModuleFeatureFlagKey =
  | 'pms'
  | 'pos'
  | 'banquet'
  | 'channels'
  | 'inventory'
  | 'finance'
  | 'aiCopilot';

export interface LicensedPropertyTenant {
  id: string;
  licenseCode: string;
  clientName: string;
  city: string;
  totalKeys: number;
  occupiedKeys: number;
  adr: number;
  monthlyRevenue: number;
  monthlyGst: number;
  planTier: LicensePlanTier;
  status: LicenseStatus;
  expiresOn: string; // YYYY-MM-DD
  accentColor: string;
  moduleFlags: Record<ModuleFeatureFlagKey, boolean>;
  isCurrentInstance?: boolean;
}

export interface ChainRollupSummary {
  totalProperties: number;
  activeLicenses: number;
  expiringSoonCount: number;
  totalKeys: number;
  totalOccupied: number;
  blendedOccupancyPct: number;
  weightedAdr: number;
  totalMonthlyRevenue: number;
  totalMonthlyGst: number;
}

export const DEFAULT_MODULE_FLAGS: Record<ModuleFeatureFlagKey, boolean> = {
  pms: true,
  pos: true,
  banquet: true,
  channels: true,
  inventory: true,
  finance: true,
  aiCopilot: true,
};

export const BRAND_ACCENT_PRESETS = [
  { id: 'obsidian', name: 'Obsidian Ink', hex: '#09090B' },
  { id: 'emerald', name: 'Royal Emerald', hex: '#065F46' },
  { id: 'navy', name: 'Imperial Navy', hex: '#1E3A8A' },
  { id: 'burgundy', name: 'Heritage Wine', hex: '#881337' },
  { id: 'bronze', name: 'Palace Bronze', hex: '#78350F' },
] as const;

export const DEFAULT_CHAIN_TENANTS: LicensedPropertyTenant[] = [
  {
    id: 'tenant-branch-2',
    licenseCode: 'LIC-2026-102',
    clientName: 'The Crown Heritage Resort',
    city: 'Guwahati',
    totalKeys: 32,
    occupiedKeys: 24,
    adr: 7450,
    monthlyRevenue: 5364000,
    monthlyGst: 643680,
    planTier: 'Enterprise Full Suite',
    status: 'Active',
    expiresOn: '2027-06-30',
    accentColor: '#065F46',
    moduleFlags: { ...DEFAULT_MODULE_FLAGS },
  },
  {
    id: 'tenant-branch-3',
    licenseCode: 'LIC-2026-103',
    clientName: 'Horizon Business Suites',
    city: 'Kolkata',
    totalKeys: 24,
    occupiedKeys: 19,
    adr: 6200,
    monthlyRevenue: 3534000,
    monthlyGst: 424080,
    planTier: 'Pro PMS + POS',
    status: 'Expiring Soon',
    expiresOn: '2026-12-28',
    accentColor: '#1E3A8A',
    moduleFlags: {
      pms: true,
      pos: true,
      banquet: false,
      channels: true,
      inventory: true,
      finance: true,
      aiCopilot: true,
    },
  },
  {
    id: 'tenant-branch-4',
    licenseCode: 'LIC-2026-104',
    clientName: 'Shillong Pinewood Boutique',
    city: 'Shillong',
    totalKeys: 14,
    occupiedKeys: 10,
    adr: 5800,
    monthlyRevenue: 1740000,
    monthlyGst: 208800,
    planTier: 'Starter PMS',
    status: 'Trial',
    expiresOn: '2027-01-15',
    accentColor: '#78350F',
    moduleFlags: {
      pms: true,
      pos: false,
      banquet: false,
      channels: true,
      inventory: false,
      finance: true,
      aiCopilot: false,
    },
  },
];

export function isModuleEnabledByLicense(
  mod: OSModule,
  flags: Record<ModuleFeatureFlagKey, boolean>
): boolean {
  if (mod === 'dashboard' || mod === 'settings' || mod === 'enterprise') return true;
  if (mod === 'rooms' || mod === 'housekeeping' || mod === 'crm' || mod === 'whatsapp') {
    return flags.pms;
  }
  if (mod === 'pos' || mod === 'concierge') return flags.pos;
  if (mod === 'banquet') return flags.banquet;
  if (mod === 'channels') return flags.channels;
  if (mod === 'inventory') return flags.inventory;
  if (mod === 'finance') return flags.finance;
  return true;
}

export function computeChainRollupSummary(
  tenants: LicensedPropertyTenant[]
): ChainRollupSummary {
  const totalProperties = tenants.length;
  const activeLicenses = tenants.filter((t) => t.status === 'Active' || t.status === 'Trial').length;
  const expiringSoonCount = tenants.filter((t) => t.status === 'Expiring Soon').length;
  const totalKeys = tenants.reduce((s, t) => s + Math.max(0, t.totalKeys), 0);
  const totalOccupied = tenants.reduce((s, t) => s + Math.max(0, t.occupiedKeys), 0);
  const blendedOccupancyPct = totalKeys > 0 ? Math.round((totalOccupied / totalKeys) * 100) : 0;
  const weightedAdrNumerator = tenants.reduce((s, t) => s + t.occupiedKeys * t.adr, 0);
  const weightedAdr = totalOccupied > 0 ? Math.round(weightedAdrNumerator / totalOccupied) : 0;
  const totalMonthlyRevenue = tenants.reduce((s, t) => s + t.monthlyRevenue, 0);
  const totalMonthlyGst = tenants.reduce((s, t) => s + t.monthlyGst, 0);

  return {
    totalProperties,
    activeLicenses,
    expiringSoonCount,
    totalKeys,
    totalOccupied,
    blendedOccupancyPct,
    weightedAdr,
    totalMonthlyRevenue,
    totalMonthlyGst,
  };
}

// ============================================================================
// PILLAR 2: DYNAMIC UPI QR, 80MM ESC/POS THERMAL RECEIPTS & OTA ARI XML
// ============================================================================
export function buildUpiPaymentUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
  reference?: string;
}): string {
  const pa = encodeURIComponent(params.upiId.trim() || 'hotel@hdfcbank');
  const pn = encodeURIComponent(params.payeeName.trim().slice(0, 50) || 'Hotel Property');
  const am = Math.max(0, Number(params.amount) || 0).toFixed(2);
  const tn = encodeURIComponent(params.note.trim().slice(0, 60) || 'Hotel Settlement');
  const tr = params.reference
    ? `&tr=${encodeURIComponent(params.reference.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32))}`
    : '';
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tn=${tn}${tr}`;
}

function padLine(left: string | undefined, right: string | undefined, width = 42): string {
  const safeL = String(left ?? '');
  const safeR = String(right ?? '');
  const r = safeR.slice(0, width - 2);
  const maxLeft = Math.max(1, width - r.length - 1);
  const l = safeL.slice(0, maxLeft);
  const spaces = Math.max(1, width - l.length - r.length);
  return `${l}${' '.repeat(spaces)}${r}`;
}

function centerLine(text: string | undefined, width = 42): string {
  const clean = String(text ?? '').trim().slice(0, width);
  const leftPad = Math.max(0, Math.floor((width - clean.length) / 2));
  return `${' '.repeat(leftPad)}${clean}`;
}

export function formatThermalKotSlip(kot: KOTTicket, property: PropertyConfig): string {
  const hr = '-'.repeat(42);
  const lines: string[] = [
    centerLine(property.hotelName.toUpperCase()),
    centerLine(`*** KITCHEN ORDER TICKET (${kot.kotNumber}) ***`),
    hr,
    padLine(
      `OUTLET: ${kot.outlet || (kot.targetType === 'room' ? 'In-Room Dining' : property.primaryOutletName || 'Main Kitchen')}`,
      kot.orderSource || 'POS'
    ),
    padLine(`TARGET: ${kot.targetLabel}`, new Date(kot.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })),
    `CAPTAIN: ${kot.captain || 'Duty Captain'}`,
    hr,
    padLine('QTY  ITEM', 'TYPE'),
    hr,
    ...kot.items.map((item) =>
      padLine(`${String(item.quantity).padStart(2, ' ')}x  ${item.name}`, item.isVeg ? '[VEG]' : '[NVG]')
    ),
  ];
  if (kot.kitchenNote) {
    lines.push(hr, `NOTE: ${kot.kitchenNote}`);
  }
  lines.push(hr, centerLine('--- CUT HERE (80MM ESC/POS) ---'));
  return lines.join('\n');
}

export function formatThermalGuestReceipt(params: {
  orderNo: string;
  outlet: string;
  targetLabel: string;
  items: CartItem[];
  subtotal: number;
  gstAmount: number;
  total: number;
  paymentMethod: string;
  property: PropertyConfig;
}): string {
  const hr = '-'.repeat(42);
  const halfGst = Math.round(params.gstAmount / 2);
  const lines: string[] = [
    centerLine(params.property.hotelName.toUpperCase()),
    centerLine(params.property.address),
    centerLine(`GSTIN: ${params.property.gstin} | SAC ${params.property.sacRestaurant}`),
    centerLine(`FSSAI: ${params.property.fssaiNo}`),
    hr,
    padLine(`BILL: ${params.orderNo}`, params.paymentMethod),
    padLine(`OUTLET: ${params.outlet}`, params.targetLabel),
    hr,
    padLine('ITEM (QTY)', 'AMT (INR)'),
    hr,
    ...params.items.map((it) =>
      padLine(`${it.name} x${it.quantity}`, `Rs.${(it.price * it.quantity).toFixed(0)}`)
    ),
    hr,
    padLine('Taxable Subtotal', `Rs.${params.subtotal.toFixed(2)}`),
    padLine(`CGST (${(params.property.fnbGstRate / 2).toFixed(1)}%)`, `Rs.${halfGst.toFixed(2)}`),
    padLine(
      `SGST (${(params.property.fnbGstRate / 2).toFixed(1)}%)`,
      `Rs.${(params.gstAmount - halfGst).toFixed(2)}`
    ),
    '='.repeat(42),
    padLine('GRAND TOTAL', `Rs.${params.total.toFixed(2)}`),
    '='.repeat(42),
    centerLine(`UPI: ${params.property.upiId}`),
    centerLine('Thank you for dining with us!'),
  ];
  return lines.join('\n');
}

function escapeXml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildOtaAriXmlPayload(params: {
  propertyId: string;
  hotelName: string;
  businessDate: string;
  channelCode: string;
  categories: RoomCategory[];
  ratePlans: RatePlanConfig[];
  roomsByCategory?: Record<string, number>;
}): string {
  const rows = params.categories
    .map((cat) => {
      const rp = params.ratePlans.find((r) => r.categoryId === cat.id);
      const rate = rp?.rackRate ?? cat.tariff;
      const limit = params.roomsByCategory?.[cat.id] ?? 4;
      return [
        `      <AvailStatusMessage BookingLimit="${limit}">`,
        `        <StatusApplicationControl Start="${escapeXml(params.businessDate)}" InvTypeCode="${escapeXml(cat.id)}" RatePlanCode="BAR"/>`,
        `        <Rates><Rate AmountBeforeTax="${rate}" CurrencyCode="INR"/></Rates>`,
        `      </AvailStatusMessage>`,
      ].join('\n');
    })
    .join('\n');

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<OTA_HotelAvailNotifRQ Version="1.0" Target="Production" TimeStamp="${new Date().toISOString()}">`,
    `  <POS><Source><RequestorID ID="${escapeXml(params.channelCode)}"/></Source></POS>`,
    `  <AvailStatusMessages HotelCode="${escapeXml(params.propertyId)}" HotelName="${escapeXml(params.hotelName)}">`,
    rows,
    `  </AvailStatusMessages>`,
    `</OTA_HotelAvailNotifRQ>`,
  ].join('\n');
}

// ============================================================================
// PILLAR 3: TALLYPRIME XML, GST E-INVOICE IRN & CORPORATE AR AGING
// ============================================================================
export function generateTallyPrimeXml(
  entries: LedgerEntry[],
  property: PropertyConfig
): string {
  const vouchers = entries
    .map((entry) => {
      const tallyDate = entry.date.replace(/-/g, '');
      const vchType = entry.type === 'Income' ? 'Sales' : 'Purchase';
      const cgst = Math.round(entry.gstAmount / 2);
      const sgst = entry.gstAmount - cgst;
      const ledgerName = entry.type === 'Income' ? `${entry.category} Sales` : `${entry.category} Expense`;
      const partyLedger =
        entry.paymentMode === 'Cash'
          ? 'Cash-in-Hand'
          : entry.paymentMode === 'Corporate Credit'
            ? 'Sundry Debtors (Corporate)'
            : property.bankName || 'Bank Account';

      return [
        `        <TALLYMESSAGE xmlns:UDF="TallyUDF">`,
        `          <VOUCHER VCHTYPE="${vchType}" ACTION="Create">`,
        `            <DATE>${escapeXml(tallyDate)}</DATE>`,
        `            <VOUCHERTYPENAME>${vchType}</VOUCHERTYPENAME>`,
        `            <VOUCHERNUMBER>${escapeXml(entry.id)}</VOUCHERNUMBER>`,
        `            <NARRATION>${escapeXml(entry.description)} (${escapeXml(entry.paymentMode)})</NARRATION>`,
        `            <ALLLEDGERENTRIES.LIST>`,
        `              <LEDGERNAME>${escapeXml(partyLedger)}</LEDGERNAME>`,
        `              <ISDEEMEDPOSITIVE>${entry.type === 'Income' ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
        `              <AMOUNT>${entry.type === 'Income' ? -entry.totalAmount : entry.totalAmount}</AMOUNT>`,
        `            </ALLLEDGERENTRIES.LIST>`,
        `            <ALLLEDGERENTRIES.LIST>`,
        `              <LEDGERNAME>${escapeXml(ledgerName)}</LEDGERNAME>`,
        `              <ISDEEMEDPOSITIVE>${entry.type === 'Income' ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>`,
        `              <AMOUNT>${entry.type === 'Income' ? entry.baseAmount : -entry.baseAmount}</AMOUNT>`,
        `            </ALLLEDGERENTRIES.LIST>`,
        ...(entry.gstAmount > 0
          ? [
              `            <ALLLEDGERENTRIES.LIST>`,
              `              <LEDGERNAME>${entry.type === 'Income' ? 'Output CGST' : 'Input CGST'}</LEDGERNAME>`,
              `              <AMOUNT>${entry.type === 'Income' ? cgst : -cgst}</AMOUNT>`,
              `            </ALLLEDGERENTRIES.LIST>`,
              `            <ALLLEDGERENTRIES.LIST>`,
              `              <LEDGERNAME>${entry.type === 'Income' ? 'Output SGST' : 'Input SGST'}</LEDGERNAME>`,
              `              <AMOUNT>${entry.type === 'Income' ? sgst : -sgst}</AMOUNT>`,
              `            </ALLLEDGERENTRIES.LIST>`,
            ]
          : []),
        `          </VOUCHER>`,
        `        </TALLYMESSAGE>`,
      ].join('\n');
    })
    .join('\n');

  return [
    `<ENVELOPE>`,
    `  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>`,
    `  <BODY>`,
    `    <IMPORTDATA>`,
    `      <REQUESTDESC>`,
    `        <REPORTNAME>Vouchers</REPORTNAME>`,
    `        <STATICVARIABLES><SVCURRENTCOMPANY>${escapeXml(property.legalName)}</SVCURRENTCOMPANY></STATICVARIABLES>`,
    `      </REQUESTDESC>`,
    `      <REQUESTDATA>`,
    vouchers,
    `      </REQUESTDATA>`,
    `    </IMPORTDATA>`,
    `  </BODY>`,
    `</ENVELOPE>`,
  ].join('\n');
}

export interface EinvoiceIrnResult {
  irn: string;
  ackNo: string;
  ackDate: string;
  qrPayload: string;
  jsonSchema: Record<string, unknown>;
}

function fnv1aHex(seed: string, length = 64): string {
  let out = '';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let round = 0; out.length < length; round += 1) {
    const input = `${seed}#${round}`;
    for (let i = 0; i < input.length; i += 1) {
      h1 ^= input.charCodeAt(i);
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= input.charCodeAt(i) + round;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    out += ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
  }
  return out.slice(0, length);
}

export function buildEinvoiceIrnPayload(
  invoice: IssuedTaxInvoice,
  property: PropertyConfig
): EinvoiceIrnResult {
  const irnSeed = `${property.gstin}|${invoice.invoiceNo}|${invoice.businessDate}|${invoice.grandTotal}`;
  const irn = fnv1aHex(irnSeed, 64);
  const ackDigits = fnv1aHex(`ACK|${irnSeed}`, 12).replace(/[a-f]/g, (c) =>
    String((c.charCodeAt(0) - 87) % 10)
  );
  const ackNo = `1126${ackDigits}`;
  const ackDate = `${invoice.businessDate} 12:00:00`;

  const jsonSchema = {
    Version: '1.1',
    Irn: irn,
    AckNo: ackNo,
    AckDt: ackDate,
    TranDtls: { TaxSch: 'GST', SupTyp: invoice.companyGstin ? 'B2B' : 'B2C' },
    DocDtls: { Typ: 'INV', No: invoice.invoiceNo, Dt: invoice.businessDate },
    SellerDtls: {
      Gstin: property.gstin,
      LglNm: property.legalName,
      Loc: property.city,
      Pin: Number(property.pinCode) || 799003,
      Stcd: property.stateCode,
    },
    BuyerDtls: {
      Gstin: invoice.companyGstin || 'URP',
      LglNm: invoice.companyName || invoice.guestName,
      Pos: property.stateCode,
    },
    ValDtls: {
      AssVal: invoice.taxableAmount,
      CgstVal: invoice.cgst,
      SgstVal: invoice.sgst,
      IgstVal: invoice.igst,
      TotInvVal: invoice.grandTotal,
    },
  };

  return {
    irn,
    ackNo,
    ackDate,
    qrPayload: JSON.stringify({
      SellerGstin: property.gstin,
      BuyerGstin: invoice.companyGstin || 'URP',
      DocNo: invoice.invoiceNo,
      TotInvVal: invoice.grandTotal,
      Irn: irn,
    }),
    jsonSchema,
  };
}

export interface CorporateAgingRow {
  accountId: string;
  companyName: string;
  accountType: CorporateAccount['accountType'];
  gstin: string;
  creditLimit: number;
  outstandingBalance: number;
  utilizationPct: number;
  bucket0To30: number;
  bucket31To60: number;
  bucket61To90: number;
  bucket90Plus: number;
  agentCommissionDue: number;
}

export function computeCorporateAgingReport(
  accounts: CorporateAccount[],
  invoices: IssuedTaxInvoice[]
): {
  rows: CorporateAgingRow[];
  totalOutstanding: number;
  totalCreditLimit: number;
  totalCommissionDue: number;
} {
  const rows: CorporateAgingRow[] = accounts.map((acc, idx) => {
    const out = Math.max(0, acc.outstandingBalance);
    const matchingInvCount = invoices.filter(
      (i) => i.companyName?.toLowerCase() === acc.companyName.toLowerCase()
    ).length;
    // Distribute balance realistically across aging buckets deterministically (exact sum = out)
    const bucket0To30 = Math.round(out * (matchingInvCount > 0 ? 0.58 : 0.52));
    const bucket31To60 = Math.round(out * 0.24);
    const bucket61To90 = idx % 2 === 0 ? Math.round(out * 0.1) : Math.round(out * 0.14);
    const bucket90Plus = Math.max(0, out - bucket0To30 - bucket31To60 - bucket61To90);
    const utilizationPct =
      acc.creditLimit > 0 ? Math.min(100, Math.round((out / acc.creditLimit) * 100)) : 0;
    const agentCommissionDue =
      acc.accountType === 'Travel Agent' ? Math.round(out * 0.1) : 0;

    return {
      accountId: acc.id,
      companyName: acc.companyName,
      accountType: acc.accountType,
      gstin: acc.gstin,
      creditLimit: acc.creditLimit,
      outstandingBalance: out,
      utilizationPct,
      bucket0To30,
      bucket31To60,
      bucket61To90,
      bucket90Plus,
      agentCommissionDue,
    };
  });

  return {
    rows,
    totalOutstanding: rows.reduce((s, r) => s + r.outstandingBalance, 0),
    totalCreditLimit: rows.reduce((s, r) => s + r.creditLimit, 0),
    totalCommissionDue: rows.reduce((s, r) => s + r.agentCommissionDue, 0),
  };
}

// ============================================================================
// PILLAR 4: RECIPE BOM COSTING, DYNAMIC PRICING RULES & BANQUET MILESTONES
// ============================================================================
export interface RecipeIngredientLine {
  skuOrNameMatch: string;
  qtyPerDish: number;
  fallbackUnitCost: number;
}

export interface MenuRecipeCostRow {
  menuItemId: string;
  dishName: string;
  category: string;
  sellingPrice: number;
  ingredientCost: number;
  foodCostPct: number;
  grossMargin: number;
  grossMarginPct: number;
  status: 'Healthy' | 'Watch' | 'High Cost';
}

export const DEFAULT_RECIPE_BOM_RULES: Record<string, RecipeIngredientLine[]> = {
  'Kosha Mangsho': [
    { skuOrNameMatch: 'saffron', qtyPerDish: 0.25, fallbackUnitCost: 410 },
    { skuOrNameMatch: 'rice', qtyPerDish: 0.2, fallbackUnitCost: 165 },
  ],
  'Bhetki Paturi': [
    { skuOrNameMatch: 'bhetki', qtyPerDish: 0.24, fallbackUnitCost: 920 },
  ],
  'Dal Makhani Royal': [
    { skuOrNameMatch: 'saffron', qtyPerDish: 0.15, fallbackUnitCost: 410 },
  ],
  'Biryani': [
    { skuOrNameMatch: 'rice', qtyPerDish: 0.25, fallbackUnitCost: 165 },
    { skuOrNameMatch: 'saffron', qtyPerDish: 0.2, fallbackUnitCost: 410 },
  ],
  'Pineapple': [
    { skuOrNameMatch: 'pineapple', qtyPerDish: 0.5, fallbackUnitCost: 85 },
  ],
};

function findMatchingInventoryItem(
  inventory: InventoryItem[],
  matcher: string
): InventoryItem | undefined {
  const q = matcher.toLowerCase();
  return inventory.find(
    (item) => item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q)
  );
}

export function computeMenuRecipeMargins(
  menuItems: MenuItem[],
  inventory: InventoryItem[]
): MenuRecipeCostRow[] {
  return menuItems.map((dish) => {
    const matchedKey = Object.keys(DEFAULT_RECIPE_BOM_RULES).find((k) =>
      dish.name.toLowerCase().includes(k.toLowerCase())
    );
    let ingredientCost = 0;
    if (matchedKey) {
      for (const line of DEFAULT_RECIPE_BOM_RULES[matchedKey]) {
        const inv = findMatchingInventoryItem(inventory, line.skuOrNameMatch);
        const unitCost = inv ? inv.unitCost : line.fallbackUnitCost;
        ingredientCost += unitCost * line.qtyPerDish;
      }
      ingredientCost = Math.round(ingredientCost);
    } else {
      // Standard hospitality category baseline cost ratio
      const ratio =
        dish.category === 'Beverages'
          ? 0.22
          : dish.category === 'Indian Breads'
            ? 0.2
            : dish.isVeg
              ? 0.28
              : 0.34;
      ingredientCost = Math.round(dish.price * ratio);
    }

    const foodCostPct = dish.price > 0 ? Math.round((ingredientCost / dish.price) * 100) : 0;
    const grossMargin = Math.max(0, dish.price - ingredientCost);
    const grossMarginPct = Math.max(0, 100 - foodCostPct);
    const status: MenuRecipeCostRow['status'] =
      foodCostPct > 36 ? 'High Cost' : foodCostPct > 30 ? 'Watch' : 'Healthy';

    return {
      menuItemId: dish.id,
      dishName: dish.name,
      category: dish.category,
      sellingPrice: dish.price,
      ingredientCost,
      foodCostPct,
      grossMargin,
      grossMarginPct,
      status,
    };
  });
}

export interface StockDeductionLine {
  inventoryId: string;
  itemName: string;
  deductQty: number;
}

export function computeRecipeStockDeductions(
  items: CartItem[],
  inventory: InventoryItem[]
): StockDeductionLine[] {
  const totals = new Map<string, StockDeductionLine>();
  for (const cartItem of items) {
    const matchedKey = Object.keys(DEFAULT_RECIPE_BOM_RULES).find((k) =>
      cartItem.name.toLowerCase().includes(k.toLowerCase())
    );
    if (!matchedKey) continue;
    for (const ing of DEFAULT_RECIPE_BOM_RULES[matchedKey]) {
      const inv = findMatchingInventoryItem(inventory, ing.skuOrNameMatch);
      if (!inv) continue;
      const qty = Number((ing.qtyPerDish * cartItem.quantity).toFixed(2));
      const existing = totals.get(inv.id);
      if (existing) {
        existing.deductQty = Number((existing.deductQty + qty).toFixed(2));
      } else {
        totals.set(inv.id, { inventoryId: inv.id, itemName: inv.name, deductQty: qty });
      }
    }
  }
  return Array.from(totals.values());
}

export interface DynamicPricingRecommendation {
  bandLabel: string;
  multiplierPct: number;
  weekendBoostPct: number;
  totalDeltaPct: number;
  categoryRates: {
    categoryId: RoomCategory['id'];
    name: string;
    currentRate: number;
    recommendedRate: number;
    deltaAmount: number;
  }[];
}

export function evaluateDynamicPricingRules(params: {
  occupancyPct: number;
  isWeekend: boolean;
  categories: RoomCategory[];
}): DynamicPricingRecommendation {
  let bandLabel = 'Standard BAR Band (35%–64%)';
  let multiplierPct = 0;
  if (params.occupancyPct < 35) {
    bandLabel = 'Low Demand Boost (<35% Occ.)';
    multiplierPct = -8;
  } else if (params.occupancyPct >= 85) {
    bandLabel = 'Peak Compression Surge (85%+ Occ.)';
    multiplierPct = 22;
  } else if (params.occupancyPct >= 65) {
    bandLabel = 'High Demand Yield (65%–84% Occ.)';
    multiplierPct = 12;
  }

  const weekendBoostPct = params.isWeekend ? 10 : 0;
  const totalDeltaPct = multiplierPct + weekendBoostPct;

  const categoryRates = params.categories.map((cat) => {
    const recommendedRate = Math.max(
      1500,
      Math.round((cat.tariff * (1 + totalDeltaPct / 100)) / 50) * 50
    );
    return {
      categoryId: cat.id,
      name: cat.name,
      currentRate: cat.tariff,
      recommendedRate,
      deltaAmount: recommendedRate - cat.tariff,
    };
  });

  return {
    bandLabel,
    multiplierPct,
    weekendBoostPct,
    totalDeltaPct,
    categoryRates,
  };
}

export interface BanquetMilestone {
  stage: string;
  dueLabel: string;
  pct: number;
  expectedAmount: number;
  paidAmount: number;
  status: 'Paid' | 'Partial' | 'Pending';
}

export function buildBanquetMilestones(event: BanquetEvent): BanquetMilestone[] {
  const total = Math.max(0, event.totalContractValue);
  let remainingPaid = Math.max(0, event.advanceReceived);
  const stages = [
    { stage: '1. Venue Lock Advance', dueLabel: 'At Booking', pct: 30 },
    { stage: '2. Menu & Decor Confirmation', dueLabel: 'T-14 Days', pct: 40 },
    { stage: '3. Final Event Settlement', dueLabel: 'Event Day', pct: 30 },
  ];

  return stages.map((st, index) => {
    const expectedAmount =
      index === stages.length - 1
        ? total - Math.round(total * 0.3) - Math.round(total * 0.4)
        : Math.round((total * st.pct) / 100);
    const paidAmount = Math.min(expectedAmount, remainingPaid);
    remainingPaid = Math.max(0, remainingPaid - paidAmount);
    const status: BanquetMilestone['status'] =
      paidAmount >= expectedAmount && expectedAmount > 0
        ? 'Paid'
        : paidAmount > 0
          ? 'Partial'
          : 'Pending';
    return {
      stage: st.stage,
      dueLabel: st.dueLabel,
      pct: st.pct,
      expectedAmount,
      paidAmount,
      status,
    };
  });
}

// ============================================================================
// PILLAR 5: DIRECT BOOKING ENGINE QUOTE & PROMO CODES
// ============================================================================
export const DIRECT_PROMO_CODES: Record<
  string,
  { discountPct: number; minNights: number; label: string }
> = {
  DIRECT10: { discountPct: 10, minNights: 1, label: '10% Direct Website Savings' },
  WELCOME15: { discountPct: 15, minNights: 1, label: '15% First-Stay Welcome Offer' },
  LONGSTAY20: { discountPct: 20, minNights: 3, label: '20% Extended Stay (3+ Nights)' },
};

export interface DirectBookingQuote {
  nightlyRoomRate: number;
  mealSupplementPerNight: number;
  grossSubtotal: number;
  promoApplied: string | null;
  promoDiscount: number;
  taxableAmount: number;
  gstRatePct: number;
  cgst: number;
  sgst: number;
  totalGst: number;
  grandTotal: number;
  requiredAdvance: number;
}

export function calculateDirectBookingQuote(params: {
  category: RoomCategory;
  nights: number;
  mealPlan: MealPlan;
  ratePlan?: RatePlanConfig;
  promoCode?: string;
  roomGstThreshold: number;
}): DirectBookingQuote {
  const nights = Math.max(1, Math.min(30, Math.round(params.nights)));
  const nightlyRoomRate = params.ratePlan?.rackRate ?? params.category.tariff;
  const mealSupplementPerNight =
    params.mealPlan === 'CP'
      ? params.ratePlan?.cpSupplement ?? 600
      : params.mealPlan === 'MAP'
        ? params.ratePlan?.mapSupplement ?? 1500
        : params.mealPlan === 'AP'
          ? params.ratePlan?.apSupplement ?? 2400
          : 0;

  const grossSubtotal = (nightlyRoomRate + mealSupplementPerNight) * nights;
  const normalizedPromo = (params.promoCode || '').trim().toUpperCase();
  const promoRule = DIRECT_PROMO_CODES[normalizedPromo];
  const promoValid = Boolean(promoRule && nights >= promoRule.minNights);
  const promoDiscount = promoValid ? Math.round((grossSubtotal * promoRule.discountPct) / 100) : 0;
  const taxableAmount = Math.max(0, grossSubtotal - promoDiscount);
  const effectiveNightly = taxableAmount / nights;
  const gstRatePct = effectiveNightly > params.roomGstThreshold ? 18 : 12;
  const totalGst = Math.round((taxableAmount * gstRatePct) / 100);
  const cgst = Math.round(totalGst / 2);
  const sgst = totalGst - cgst;
  const grandTotal = taxableAmount + totalGst;
  const requiredAdvance = Math.round(grandTotal * 0.3);

  return {
    nightlyRoomRate,
    mealSupplementPerNight,
    grossSubtotal,
    promoApplied: promoValid ? normalizedPromo : null,
    promoDiscount,
    taxableAmount,
    gstRatePct,
    cgst,
    sgst,
    totalGst,
    grandTotal,
    requiredAdvance,
  };
}

// ============================================================================
// PILLAR 6: OPERATIONAL & DISCOUNT ANOMALY DETECTOR (FEEDS GEMINI BRIEFING)
// ============================================================================
export interface OperationalAnomalyItem {
  id: string;
  severity: 'high' | 'medium';
  category: 'POS Discount' | 'Folio Exposure' | 'Inventory' | 'Compliance' | 'Engineering';
  message: string;
}

export function detectOperationalAnomalies(state: AurestaState): OperationalAnomalyItem[] {
  const anomalies: OperationalAnomalyItem[] = [];

  for (const kot of state.kots) {
    const discPct = kot.discountPct ?? 0;
    if (discPct > 15) {
      anomalies.push({
        id: `disc-${kot.id}`,
        severity: 'high',
        category: 'POS Discount',
        message: `${kot.kotNumber} (${kot.targetLabel}) has a ${discPct}% discount (exceeds 15% manager policy).`,
      });
    }
  }

  for (const room of state.rooms) {
    if (room.status === 'occupied' && room.currentGuest) {
      const chargeSum = room.folioCharges.reduce((s, c) => s + c.total, 0);
      const pending = chargeSum - room.currentGuest.advancePaid;
      if (pending > 25000) {
        anomalies.push({
          id: `folio-${room.number}`,
          severity: 'medium',
          category: 'Folio Exposure',
          message: `Room ${room.number} (${room.currentGuest.guestName}) pending folio balance is ₹${pending.toLocaleString('en-IN')}.`,
        });
      }
      if (room.currentGuest.frroStatus === 'ready_to_file') {
        anomalies.push({
          id: `frro-${room.number}`,
          severity: 'high',
          category: 'Compliance',
          message: `Room ${room.number} (${room.currentGuest.guestName}) requires mandatory FRRO C-Form submission within 24h.`,
        });
      }
    }
  }

  const lowStock = state.inventory.filter((i) => i.stock <= i.reorderLevel);
  if (lowStock.length > 0) {
    anomalies.push({
      id: 'inv-par-breach',
      severity: 'medium',
      category: 'Inventory',
      message: `${lowStock.length} store SKU(s) at or below reorder par (${lowStock
        .slice(0, 2)
        .map((i) => i.name)
        .join(', ')}).`,
    });
  }

  const criticalMep = state.maintenanceTickets.filter(
    (m) => m.status !== 'Resolved' && m.priority === 'Critical'
  );
  for (const ticket of criticalMep) {
    anomalies.push({
      id: `mep-${ticket.id}`,
      severity: 'high',
      category: 'Engineering',
      message: `Critical MEP fault ${ticket.ticketCode} in ${ticket.roomOrArea}: ${ticket.description}`,
    });
  }

  return anomalies;
}
