import {
  AurestaState,
  BanquetEvent,
  BanquetEventType,
  BanquetLayoutId,
  BanquetSlot,
  BookingAddon,
  CartItem,
  CateringTierId,
  DecorTierId,
  InventoryItem,
  LedgerEntry,
  MealPlan,
  OSModule,
  PropertyConfig,
  RatePlanConfig,
  Room,
  RoomCategoryId,
  SplitPaymentEntry,
  StaffRole,
} from '../types/hotel';

export const INDIAN_GST_STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
};

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function validateIndianGstin(rawGstin: string): {
  valid: boolean;
  normalized: string;
  stateCode?: string;
  stateName?: string;
  error?: string;
} {
  const normalized = rawGstin.trim().toUpperCase();
  if (!normalized) {
    return { valid: false, normalized: '', error: 'GSTIN is required.' };
  }
  if (normalized.length !== 15) {
    return { valid: false, normalized, error: 'Indian GSTIN must be exactly 15 characters.' };
  }
  if (!GSTIN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Invalid GSTIN format (e.g. 16AABCA9421K1Z8).',
    };
  }
  const stateCode = normalized.slice(0, 2);
  const stateName = INDIAN_GST_STATES[stateCode];
  if (!stateName) {
    return { valid: false, normalized, error: `Unknown Indian GST state code "${stateCode}".` };
  }
  return { valid: true, normalized, stateCode, stateName };
}

export function validateIndianPhone(rawPhone: string): boolean {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10) return /^[6-9][0-9]{9}$/.test(digits);
  if (digits.length === 12 && digits.startsWith('91')) return /^91[6-9][0-9]{9}$/.test(digits);
  return false;
}

/**
 * Converts an integer INR value into formal Indian Rupees words (Crore / Lakh / Thousand / Hundred)
 * for statutory GST Tax Invoices.
 */
export function numberToIndianWords(amount: number): string {
  const rounded = Math.round(Math.abs(amount));
  if (rounded === 0) return 'Rupees Zero Only';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return `${tens[t]}${o ? ` ${ones[o]}` : ''}`;
  };

  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    if (h && rem) return `${ones[h]} Hundred ${twoDigits(rem)}`;
    if (h) return `${ones[h]} Hundred`;
    return twoDigits(rem);
  };

  const parts: string[] = [];
  const crore = Math.floor(rounded / 10000000);
  const lakh = Math.floor((rounded % 10000000) / 100000);
  const thousand = Math.floor((rounded % 100000) / 1000);
  const rest = rounded % 1000;

  if (crore > 0) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest > 0) parts.push(threeDigits(rest));

  return `Rupees ${parts.join(' ')} Only`;
}

/**
 * Indian GST Place-of-Supply Tax Split:
 * - Inter-state B2B (guest GSTIN state code != hotel state code) -> 100% IGST
 * - Intra-state / B2C -> 50% CGST + 50% SGST
 */
export function calculateGstSplitByState(
  totalGst: number,
  hotelStateCode: string,
  guestGstin?: string
): { isInterState: boolean; cgst: number; sgst: number; igst: number } {
  const safeGst = Math.max(0, Math.round(totalGst));
  const cleanedGuest = (guestGstin ?? '').trim().toUpperCase();
  const hasValidGuestState = cleanedGuest.length >= 2 && /^[0-9]{2}$/.test(cleanedGuest.slice(0, 2));
  const isInterState = hasValidGuestState && cleanedGuest.slice(0, 2) !== hotelStateCode;

  if (isInterState) {
    return { isInterState: true, cgst: 0, sgst: 0, igst: safeGst };
  }
  const cgst = Math.round(safeGst / 2);
  const sgst = safeGst - cgst;
  return { isInterState: false, cgst, sgst, igst: 0 };
}

/**
 * Generates sequential statutory Indian financial-year Tax Invoice numbers (e.g. AUR-INV/26-27/0001).
 */
export function formatTaxInvoiceNumber(
  prefix: string,
  businessDate: string,
  sequence: number
): string {
  const [yStr, mStr] = businessDate.split('-');
  const year = Number(yStr) || 2026;
  const month = Number(mStr) || 4;
  const fyStart = month >= 4 ? year % 100 : (year - 1) % 100;
  const fyEnd = (fyStart + 1) % 100;
  const fy = `${String(fyStart).padStart(2, '0')}-${String(fyEnd).padStart(2, '0')}`;
  const cleanPrefix = (prefix || 'INV').trim().toUpperCase();
  return `${cleanPrefix}/${fy}/${String(Math.max(1, sequence)).padStart(4, '0')}`;
}

