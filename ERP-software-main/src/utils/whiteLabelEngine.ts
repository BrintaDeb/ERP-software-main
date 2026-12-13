import { AurestaState, LedgerEntry, PropertyConfig, OSModule } from '../types/hotel';

export interface WhiteLabelNamingValues {
  softwareName: string;
  softwareBadge: string;
  hotelName: string;
  brandSubtitle: string;
  legalName: string;
  primaryOutletName: string;
  loungeOutletName: string;
  banquetVenueName: string;
  clubCategoryName: string;
  portalDomain: string;
  invoicePrefix: string;
  vendorName: string;
  brandMonogram: string;
}

export type WhiteLabelFieldKey = keyof WhiteLabelNamingValues;

export interface NamingTableRow {
  key: WhiteLabelFieldKey;
  label: string;
  group: 'Software Identity' | 'Client Property' | 'Outlets & Venues' | 'Commercial & Print';
  value: string;
  defaultValue: string;
  scope: string;
  maxLength: number;
  isCustom: boolean;
}

export interface ClientResellerProfile {
  id: string;
  clientCode: string;
  status: 'Active License' | 'Staging / Demo' | 'Delivered';
  city: string;
  gstin: string;
  licenseTier: 'Standard' | 'Enterprise' | 'Multi-Property';
  updatedAt: string;
  naming: WhiteLabelNamingValues;
}

export interface WhiteLabelPreset {
  id: string;
  title: string;
  tagline: string;
  naming: WhiteLabelNamingValues;
}

export const DEFAULT_WHITE_LABEL_NAMING: WhiteLabelNamingValues = {
  softwareName: 'HotelOS Enterprise',
  softwareBadge: 'ERP',
  hotelName: 'Grand Heritage Hotel',
  brandSubtitle: 'Luxury Suites & Grand Banquet Hall',
  legalName: 'Grand Heritage Hospitality Pvt. Ltd.',
  primaryOutletName: 'The Grand Kitchen',
  loungeOutletName: 'The Onyx & Brass Lounge',
  banquetVenueName: 'Grand Ballroom & Banquet',
  clubCategoryName: 'Signature Club Room',
  portalDomain: 'https://portal.grandheritage.com',
  invoicePrefix: 'HTL-INV',
  vendorName: 'Hospitality Cloud Systems',
  brandMonogram: 'GH',
};

export const WHITE_LABEL_PRESETS: WhiteLabelPreset[] = [
  {
    id: 'city-luxury',
    title: '5-Star City Hotel',
    tagline: 'Metropolitan full-service hotel & convention center',
    naming: {
      softwareName: 'HotelOS Enterprise',
      softwareBadge: 'ERP',
      hotelName: 'The Imperial Meridian',
      brandSubtitle: 'Executive Suites & Grand Convention Hall',
      legalName: 'Imperial Meridian Hospitality Pvt. Ltd.',
      primaryOutletName: 'Meridian All-Day Kitchen',
      loungeOutletName: 'Copper & Oak Lounge',
      banquetVenueName: 'The Meridian Ballroom',
      clubCategoryName: 'Meridian Club Suite',
      portalDomain: 'https://portal.imperialmeridian.com',
      invoicePrefix: 'IMP-INV',
      vendorName: 'Hospitality Cloud Systems',
      brandMonogram: 'IM',
    },
  },
  {
    id: 'heritage-palace',
    title: 'Royal Palace & Banquet',
    tagline: 'Destination wedding palace & grand banquet estate',
    naming: {
      softwareName: 'Regalia HMS',
      softwareBadge: 'PRO',
      hotelName: 'Rajmahal Heritage Palace',
      brandSubtitle: 'Royal Suites & Grand Durbar Banquets',
      legalName: 'Rajmahal Palace Resorts Pvt. Ltd.',
      primaryOutletName: 'Darbar Royal Dining',
      loungeOutletName: 'The Crown Bar',
      banquetVenueName: 'Durbar Grand Banquet Hall',
      clubCategoryName: 'Maharaja Club Room',
      portalDomain: 'https://stay.rajmahalpalace.in',
      invoicePrefix: 'RJP-INV',
      vendorName: 'Hospitality Cloud Systems',
      brandMonogram: 'RP',
    },
  },
  {
    id: 'boutique-resort',
    title: 'Boutique Hill Resort',
    tagline: 'Luxury retreat, spa suites & hillside restaurant',
    naming: {
      softwareName: 'ResortCore Cloud',
      softwareBadge: 'CLOUD',
      hotelName: 'Cedar Mist Retreat',
      brandSubtitle: 'Boutique Villas & Valley Pavilion',
      legalName: 'Cedar Mist Eco-Resorts LLP',
      primaryOutletName: 'Pinecrest Kitchen',
      loungeOutletName: 'Terrace Brew Bar',
      banquetVenueName: 'Valley Glass Pavilion',
      clubCategoryName: 'Valley View Club Villa',
      portalDomain: 'https://guest.cedarmist.in',
      invoicePrefix: 'CMR-INV',
      vendorName: 'Hospitality Cloud Systems',
      brandMonogram: 'CM',
    },
  },
  {
    id: 'business-hotel',
    title: 'Corporate Business Hotel',
    tagline: 'Airport business hotel with conference suites & express F&B',
    naming: {
      softwareName: 'StayDesk ERP',
      softwareBadge: 'B2B',
      hotelName: 'Vanguard Business Suites',
      brandSubtitle: 'Corporate Stays & Executive Conferences',
      legalName: 'Vanguard Stays India Pvt. Ltd.',
      primaryOutletName: 'Bistro 24x7 Kitchen',
      loungeOutletName: 'Executive Sky Bar',
      banquetVenueName: 'Summit Conference & Banquet',
      clubCategoryName: 'Executive Club King',
      portalDomain: 'https://erp.vanguardstays.in',
      invoicePrefix: 'VBS-INV',
      vendorName: 'Hospitality Cloud Systems',
      brandMonogram: 'VB',
    },
  },
];

