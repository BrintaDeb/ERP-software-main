/**
 * Master Per-Client Feature & Module Lock / Unlock Paywall Catalog
 * + Developer-Assignable ERP Models.
 *
 * INVARIANT: Front Office PMS (`rooms`) is ALWAYS unlocked for every hotel.
 * Every other ERP module and enterprise add-on is individually lockable per client hotel
 * or assigned via a Developer ERP Model preset with transparent INR unlock pricing.
 */

import { OSModule } from '../types/hotel';

export type LockableFeatureKey =
  | 'rooms'
  | 'housekeeping'
  | 'channels'
  | 'pos'
  | 'concierge'
  | 'banquet'
  | 'crm'
  | 'finance'
  | 'inventory'
  | 'whatsapp'
  | 'chain_crs'
  | 'payment_gateway'
  | 'staff_id_payroll'
  | 'loyalty_lifecycle'
  | 'hardware_bridge'
  | 'ai_copilot';

export type ErpModelPresetId =
  | 'front_office_base'
  | 'hotel_core'
  | 'banquet_suite'
  | 'resort_pro'
  | 'enterprise_full'
  | 'custom';

export interface ErpModelPreset {
  id: Exclude<ErpModelPresetId, 'custom'>;
  name: string;
  tagline: string;
  audience: string;
  unlockedFeatures: LockableFeatureKey[];
}

export const ALWAYS_UNLOCKED_FEATURES: readonly LockableFeatureKey[] = ['rooms'] as const;

export function isAlwaysUnlockedFeature(key: LockableFeatureKey): boolean {
  return ALWAYS_UNLOCKED_FEATURES.includes(key);
}

export const ERP_MODEL_PRESETS: ErpModelPreset[] = [
  {
    id: 'front_office_base',
    name: 'Front Office PMS Base',
    tagline: 'Core Front Office PMS only (always unlocked)',
    audience: 'Guest houses & starter properties',
    unlockedFeatures: ['rooms'],
  },
  {
    id: 'hotel_core',
    name: 'Hotel Core Operations',
    tagline: 'PMS, Housekeeping, Restaurant POS, Stores & Night Audit',
    audience: 'Boutique & business hotels',
    unlockedFeatures: ['rooms', 'housekeeping', 'pos', 'finance', 'inventory'],
  },
  {
    id: 'banquet_suite',
    name: 'Banquet & Wedding Model',
    tagline: 'PMS, Banquet BEO, Catering POS, Payment Links & WhatsApp',
    audience: 'Wedding lawns & convention halls',
    unlockedFeatures: ['rooms', 'banquet', 'pos', 'payment_gateway', 'whatsapp'],
  },
  {
    id: 'resort_pro',
    name: 'Resort & OTA Pro Model',
    tagline: 'Full operations + OTA Channel Manager, QR Concierge, CRM & Loyalty',
    audience: 'Full-service hotels & luxury resorts',
    unlockedFeatures: [
      'rooms',
      'housekeeping',
      'channels',
      'pos',
      'concierge',
      'crm',
      'finance',
      'inventory',
      'whatsapp',
      'loyalty_lifecycle',
    ],
  },
  {
    id: 'enterprise_full',
    name: 'Enterprise Chain Suite (All 16)',
    tagline: 'Every module unlocked including CRS, Staff ID, Hardware & AI Copilot',
    audience: 'Multi-property chains & flagship hotels',
    unlockedFeatures: [
      'rooms',
      'housekeeping',
      'channels',
      'pos',
      'concierge',
      'banquet',
      'crm',
      'finance',
      'inventory',
      'whatsapp',
      'chain_crs',
      'payment_gateway',
      'staff_id_payroll',
      'loyalty_lifecycle',
      'hardware_bridge',
      'ai_copilot',
    ],
  },
];

export function getErpModelPreset(id: string | undefined | null): ErpModelPreset | null {
  if (!id) return null;
  return ERP_MODEL_PRESETS.find((p) => p.id === id) ?? null;
}

export function getErpModelLabel(id: string | undefined | null): string {
  const preset = getErpModelPreset(id);
  if (preset) return preset.name;
  return 'Custom Assigned Model';
}

export function buildEntitlementsForErpModel(
  modelId: Exclude<ErpModelPresetId, 'custom'>
): ClientFeatureEntitlementMap {
  const map = createAllLockedEntitlements();
  const preset = getErpModelPreset(modelId);
  if (preset) {
    for (const key of preset.unlockedFeatures) {
      map[key] = true;
    }
  }
  // Guarantee Front Office PMS is always unlocked
  map.rooms = true;
  return map;
}