/**
 * Validates split-tender checkout settlement payments against the exact payable balance.
 */
export function validateSplitPayment(
  entries: SplitPaymentEntry[],
  payableAmount: number
): { valid: boolean; totalTendered: number; difference: number; error?: string } {
  const roundedPayable = Math.max(0, Math.round(payableAmount));
  const activeEntries = entries.filter((e) => e.amount > 0);
  if (roundedPayable === 0) {
    return { valid: true, totalTendered: 0, difference: 0 };
  }
  if (activeEntries.length === 0) {
    return {
      valid: false,
      totalTendered: 0,
      difference: roundedPayable,
      error: 'Enter at least one payment tender amount.',
    };
  }
  for (const entry of activeEntries) {
    if (entry.method === 'Corporate Credit' && !entry.corporateAccountId) {
      return {
        valid: false,
        totalTendered: 0,
        difference: roundedPayable,
        error: 'Select a Corporate / TA account for Bill-to-Company settlement.',
      };
    }
  }
  const totalTendered = activeEntries.reduce((sum, e) => sum + Math.round(e.amount), 0);
  const difference = roundedPayable - totalTendered;
  if (difference !== 0) {
    return {
      valid: false,
      totalTendered,
      difference,
      error:
        difference > 0
          ? `Short by ${formatINR(difference)} against payable balance.`
          : `Over-tendered by ${formatINR(Math.abs(difference))}. Adjust payment lines to match balance.`,
    };
  }
  return { valid: true, totalTendered, difference: 0 };
}

export const ROLE_MODULE_ACCESS: Record<StaffRole, OSModule[]> = {
  'GM / Owner': [
    'dashboard',
    'rooms',
    'housekeeping',
    'pos',
    'concierge',
    'channels',
    'inventory',
    'banquet',
    'crm',
    'finance',
    'whatsapp',
    'enterprise',
    'settings',
  ],
  'Front Office': ['dashboard', 'rooms', 'housekeeping', 'concierge', 'channels', 'banquet', 'crm', 'whatsapp'],
  'POS Captain': ['dashboard', 'pos', 'concierge', 'inventory', 'whatsapp'],
  Housekeeping: ['dashboard', 'housekeeping', 'concierge', 'inventory'],
  'Night Auditor': ['dashboard', 'rooms', 'pos', 'banquet', 'crm', 'finance', 'whatsapp', 'enterprise'],
};

export function canRoleAccessModule(role: StaffRole, mod: OSModule): boolean {
  return ROLE_MODULE_ACCESS[role]?.includes(mod) ?? false;
}

export interface CashierShiftSummary {
  expectedCash: number;
  upiTotal: number;
  cardTotal: number;
  bankTransferTotal: number;
  corporateCreditTotal: number;
  grandCollection: number;
  voucherCount: number;
}

export function computeCashierShiftSummary(
  entries: LedgerEntry[],
  businessDate: string
): CashierShiftSummary {
  let expectedCash = 0;
  let upiTotal = 0;
  let cardTotal = 0;
  let bankTransferTotal = 0;
  let corporateCreditTotal = 0;
  let voucherCount = 0;

  for (const e of entries) {
    if (e.date !== businessDate || e.type !== 'Income') continue;
    voucherCount += 1;
    if (e.paymentMode === 'Cash') expectedCash += e.totalAmount;
    else if (e.paymentMode === 'UPI') upiTotal += e.totalAmount;
    else if (e.paymentMode === 'Card') cardTotal += e.totalAmount;
    else if (e.paymentMode === 'Bank Transfer') bankTransferTotal += e.totalAmount;
    else if (e.paymentMode === 'Corporate Credit') corporateCreditTotal += e.totalAmount;
    else expectedCash += e.totalAmount;
  }

  return {
    expectedCash,
    upiTotal,
    cardTotal,
    bankTransferTotal,
    corporateCreditTotal,
    grandCollection: expectedCash + upiTotal + cardTotal + bankTransferTotal + corporateCreditTotal,
    voucherCount,
  };
}