export const RESELLER_PROFILES_STORAGE_KEY = 'hotel_erp_reseller_profiles_v1';

export function deriveMonogram(hotelName: string): string {
  const words = hotelName
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'HT';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function resolveWhiteLabelBranding(
  config?: Partial<PropertyConfig> | null
): WhiteLabelNamingValues {
  const hotelName = config?.hotelName?.trim() || DEFAULT_WHITE_LABEL_NAMING.hotelName;
  return {
    softwareName: config?.softwareName?.trim() || DEFAULT_WHITE_LABEL_NAMING.softwareName,
    softwareBadge: config?.softwareBadge?.trim() || DEFAULT_WHITE_LABEL_NAMING.softwareBadge,
    hotelName,
    brandSubtitle: config?.brandSubtitle?.trim() || DEFAULT_WHITE_LABEL_NAMING.brandSubtitle,
    legalName: config?.legalName?.trim() || DEFAULT_WHITE_LABEL_NAMING.legalName,
    primaryOutletName:
      config?.primaryOutletName?.trim() || DEFAULT_WHITE_LABEL_NAMING.primaryOutletName,
    loungeOutletName:
      config?.loungeOutletName?.trim() || DEFAULT_WHITE_LABEL_NAMING.loungeOutletName,
    banquetVenueName:
      config?.banquetVenueName?.trim() || DEFAULT_WHITE_LABEL_NAMING.banquetVenueName,
    clubCategoryName:
      config?.clubCategoryName?.trim() || DEFAULT_WHITE_LABEL_NAMING.clubCategoryName,
    portalDomain: config?.portalDomain?.trim() || DEFAULT_WHITE_LABEL_NAMING.portalDomain,
    invoicePrefix: config?.invoicePrefix?.trim() || DEFAULT_WHITE_LABEL_NAMING.invoicePrefix,
    vendorName: config?.vendorName?.trim() || DEFAULT_WHITE_LABEL_NAMING.vendorName,
    brandMonogram: config?.brandMonogram?.trim() || deriveMonogram(hotelName),
  };
}

export function extractNamingTableRows(config: PropertyConfig): NamingTableRow[] {
  const resolved = resolveWhiteLabelBranding(config);
  const defs: Omit<NamingTableRow, 'value' | 'defaultValue' | 'isCustom'>[] = [
    {
      key: 'softwareName',
      label: 'ERP Software Brand Name',
      group: 'Software Identity',
      scope: 'Browser Tab · Auth Screen · Reports · WhatsApp Signature',
      maxLength: 80,
    },
    {
      key: 'softwareBadge',
      label: 'Short System Tag / Badge',
      group: 'Software Identity',
      scope: 'Sidebar Header · Sign-In Top Bar',
      maxLength: 12,
    },
    {
      key: 'vendorName',
      label: 'Reseller / Software Company',
      group: 'Software Identity',
      scope: 'Sign-In Footer · Handover License · Desktop Launcher',
      maxLength: 80,
    },
    {
      key: 'hotelName',
      label: 'Client Hotel / Resort Name',
      group: 'Client Property',
      scope: 'Sidebar Crest · Tax Invoices · BEO Contracts · QR Menu',
      maxLength: 120,
    },
    {
      key: 'brandMonogram',
      label: 'Brand Monogram (1–3 Chars)',
      group: 'Client Property',
      scope: 'Sidebar Emblem · Auth Crest · Print Letterhead',
      maxLength: 3,
    },
    {
      key: 'brandSubtitle',
      label: 'Property Tagline / Subtitle',
      group: 'Client Property',
      scope: 'GST Invoices · Executive Flash Report · QR Tent Cards',
      maxLength: 120,
    },
    {
      key: 'legalName',
      label: 'Registered Legal Entity Name',
      group: 'Client Property',
      scope: 'Statutory GST Tax Invoices · GSTR-1 Export',
      maxLength: 140,
    },
    {
      key: 'primaryOutletName',
      label: 'Primary Restaurant Outlet',
      group: 'Outlets & Venues',
      scope: 'POS Terminal · Live KDS · In-Room QR Dining · CRM',
      maxLength: 80,
    },
    {
      key: 'loungeOutletName',
      label: 'Bar / Lounge Outlet Name',
      group: 'Outlets & Venues',
      scope: 'POS Outlet Switcher · KDS Tickets',
      maxLength: 80,
    },
    {
      key: 'banquetVenueName',
      label: 'Main Banquet / Convention Hall',
      group: 'Outlets & Venues',
      scope: 'Banquet & BEO Contracts · Event Calendar',
      maxLength: 80,
    },
    {
      key: 'clubCategoryName',
      label: 'Signature Club Room Category',
      group: 'Outlets & Venues',
      scope: 'Room Rack · Tape Chart · Channel Manager · Rates',
      maxLength: 80,
    },
    {
      key: 'invoicePrefix',
      label: 'Tax Invoice Number Prefix',
      group: 'Commercial & Print',
      scope: 'Sequential FY GST Invoices (e.g. HTL-INV/26-27/0001)',
      maxLength: 16,
    },
    {
      key: 'portalDomain',
      label: 'Client Portal / QR Base URL',
      group: 'Commercial & Print',
      scope: 'Room QR Codes · Printable Tent Cards',
      maxLength: 120,
    },
  ];

  return defs.map((d) => ({
    ...d,
    value: resolved[d.key],
    defaultValue: DEFAULT_WHITE_LABEL_NAMING[d.key],
    isCustom: resolved[d.key] !== DEFAULT_WHITE_LABEL_NAMING[d.key],
  }));
}

export function sanitizeNamingPatch(
  input: Partial<WhiteLabelNamingValues>
): Partial<PropertyConfig> {
  const clamp = (val: string | undefined, max: number) =>
    typeof val === 'string' ? val.trim().slice(0, max) : undefined;

  const patch: Partial<PropertyConfig> = {};
  if (input.softwareName !== undefined) patch.softwareName = clamp(input.softwareName, 80);
  if (input.softwareBadge !== undefined) patch.softwareBadge = clamp(input.softwareBadge, 12);
  if (input.vendorName !== undefined) patch.vendorName = clamp(input.vendorName, 80);
  if (input.hotelName !== undefined) patch.hotelName = clamp(input.hotelName, 120);
  if (input.brandMonogram !== undefined) {
    const cleanMono = input.brandMonogram.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 3);
    patch.brandMonogram = cleanMono || deriveMonogram(input.hotelName || 'HT');
  }
  if (input.brandSubtitle !== undefined) patch.brandSubtitle = clamp(input.brandSubtitle, 120);
  if (input.legalName !== undefined) patch.legalName = clamp(input.legalName, 140);
  if (input.primaryOutletName !== undefined)
    patch.primaryOutletName = clamp(input.primaryOutletName, 80);
  if (input.loungeOutletName !== undefined)
    patch.loungeOutletName = clamp(input.loungeOutletName, 80);
  if (input.banquetVenueName !== undefined)
    patch.banquetVenueName = clamp(input.banquetVenueName, 80);
  if (input.clubCategoryName !== undefined)
    patch.clubCategoryName = clamp(input.clubCategoryName, 80);
  if (input.invoicePrefix !== undefined) {
    patch.invoicePrefix = input.invoicePrefix
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 16);
  }
  if (input.portalDomain !== undefined) patch.portalDomain = clamp(input.portalDomain, 120);
  return patch;
}