export interface LockableFeatureSpec {
  key: LockableFeatureKey;
  label: string;
  shortLabel: string;
  category: 'Core Operations' | 'Revenue & Guest' | 'Enterprise Add-On';
  osModule: OSModule;
  monthlyPriceInr: number;
  oneTimePriceInr: number;
  alwaysIncluded?: boolean;
  description: string;
  capabilities: string[];
}

export const FEATURE_UNLOCK_CATALOG: LockableFeatureSpec[] = [
  {
    key: 'rooms',
    label: 'Front Office PMS & Room Tape Chart',
    shortLabel: 'Front Office PMS',
    category: 'Core Operations',
    osModule: 'rooms',
    monthlyPriceInr: 0,
    oneTimePriceInr: 0,
    alwaysIncluded: true,
    description: 'Live Room Rack, Tape Chart, Walk-In/Reservation Check-In, Split Folios, and KYC Vault. Always unlocked.',
    capabilities: ['Interactive Room Rack & 7-Day Tape Chart', 'AES-256 Encrypted Guest KYC Vault', 'Split Billing & Advance Folios'],
  },
  {
    key: 'housekeeping',
    label: 'Housekeeping & MEP Maintenance',
    shortLabel: 'Housekeeping',
    category: 'Core Operations',
    osModule: 'housekeeping',
    monthlyPriceInr: 999,
    oneTimePriceInr: 9999,
    description: 'Room turnaround dispatch, linen tracking, Lost & Found log, and MEP work orders.',
    capabilities: ['Dirty-to-Inspected Turnaround SLA', 'Attendant Dispatch & Priority Tags', 'MEP Maintenance & Lost-Found Log'],
  },
  {
    key: 'channels',
    label: 'Channel Manager & Dynamic OTA Yield',
    shortLabel: 'Channel Manager',
    category: 'Revenue & Guest',
    osModule: 'channels',
    monthlyPriceInr: 1999,
    oneTimePriceInr: 19999,
    description: '2-way OTA rate parity, Booking.com/MakeMyTrip webhook sync, and occupancy-driven BAR rules.',
    capabilities: ['Live OTA Rate & Inventory Sync', 'HMAC-Verified OTA Booking Webhooks', 'Automated Dynamic Yield Pricing'],
  },
  {
    key: 'pos',
    label: 'Restaurant POS, Menu Manager & Live KDS',
    shortLabel: 'POS & Kitchen KDS',
    category: 'Core Operations',
    osModule: 'pos',
    monthlyPriceInr: 1999,
    oneTimePriceInr: 19999,
    description: 'Table billing, live Kitchen Display System, 80mm thermal KOTs, and real-time Out-of-Stock menu sync.',
    capabilities: ['Multi-Outlet POS & Table Map', 'Live Kitchen Display System (KDS)', 'Instant Menu & Out-of-Stock Control'],
  },
  {
    key: 'concierge',
    label: 'In-Room QR Concierge & Room Service',
    shortLabel: 'QR Concierge',
    category: 'Revenue & Guest',
    osModule: 'concierge',
    monthlyPriceInr: 1299,
    oneTimePriceInr: 12999,
    description: 'Scan-to-order in-room dining QR menu, housekeeping request desk, and SLA response board.',
    capabilities: ['Per-Room Printable QR Codes', 'Direct In-Room Dining Cart to KDS', 'Guest Request SLA Tracking'],
  },
  {
    key: 'banquet',
    label: 'Banquet, Wedding & BEO Event Engine',
    shortLabel: 'Banquet & BEO',
    category: 'Revenue & Guest',
    osModule: 'banquet',
    monthlyPriceInr: 2499,
    oneTimePriceInr: 24999,
    description: 'Hall booking calendar, Banquet Event Orders, 3-stage milestone billing, and floor-plan SVG.',
    capabilities: ['Multi-Hall Conflict-Free Calendar', '3-Stage Advance Milestone Billing', 'Printable BEO & Seating Floor Plan'],
  },
  {
    key: 'crm',
    label: 'Guest CRM, Corporate B2B & AR Aging',
    shortLabel: 'Guest CRM & B2B',
    category: 'Revenue & Guest',
    osModule: 'crm',
    monthlyPriceInr: 1499,
    oneTimePriceInr: 14999,
    description: 'VIP guest profiles, corporate BTC accounts, credit limits, and 30/60/90-day AR aging.',
    capabilities: ['Repeat Guest History & Preferences', 'Corporate Credit Limits & GST Profiles', 'Automated AR Aging Ledger'],
  },
  {
    key: 'finance',
    label: 'Night Audit, GST e-Invoice & TallyPrime',
    shortLabel: 'Night Audit & GST',
    category: 'Core Operations',
    osModule: 'finance',
    monthlyPriceInr: 1999,
    oneTimePriceInr: 19999,
    description: 'One-click Night Audit rollover, GSTR-1/IRN QR invoices, cashier shifts, and TallyPrime XML.',
    capabilities: ['Automated Business Date Rollover', 'GST Tax Invoice & IRN QR Generator', 'TallyPrime XML & CSV Export'],
  },
  {
    key: 'inventory',
    label: 'Stores, Purchase Orders, GRN & Recipe BOM',
    shortLabel: 'Stores & GRN',
    category: 'Core Operations',
    osModule: 'inventory',
    monthlyPriceInr: 1299,
    oneTimePriceInr: 12999,
    description: 'Department stock ledger, auto-PO reorder alerts, vendor GRN, and POS recipe auto-deduction.',
    capabilities: ['Recipe BOM Auto Stock Deduction', 'Low-Stock Reorder Automation', 'Vendor Master & GRN Receiving'],
  },
  {
    key: 'whatsapp',
    label: 'WhatsApp Desk & Guest Alert Dispatch',
    shortLabel: 'WhatsApp Desk',
    category: 'Revenue & Guest',
    osModule: 'whatsapp',
    monthlyPriceInr: 999,
    oneTimePriceInr: 9999,
    description: 'Automated booking confirmations, e-folios, payment links, and owner shift digests.',
    capabilities: ['Booking & Check-In Vouchers', 'Owner Night Audit & Shift Briefs', 'Dispatch Log & Custom Triggers'],
  },
  {
    key: 'chain_crs',
    label: 'Multi-Property Chain Dashboard & CRS',
    shortLabel: 'Chain & CRS',
    category: 'Enterprise Add-On',
    osModule: 'enterprise',
    monthlyPriceInr: 3499,
    oneTimePriceInr: 34999,
    description: 'Consolidated occupancy/revenue across all branches plus cross-property Central Reservations.',
    capabilities: ['Chain-Wide Consolidated KPIs', 'Branch Performance Comparison', 'Cross-Property CRS Booking Desk'],
  },
  {
    key: 'payment_gateway',
    label: 'Payment Gateway & Auto-Reconciliation',
    shortLabel: 'Payment Gateway',
    category: 'Enterprise Add-On',
    osModule: 'enterprise',
    monthlyPriceInr: 1499,
    oneTimePriceInr: 14999,
    description: 'Razorpay/Cashfree/Stripe payment links, instant folio auto-posting, and refund ledger.',
    capabilities: ['Room & Banquet Payment Links', 'Verified Auto-Reconciliation to Folio', 'One-Click Refund Tracking'],
  },
  {
    key: 'staff_id_payroll',
    label: 'IDS Next Staff ID Scanner, Badges & Payroll',
    shortLabel: 'Staff ID & Payroll',
    category: 'Enterprise Add-On',
    osModule: 'enterprise',
    monthlyPriceInr: 1499,
    oneTimePriceInr: 14999,
    description: 'Camera ID card scanner, cryptographic HMAC staff badges, shift attendance, and payroll slips.',
    capabilities: ['Live Camera/Photo ID Card Scanner', 'HMAC-Signed QR Smart Staff Badges', 'Incentives & Monthly Salary Slips'],
  },
  {
    key: 'loyalty_lifecycle',
    label: 'Guest Lifecycle Automation & Loyalty CRM',
    shortLabel: 'Loyalty & Lifecycle',
    category: 'Enterprise Add-On',
    osModule: 'enterprise',
    monthlyPriceInr: 1299,
    oneTimePriceInr: 12999,
    description: 'Automated pre-arrival, in-stay pulse, post-checkout review triggers, and loyalty point tiers.',
    capabilities: ['Pre-Arrival & Post-Stay Automations', 'Silver/Gold/Platinum Points Engine', 'Instant Loyalty Voucher Redemption'],
  },
  {
    key: 'hardware_bridge',
    label: 'Hardware Bridge (RFID Locks, EPABX & Barcode)',
    shortLabel: 'Hardware Bridge',
    category: 'Enterprise Add-On',
    osModule: 'enterprise',
    monthlyPriceInr: 1999,
    oneTimePriceInr: 19999,
    description: 'RFID keycard encoder, EPABX wake-up/call billing, and barcode/weigh-scale POS & GRN bridge.',
    capabilities: ['RFID Guest & Master Keycard Encoder', 'EPABX Call Accounting & Wake-Up', 'Barcode & Weigh-Scale Scanner'],
  },
  {
    key: 'ai_copilot',
    label: 'AI Executive Copilot & Review Responder',
    shortLabel: 'AI Copilot',
    category: 'Enterprise Add-On',
    osModule: 'enterprise',
    monthlyPriceInr: 2499,
    oneTimePriceInr: 24999,
    description: 'AI GM briefings, anomaly audits, multilingual review replies, and guest concierge intelligence.',
    capabilities: ['Executive Daily Revenue Briefings', 'Multilingual Review Responder', '24x7 Guest AI Concierge'],
  },
];