export const BOOKING_ADDONS: BookingAddon[] = [
  {
    id: 'airport_transfer',
    name: 'Chauffeur Airport Transfer',
    description: 'Private sedan pickup from Maharaja Bir Bikram Airport (IXA)',
    price: 1200,
    perNight: false,
  },
  {
    id: 'breakfast_buffet',
    name: 'Royal Breakfast Buffet',
    description: 'Daily artisan breakfast spread for 2 at the main restaurant',
    price: 650,
    perNight: true,
  },
  {
    id: 'late_checkout',
    name: 'Guaranteed Late Checkout (4 PM)',
    description: 'Unrushed afternoon departure with complimentary high tea',
    price: 1500,
    perNight: false,
  },
];

export const MEAL_PLAN_INFO: Record<
  MealPlan,
  { code: MealPlan; label: string; description: string; defaultSupplement: number }
> = {
  EP: {
    code: 'EP',
    label: 'EP · Room Only',
    description: 'European Plan — Suite accommodation only',
    defaultSupplement: 0,
  },
  CP: {
    code: 'CP',
    label: 'CP · Bed & Breakfast',
    description: 'Continental Plan — Includes Royal Breakfast Buffet',
    defaultSupplement: 650,
  },
  MAP: {
    code: 'MAP',
    label: 'MAP · Half Board',
    description: 'Modified American Plan — Breakfast + Lunch or Dinner',
    defaultSupplement: 1450,
  },
  AP: {
    code: 'AP',
    label: 'AP · Full Board',
    description: 'American Plan — Breakfast, Lunch & Dinner included',
    defaultSupplement: 2250,
  },
};

export const BANQUET_LAYOUTS: Record<
  BanquetLayoutId,
  { id: BanquetLayoutId; name: string; capacity: number; dimensions: string; idealFor: string }
> = {
  theatre: {
    id: 'theatre',
    name: 'Theatre Style',
    capacity: 500,
    dimensions: '8,400 sq. ft. · Column-free',
    idealFor: 'Corporate Summits & Keynotes',
  },
  cluster: {
    id: 'cluster',
    name: 'Cluster Banquet',
    capacity: 350,
    dimensions: '8,400 sq. ft. · 35 Round Tables',
    idealFor: 'Royal Weddings & Seated Dinners',
  },
  floating: {
    id: 'floating',
    name: 'Reception Floating',
    capacity: 700,
    dimensions: '8,400 sq. ft. + Lawn Spillover',
    idealFor: 'Grand Receptions & Cocktail Galas',
  },
  boardroom: {
    id: 'boardroom',
    name: 'U-Shape Boardroom',
    capacity: 120,
    dimensions: 'Executive Acoustic Partition',
    idealFor: 'Diplomatic Meets & Conferences',
  },
};

export const CATERING_TIERS: Record<
  CateringTierId,
  { id: CateringTierId; name: string; perPlate: number; summary: string }
> = {
  royal_veg: {
    id: 'royal_veg',
    name: 'Royal Vegetarian Feast',
    perPlate: 1150,
    summary: '4 Starters · 7 Mains · Live Chaat · Artisan Mithai',
  },
  heritage_nonveg: {
    id: 'heritage_nonveg',
    name: 'Heritage Bengali & North Indian',
    perPlate: 1550,
    summary: '5 Starters · Bhetki, Kosha Mangsho & Tandoor · Dessert Bar',
  },
  maharaja_grand: {
    id: 'maharaja_grand',
    name: 'Maharaja Signature Gala',
    perPlate: 2100,
    summary: 'Live Tripuri Royal Counter · Global Mains · Mocktail Sommelier',
  },
};

export const DECOR_TIERS: Record<
  DecorTierId,
  { id: DecorTierId; name: string; price: number; summary: string }
> = {
  classic_floral: {
    id: 'classic_floral',
    name: 'Classic Ivory & Brass Floral',
    price: 35000,
    summary: 'Stage backdrop, warm chandelier dimming, table florals',
  },
  imperial_chandelier: {
    id: 'imperial_chandelier',
    name: 'Imperial Chandelier & Candlelight',
    price: 68000,
    summary: 'Candelabra centerpieces, acoustic lighting rig, entrance arches',
  },
  royal_mandap: {
    id: 'royal_mandap',
    name: 'Royal Wedding Mandap & Production',
    price: 125000,
    summary: 'Custom architectural mandap, fresh jasmine & marigold canopy, LED wall',
  },
};