// ============================================================================
// ERP UPGRADE 1: NIGHT-AUDIT READINESS & DEPARTMENTAL SLA ENGINE
// ============================================================================
export interface ReadinessCheckItem {
  id: string;
  label: string;
  count: number;
  severity: 'ok' | 'warning' | 'critical';
  detail: string;
  targetModule: OSModule;
}

export interface NightAuditReadinessReport {
  readinessScore: number; // 0 - 100
  blockersCount: number;
  checks: ReadinessCheckItem[];
}

export function computeNightAuditReadiness(state: AurestaState): NightAuditReadinessReport {
  const dirtyRooms = state.rooms.filter((r) => r.status === 'housekeeping').length;
  const openKots = state.kots.filter((k) => !k.settled && k.status !== 'served').length;
  const pendingFrro = state.rooms.filter(
    (r) => r.status === 'occupied' && r.currentGuest?.frroStatus === 'ready_to_file'
  ).length;
  const lowStock = state.inventory.filter((i) => i.stock <= i.reorderLevel).length;
  const openMaintenance = state.maintenanceTickets.filter((m) => m.status !== 'Resolved').length;

  const checks: ReadinessCheckItem[] = [
    {
      id: 'hk-dirty',
      label: 'Dirty Rooms',
      count: dirtyRooms,
      severity: dirtyRooms === 0 ? 'ok' : dirtyRooms >= 3 ? 'critical' : 'warning',
      detail: dirtyRooms === 0 ? 'All rooms inspected & ready' : `${dirtyRooms} room(s) pending turnover`,
      targetModule: 'housekeeping',
    },
    {
      id: 'kds-open',
      label: 'Open KDS Tickets',
      count: openKots,
      severity: openKots === 0 ? 'ok' : openKots >= 4 ? 'critical' : 'warning',
      detail: openKots === 0 ? 'Kitchen pass cleared' : `${openKots} active ticket(s) in prep`,
      targetModule: 'pos',
    },
    {
      id: 'frro-kyc',
      label: 'FRRO / KYC Pending',
      count: pendingFrro,
      severity: pendingFrro === 0 ? 'ok' : 'critical',
      detail: pendingFrro === 0 ? 'All C-Form filings clear' : `${pendingFrro} foreign guest C-Form(s) due`,
      targetModule: 'rooms',
    },
    {
      id: 'stock-par',
      label: 'Below Par Stock',
      count: lowStock,
      severity: lowStock === 0 ? 'ok' : 'warning',
      detail: lowStock === 0 ? 'All SKU pars healthy' : `${lowStock} SKU(s) at reorder threshold`,
      targetModule: 'inventory',
    },
    {
      id: 'mep-open',
      label: 'MEP Tickets',
      count: openMaintenance,
      severity: openMaintenance === 0 ? 'ok' : 'warning',
      detail: openMaintenance === 0 ? 'No active plant faults' : `${openMaintenance} maintenance ticket(s) open`,
      targetModule: 'housekeeping',
    },
  ];

  const penalty =
    dirtyRooms * 6 + openKots * 5 + pendingFrro * 15 + lowStock * 3 + openMaintenance * 4;
  const readinessScore = Math.max(20, Math.min(100, 100 - penalty));
  const blockersCount = checks.filter((c) => c.severity !== 'ok').length;

  return {
    readinessScore,
    blockersCount,
    checks,
  };
}