export type ClientFeatureEntitlementMap = Record<LockableFeatureKey, boolean>;

export function createAllLockedEntitlements(): ClientFeatureEntitlementMap {
  const map = {} as ClientFeatureEntitlementMap;
  for (const item of FEATURE_UNLOCK_CATALOG) {
    map[item.key] = isAlwaysUnlockedFeature(item.key);
  }
  return map;
}

export function createAllUnlockedEntitlements(): ClientFeatureEntitlementMap {
  const map = {} as ClientFeatureEntitlementMap;
  for (const item of FEATURE_UNLOCK_CATALOG) {
    map[item.key] = true;
  }
  return map;
}

export function getFeatureSpec(key: LockableFeatureKey): LockableFeatureSpec {
  const found = FEATURE_UNLOCK_CATALOG.find((f) => f.key === key);
  if (!found) {
    throw new Error(`Unknown feature key: ${key}`);
  }
  return found;
}

export function mapOsModuleToFeatureKey(mod: OSModule): LockableFeatureKey | null {
  switch (mod) {
    case 'rooms':
    case 'housekeeping':
    case 'channels':
    case 'pos':
    case 'concierge':
    case 'banquet':
    case 'crm':
    case 'finance':
    case 'inventory':
    case 'whatsapp':
      return mod;
    case 'dashboard':
    case 'settings':
    case 'enterprise':
      return null;
  }
}