export const HALL_RENTAL_BY_SLOT: Record<BanquetSlot, number> = {
  Morning: 65000,
  Evening: 85000,
  'Full Day': 135000,
};

/**
 * Formats an INR currency value using the authentic Indian numbering system (e.g. ₹1,24,500).
 */
export function formatINR(amount: number): string {
  const rounded = Math.round(amount);
  const isNegative = rounded < 0;
  const absVal = Math.abs(rounded);
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(absVal);
  return `${isNegative ? '-' : ''}₹${formatted}`;
}

/**
 * Calculates number of nights between two YYYY-MM-DD dates (minimum 1).
 */
export function calculateNights(checkIn: string, checkOut: string): number {
  const start = new Date(`${checkIn}T00:00:00`);
  const end = new Date(`${checkOut}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 1;
  }
  const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, diffDays);
}

/**
 * Advances a YYYY-MM-DD business date by N calendar days cleanly in UTC.
 */
export function advanceBusinessDate(isoDate: string, days = 1): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return isoDate;
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes nightly rate including Meal Plan supplement from a RatePlanConfig or fallback.
 */
export function calculateRateWithMealPlan(
  baseRate: number,
  mealPlan: MealPlan,
  ratePlan?: RatePlanConfig
): number {
  if (mealPlan === 'EP') return baseRate;
  if (mealPlan === 'CP') return baseRate + (ratePlan?.cpSupplement ?? MEAL_PLAN_INFO.CP.defaultSupplement);
  if (mealPlan === 'MAP') return baseRate + (ratePlan?.mapSupplement ?? MEAL_PLAN_INFO.MAP.defaultSupplement);
  return baseRate + (ratePlan?.apSupplement ?? MEAL_PLAN_INFO.AP.defaultSupplement);
}

/**
 * Indian Hotel GST slab:
 * - 12% GST for declared room tariff <= ₹7,500/night
 * - 18% GST for declared room tariff > ₹7,500/night
 */
export function getRoomGstRate(nightlyTariff: number, threshold = 7500): number {
  return nightlyTariff > threshold ? 18 : 12;
}

export interface RoomBookingCalculation {
  nights: number;
  roomBase: number;
  addonsTotal: number;
  taxableSubtotal: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  totalGst: number;
  grandTotal: number;
}

export function calculateRoomBookingTotals(
  nightlyTariff: number,
  nights: number,
  selectedAddonIds: BookingAddon['id'][]
): RoomBookingCalculation {
  const safeNights = Math.max(1, nights);
  const roomBase = nightlyTariff * safeNights;
  const addonsTotal = selectedAddonIds.reduce((sum, id) => {
    const addon = BOOKING_ADDONS.find((a) => a.id === id);
    if (!addon) return sum;
    return sum + (addon.perNight ? addon.price * safeNights : addon.price);
  }, 0);

  const gstRate = getRoomGstRate(nightlyTariff);
  const roomGst = Math.round((roomBase * gstRate) / 100);
  const addonsGst = Math.round((addonsTotal * 5) / 100);
  const totalGst = roomGst + addonsGst;
  const cgst = Math.round(totalGst / 2);
  const sgst = totalGst - cgst;
  const taxableSubtotal = roomBase + addonsTotal;

  return {
    nights: safeNights,
    roomBase,
    addonsTotal,
    taxableSubtotal,
    gstRate,
    cgst,
    sgst,
    totalGst,
    grandTotal: taxableSubtotal + totalGst,
  };
}

export interface FnbOrderCalculation {
  subtotal: number;
  discountPct: number;
  discountAmount: number;
  taxableAmount: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  gstAmount: number;
  total: number;
}

/**
 * Standard Indian Restaurant / In-Room Dining F&B GST is 5% (2.5% CGST + 2.5% SGST).
 */
export function calculateFnbOrderTotals(items: CartItem[], discountPct = 0): FnbOrderCalculation {
  const rawSubtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const safeDiscountPct = Math.max(0, Math.min(50, discountPct));
  const discountAmount = Math.round((rawSubtotal * safeDiscountPct) / 100);
  const taxableAmount = Math.max(0, rawSubtotal - discountAmount);
  const gstRate = 5;
  const gstAmount = Math.round((taxableAmount * gstRate) / 100);
  const cgst = Math.round(gstAmount / 2);
  const sgst = gstAmount - cgst;
  return {
    subtotal: rawSubtotal,
    discountPct: safeDiscountPct,
    discountAmount,
    taxableAmount,
    gstRate,
    cgst,
    sgst,
    gstAmount,
    total: taxableAmount + gstAmount,
  };
}

export interface BanquetEstimate {
  hallRental: number;
  cateringCost: number;
  decorCost: number;
  subtotal: number;
  gstAmount: number;
  grandTotal: number;
  perPlateRate: number;
}

export function calculateBanquetEstimate(params: {
  eventType: BanquetEventType;
  slot: BanquetSlot;
  guestCount: number;
  cateringTier: CateringTierId;
  decorTier: DecorTierId;
}): BanquetEstimate {
  const safeGuests = Math.max(30, params.guestCount);
  const baseHall = HALL_RENTAL_BY_SLOT[params.slot];
  const hallRental = params.eventType === 'Royal Wedding' ? baseHall + 20000 : baseHall;
  const perPlateRate = CATERING_TIERS[params.cateringTier].perPlate;
  const cateringCost = safeGuests * perPlateRate;
  const decorCost = DECOR_TIERS[params.decorTier].price;
  const subtotal = hallRental + cateringCost + decorCost;
  const gstAmount = Math.round(((hallRental + decorCost) * 18) / 100 + (cateringCost * 5) / 100);

  return {
    hallRental,
    cateringCost,
    decorCost,
    subtotal,
    gstAmount,
    grandTotal: subtotal + gstAmount,
    perPlateRate,
  };
}

export function checkBanquetConflict(
  events: BanquetEvent[],
  date: string,
  slot: BanquetSlot
): BanquetEvent | undefined {
  return events.find((ev) => {
    if (ev.date !== date) return false;
    if (ev.slot === 'Full Day' || slot === 'Full Day') return true;
    return ev.slot === slot;
  });
}

export function generateBookingId(sequence: number, prefix = 'AUR'): string {
  const num = 4800 + sequence;
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'HTL';
  return `${cleanPrefix}-2026-${num}`;
}

export function generateKotNumber(sequence: number): string {
  return `KOT-${String(100 + sequence).padStart(4, '0')}`;
}

export function getAvailableCountByCategory(rooms: Room[], categoryId: RoomCategoryId): number {
  return rooms.filter((r) => r.categoryId === categoryId && r.status === 'vacant_clean').length;
}

export interface RoomFolioSummary {
  roomSubtotal: number;
  roomGst: number;
  fnbSubtotal: number;
  fnbGst: number;
  otherSubtotal: number;
  otherGst: number;
  totalBeforeTax: number;
  totalGst: number;
  grandTotal: number;
  advancePaid: number;
  pendingBalance: number;
}

export function calculateRoomFolioSummary(room: Room): RoomFolioSummary {
  let roomSubtotal = 0;
  let roomGst = 0;
  let fnbSubtotal = 0;
  let fnbGst = 0;
  let otherSubtotal = 0;
  let otherGst = 0;

  for (const charge of room.folioCharges) {
    if (charge.category === 'room') {
      roomSubtotal += charge.amount;
      roomGst += charge.gstAmount;
    } else if (charge.category === 'fnb') {
      fnbSubtotal += charge.amount;
      fnbGst += charge.gstAmount;
    } else {
      otherSubtotal += charge.amount;
      otherGst += charge.gstAmount;
    }
  }

  const totalBeforeTax = Math.max(0, roomSubtotal + fnbSubtotal + otherSubtotal);
  const totalGst = Math.max(0, roomGst + fnbGst + otherGst);
  const grandTotal = Math.max(0, totalBeforeTax + totalGst);
  const advancePaid = room.currentGuest?.advancePaid ?? 0;
  const pendingBalance = Math.max(0, grandTotal - advancePaid);

  return {
    roomSubtotal,
    roomGst,
    fnbSubtotal,
    fnbGst,
    otherSubtotal,
    otherGst,
    totalBeforeTax,
    totalGst,
    grandTotal,
    advancePaid,
    pendingBalance,
  };
}

/**
 * Calculates Hospitality ADR (Average Daily Rate) and RevPAR (Revenue Per Available Room)
 * from currently active/occupied/reserved rooms.
 */
export function calculateAdrAndRevpar(rooms: Room[]): {
  adr: number;
  revpar: number;
  occupiedOrReserved: number;
  nightlyTariffSum: number;
} {
  const totalRooms = rooms.length;
  const activeRooms = rooms.filter(
    (r) => (r.status === 'occupied' || r.status === 'reserved') && r.currentGuest
  );
  const nightlyTariffSum = activeRooms.reduce(
    (sum, r) => sum + (r.currentGuest?.nightlyRate ?? 0),
    0
  );
  const occupiedOrReserved = activeRooms.length;
  const adr = occupiedOrReserved > 0 ? Math.round(nightlyTariffSum / occupiedOrReserved) : 0;
  const revpar = totalRooms > 0 ? Math.round(nightlyTariffSum / totalRooms) : 0;
  return { adr, revpar, occupiedOrReserved, nightlyTariffSum };
}

export interface GstLiabilitySummary {
  outputGst5: number;
  outputGst12: number;
  outputGst18: number;
  totalOutputGst: number;
  totalInputGst: number;
  netGstPayable: number;
  cgstPayable: number;
  sgstPayable: number;
}

export function calculateGstLiabilitySummary(entries: LedgerEntry[]): GstLiabilitySummary {
  let outputGst5 = 0;
  let outputGst12 = 0;
  let outputGst18 = 0;
  let totalInputGst = 0;

  for (const entry of entries) {
    if (entry.type === 'Income') {
      if (entry.gstRate <= 5) outputGst5 += entry.gstAmount;
      else if (entry.gstRate <= 12) outputGst12 += entry.gstAmount;
      else outputGst18 += entry.gstAmount;
    } else {
      totalInputGst += entry.gstAmount;
    }
  }

  const totalOutputGst = outputGst5 + outputGst12 + outputGst18;
  const netGstPayable = Math.max(0, totalOutputGst - totalInputGst);
  const cgstPayable = Math.round(netGstPayable / 2);
  const sgstPayable = netGstPayable - cgstPayable;

  return {
    outputGst5,
    outputGst12,
    outputGst18,
    totalOutputGst,
    totalInputGst,
    netGstPayable,
    cgstPayable,
    sgstPayable,
  };
}

export function calculateInventoryValuation(items: InventoryItem[]): {
  totalValuation: number;
  lowStockCount: number;
  skuCount: number;
} {
  let totalValuation = 0;
  let lowStockCount = 0;
  for (const item of items) {
    totalValuation += item.stock * item.unitCost;
    if (item.stock <= item.reorderLevel) {
      lowStockCount += 1;
    }
  }
  return {
    totalValuation: Math.round(totalValuation),
    lowStockCount,
    skuCount: items.length,
  };
}

export function generateLedgerCsv(entries: LedgerEntry[]): string {
  const headers = [
    'Voucher No',
    'Date',
    'Type',
    'Category',
    'Description',
    'Payment Mode',
    'Base Amount (INR)',
    'GST Rate (%)',
    'GST Amount (INR)',
    'Total Amount (INR)',
  ];
  const escapeCsv = (val: string | number) => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const rows = entries.map((e) =>
    [
      e.voucherNo,
      e.date,
      e.type,
      e.category,
      e.description,
      e.paymentMode,
      e.baseAmount,
      e.gstRate,
      e.gstAmount,
      e.totalAmount,
    ]
      .map(escapeCsv)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

export interface DashboardKpis {
  roomRevenue: number;
  fnbRevenue: number;
  banquetRevenue: number;
  totalRevenue: number;
  occupiedCount: number;
  totalRooms: number;
  occupancyPct: number;
  adr: number;
  revpar: number;
  activeTablesCount: number;
  totalTablesCount: number;
  pendingKotCount: number;
  banquetTodayCount: number;
  lowStockCount: number;
  openMaintenanceCount: number;
  dirtyRoomsCount: number;
}

export function calculateDashboardKpis(state: AurestaState, todayIso?: string): DashboardKpis {
  const roomRevenue = state.rooms.reduce((sum, room) => {
    const roomAndAddons = room.folioCharges
      .filter((c) => c.category !== 'fnb')
      .reduce((acc, c) => acc + c.total, 0);
    return sum + roomAndAddons;
  }, 0);

  const folioFnbRevenue = state.rooms.reduce((sum, room) => {
    return (
      sum +
      room.folioCharges
        .filter((c) => c.category === 'fnb')
        .reduce((acc, c) => acc + c.total, 0)
    );
  }, 0);

  const directSettledFnb = state.settledOrders
    .filter((o) => o.paymentMethod !== 'Room Folio')
    .reduce((sum, o) => sum + o.amount, 0);

  const fnbRevenue = folioFnbRevenue + directSettledFnb;

  const banquetRevenue = state.banquetEvents
    .filter((ev) => ev.status !== 'Inquiry')
    .reduce((sum, ev) => sum + ev.advanceReceived, 0);

  const totalRevenue = roomRevenue + fnbRevenue + banquetRevenue;
  const occupiedCount = state.rooms.filter(
    (r) => r.status === 'occupied' || r.status === 'reserved'
  ).length;
  const totalRooms = state.rooms.length;
  const occupancyPct = totalRooms > 0 ? Math.round((occupiedCount / totalRooms) * 100) : 0;

  const { adr, revpar } = calculateAdrAndRevpar(state.rooms);

  const activeTablesCount = state.tables.filter((t) => t.status !== 'available').length;
  const pendingKotCount = state.kots.filter(
    (k) => k.status === 'new' || k.status === 'preparing'
  ).length;

  const refDate = todayIso ?? state.businessDate ?? new Date().toISOString().slice(0, 10);
  const banquetTodayCount = state.banquetEvents.filter((ev) => ev.date === refDate).length;

  const lowStockCount = (state.inventory ?? []).filter((i) => i.stock <= i.reorderLevel).length;
  const openMaintenanceCount = (state.maintenanceTickets ?? []).filter(
    (t) => t.status !== 'Resolved'
  ).length;
  const dirtyRoomsCount = state.rooms.filter((r) => r.status === 'housekeeping').length;

  return {
    roomRevenue,
    fnbRevenue,
    banquetRevenue,
    totalRevenue,
    occupiedCount,
    totalRooms,
    occupancyPct,
    adr,
    revpar,
    activeTablesCount,
    totalTablesCount: state.tables.length,
    pendingKotCount,
    banquetTodayCount,
    lowStockCount,
    openMaintenanceCount,
    dirtyRoomsCount,
  };
}

export function sanitizePhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits || '919862044500';
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const cleanPhone = sanitizePhoneForWhatsApp(phone);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export function formatBookingWhatsAppMessage(params: {
  bookingId: string;
  guestName: string;
  roomName: string;
  roomNumber: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  grandTotal: number;
  property?: PropertyConfig;
}): string {
  const hotelName = (params.property?.hotelName ?? 'Grand Heritage Hotel').toUpperCase();
  const addressLine = params.property
    ? `${params.property.address}, ${params.property.city}, ${params.property.state} ${params.property.pinCode}`
    : 'Main Heritage Avenue, City Center';
  const phone = params.property?.phone ?? '+91 98620 44500';
  return [
    `*${hotelName}*`,
    addressLine,
    `--------------------------------`,
    `*RESERVATION CONFIRMED*`,
    `Booking ID: *${params.bookingId}*`,
    `Guest: ${params.guestName}`,
    `Suite: ${params.roomName} (Room ${params.roomNumber})`,
    `Check-in: ${params.checkIn} (${params.property?.checkInTime ?? '2:00 PM'})`,
    `Check-out: ${params.checkOut} (${params.property?.checkOutTime ?? '11:00 AM'})`,
    `Stay Duration: ${params.nights} Night${params.nights > 1 ? 's' : ''}`,
    `Total Tariff (Incl. GST): *${formatINR(params.grandTotal)}*`,
    `--------------------------------`,
    `We look forward to welcoming you with timeless comfort and hospitality.`,
    `Concierge Desk: ${phone}`,
  ].join('\n');
}

export function formatFolioWhatsAppMessage(
  room: Room,
  summary: RoomFolioSummary,
  property?: PropertyConfig
): string {
  const guest = room.currentGuest;
  const hotelName = (property?.hotelName ?? 'Grand Heritage Hotel').toUpperCase();
  const gstin = property?.gstin ?? '16AABCA9421K1Z8';
  const sac = property?.sacRoom ?? '996311';
  const city = property?.city ?? 'Agartala';
  return [
    `*${hotelName} — DIGITAL GST FOLIO*`,
    `Room ${room.number} | Ref: ${guest?.bookingId ?? 'WALK-IN'}`,
    `Guest: ${guest?.guestName ?? 'Valued Guest'}`,
    guest?.companyGstin ? `Corporate GSTIN: ${guest.companyGstin}` : `Meal Plan: ${guest?.mealPlan ?? 'EP'}`,
    `--------------------------------`,
    `Room & Stay Charges: ${formatINR(summary.roomSubtotal + summary.otherSubtotal)}`,
    `Dining & In-Room Service: ${formatINR(summary.fnbSubtotal)}`,
    `Total GST: ${formatINR(summary.totalGst)}`,
    `*Grand Total: ${formatINR(summary.grandTotal)}*`,
    `Advance Paid: ${formatINR(summary.advancePaid)}`,
    `*Balance Payable: ${formatINR(summary.pendingBalance)}*`,
    `--------------------------------`,
    `GSTIN: ${gstin} | SAC: ${sac}`,
    `Thank you for staying at ${property?.hotelName ?? 'Grand Heritage Hotel'}, ${city}.`,
  ].join('\n');
}

export function formatBanquetWhatsAppMessage(params: {
  clientName: string;
  eventType: string;
  date: string;
  slot: string;
  layoutName: string;
  guestCount: number;
  cateringName: string;
  decorName: string;
  grandTotal: number;
  referenceCode?: string;
  balanceDue?: number;
  property?: PropertyConfig;
}): string {
  const hotelName = (params.property?.hotelName ?? 'Grand Heritage Hotel').toUpperCase();
  const banquetName = (params.property?.banquetVenueName ?? 'Grand Ballroom & Banquet').toUpperCase();
  const addressLine = params.property
    ? `${params.property.address}, ${params.property.city}, ${params.property.state} ${params.property.pinCode}`
    : 'Main Heritage Avenue, City Center';
  const lines = [
    `*${banquetName} — ${hotelName}*`,
    addressLine,
    `--------------------------------`,
    params.referenceCode ? `Event Ref: *${params.referenceCode}*` : `*BANQUET EVENT INQUIRY*`,
    `Host / Client: ${params.clientName}`,
    `Event: ${params.eventType}`,
    `Date & Slot: ${params.date} (${params.slot})`,
    `Layout: ${params.layoutName} · ${params.guestCount} Guests`,
    `Catering: ${params.cateringName}`,
    `Decor: ${params.decorName}`,
    `Estimated Contract (Incl. GST): *${formatINR(params.grandTotal)}*`,
  ];
  if (typeof params.balanceDue === 'number') {
    lines.push(`Balance Payable: *${formatINR(params.balanceDue)}*`);
  }
  lines.push(
    `--------------------------------`,
    `Our Banquet Director will confirm your bespoke menu tasting shortly.`
  );
  return lines.join('\n');
}

export function formatDailyPnlWhatsAppMessage(
  kpis: DashboardKpis,
  dateLabel: string,
  property?: PropertyConfig
): string {
  const hotelName = (property?.hotelName ?? 'Grand Heritage Hotel').toUpperCase();
  const softwareName = property?.softwareName?.trim() || 'HotelOS Enterprise';
  const city = property?.city ?? 'Agartala';
  return [
    `*${hotelName} — DAILY CLOSING P&L*`,
    `Business Date: ${dateLabel} | ${city}`,
    `--------------------------------`,
    `Occupancy: *${kpis.occupancyPct}%* (${kpis.occupiedCount}/${kpis.totalRooms} Suites)`,
    `ADR: ${formatINR(kpis.adr)} | RevPAR: ${formatINR(kpis.revpar)}`,
    `Room Tariff Revenue: ${formatINR(kpis.roomRevenue)}`,
    `Restaurant & IRD F&B: ${formatINR(kpis.fnbRevenue)}`,
    `Banquet Collections: ${formatINR(kpis.banquetRevenue)}`,
    `--------------------------------`,
    `*TOTAL GROSS REVENUE: ${formatINR(kpis.totalRevenue)}*`,
    `Active Dining Tables: ${kpis.activeTablesCount}/${kpis.totalTablesCount}`,
    `Pending Kitchen KOTs: ${kpis.pendingKotCount}`,
    `Auto-dispatched via ${softwareName}.`,
  ].join('\n');
}