// ============================================================================
// ERP UPGRADE 2: HSN / SAC-WISE GSTR-1 RECONCILIATION ENGINE
// ============================================================================
export interface SacGstRow {
  sacCode: string;
  serviceDescription: string;
  voucherCount: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  totalGst: number;
  grossValue: number;
}

export function computeSacGstSummary(
  entries: LedgerEntry[],
  config: PropertyConfig
): SacGstRow[] {
  const incomeEntries = entries.filter((e) => e.type === 'Income');
  const buckets: Record<string, SacGstRow> = {
    [config.sacRoom]: {
      sacCode: config.sacRoom,
      serviceDescription: 'Hotel Accommodation & Room Tariff',
      voucherCount: 0,
      taxableValue: 0,
      cgst: 0,
      sgst: 0,
      totalGst: 0,
      grossValue: 0,
    },
    [config.sacRestaurant]: {
      sacCode: config.sacRestaurant,
      serviceDescription: 'Restaurant, Lounge & In-Room Dining',
      voucherCount: 0,
      taxableValue: 0,
      cgst: 0,
      sgst: 0,
      totalGst: 0,
      grossValue: 0,
    },
    [config.sacBanquet]: {
      sacCode: config.sacBanquet,
      serviceDescription: 'Banquet Hall Rental & Event Catering',
      voucherCount: 0,
      taxableValue: 0,
      cgst: 0,
      sgst: 0,
      totalGst: 0,
      grossValue: 0,
    },
  };

  for (const e of incomeEntries) {
    const code =
      e.category === 'Room Revenue'
        ? config.sacRoom
        : e.category === 'Banquet'
          ? config.sacBanquet
          : config.sacRestaurant;
    const row = buckets[code];
    if (!row) continue;
    row.voucherCount += 1;
    row.taxableValue += e.baseAmount;
    row.totalGst += e.gstAmount;
    row.cgst += Math.round(e.gstAmount / 2);
    row.sgst += e.gstAmount - Math.round(e.gstAmount / 2);
    row.grossValue += e.totalAmount;
  }

  return Object.values(buckets);
}