export interface EntitlementBillingSummary {
  unlockedCount: number;
  lockedCount: number;
  totalCatalogCount: number;
  monthlyAddOnTotalInr: number;
  annualDiscountedTotalInr: number;
  oneTimeTotalInr: number;
  unlockedKeys: LockableFeatureKey[];
  lockedKeys: LockableFeatureKey[];
}

export function computeEntitlementBilling(
  entitlements: Partial<ClientFeatureEntitlementMap>
): EntitlementBillingSummary {
  const unlockedKeys: LockableFeatureKey[] = [];
  const lockedKeys: LockableFeatureKey[] = [];
  let monthlyAddOnTotalInr = 0;
  let oneTimeTotalInr = 0;

  for (const spec of FEATURE_UNLOCK_CATALOG) {
    if (isAlwaysUnlockedFeature(spec.key) || entitlements[spec.key] === true) {
      unlockedKeys.push(spec.key);
      monthlyAddOnTotalInr += spec.monthlyPriceInr;
      oneTimeTotalInr += spec.oneTimePriceInr;
    } else {
      lockedKeys.push(spec.key);
    }
  }

  // 20% annual discount
  const annualDiscountedTotalInr = Math.round(monthlyAddOnTotalInr * 12 * 0.8);

  return {
    unlockedCount: unlockedKeys.length,
    lockedCount: lockedKeys.length,
    totalCatalogCount: FEATURE_UNLOCK_CATALOG.length,
    monthlyAddOnTotalInr,
    annualDiscountedTotalInr,
    oneTimeTotalInr,
    unlockedKeys,
    lockedKeys,
  };
}

export function isFeatureAccessible(
  entitlements: Partial<ClientFeatureEntitlementMap>,
  featureKey: LockableFeatureKey,
  opts?: { subscriptionStatus?: 'Active' | 'Trial' | 'Past Due' | 'Suspended'; ownerBypass?: boolean }
): { allowed: boolean; reason: 'unlocked' | 'owner_bypass' | 'subscription_suspended' | 'feature_locked' } {
  // Front Office PMS is ALWAYS unlocked unconditionally
  if (isAlwaysUnlockedFeature(featureKey)) {
    return { allowed: true, reason: 'unlocked' };
  }
  if (opts?.ownerBypass) {
    return { allowed: true, reason: 'owner_bypass' };
  }
  if (opts?.subscriptionStatus === 'Suspended') {
    return { allowed: false, reason: 'subscription_suspended' };
  }
  if (entitlements[featureKey] === true) {
    return { allowed: true, reason: 'unlocked' };
  }
  return { allowed: false, reason: 'feature_locked' };
}