export function generateGstr1SacCsv(rows: SacGstRow[], config: PropertyConfig): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const header = [
    'Legal Entity',
    'GSTIN',
    'SAC Code',
    'Service Description',
    'Vouchers',
    'Taxable Value (INR)',
    'CGST (INR)',
    'SGST (INR)',
    'Total Tax (INR)',
    'Invoice Gross (INR)',
  ].join(',');

  const lines = rows.map((r) =>
    [
      esc(config.legalName),
      esc(config.gstin),
      esc(r.sacCode),
      esc(r.serviceDescription),
      r.voucherCount,
      r.taxableValue,
      r.cgst,
      r.sgst,
      r.totalGst,
      r.grossValue,
    ].join(',')
  );

  return [header, ...lines].join('\n');
}

// ============================================================================
// ERP UPGRADE 3: WHAT-IF MONTHLY YIELD & GOP PROJECTION SIMULATOR
// ============================================================================
export interface YieldSimulationInput {
  totalRooms: number;
  targetOccupancyPct: number; // 10 - 100
  targetAdr: number; // INR
  monthlyBanquetEvents: number;
  avgBanquetValue: number;
  fnbCapturePerOccupiedRoom: number;
  operatingExpenseRatioPct?: number; // default 42%
}

export interface YieldSimulationResult {
  monthlyRoomNights: number;
  projectedRevpar: number;
  monthlyRoomRevenue: number;
  monthlyFnbRevenue: number;
  monthlyBanquetRevenue: number;
  totalMonthlyRevenue: number;
  projectedMonthlyGop: number;
  annualizedRunRate: number;
}

export function simulateMonthlyYieldProjection(
  input: YieldSimulationInput
): YieldSimulationResult {
  const days = 30;
  const occ = Math.max(0, Math.min(100, input.targetOccupancyPct)) / 100;
  const rooms = Math.max(1, input.totalRooms);
  const adr = Math.max(0, input.targetAdr);
  const monthlyRoomNights = Math.round(rooms * days * occ);
  const projectedRevpar = Math.round(adr * occ);
  const monthlyRoomRevenue = Math.round(monthlyRoomNights * adr);
  const monthlyFnbRevenue = Math.round(monthlyRoomNights * Math.max(0, input.fnbCapturePerOccupiedRoom));
  const monthlyBanquetRevenue = Math.round(
    Math.max(0, input.monthlyBanquetEvents) * Math.max(0, input.avgBanquetValue)
  );
  const totalMonthlyRevenue = monthlyRoomRevenue + monthlyFnbRevenue + monthlyBanquetRevenue;
  const expenseRatio = Math.max(0.1, Math.min(0.9, (input.operatingExpenseRatioPct ?? 42) / 100));
  const projectedMonthlyGop = Math.round(totalMonthlyRevenue * (1 - expenseRatio));
  const annualizedRunRate = totalMonthlyRevenue * 12;

  return {
    monthlyRoomNights,
    projectedRevpar,
    monthlyRoomRevenue,
    monthlyFnbRevenue,
    monthlyBanquetRevenue,
    totalMonthlyRevenue,
    projectedMonthlyGop,
    annualizedRunRate,
  };
}
