import {
  ClientFeatureEntitlementMap,
  createAllLockedEntitlements,
  createAllUnlockedEntitlements,
  FEATURE_UNLOCK_CATALOG,
  isAlwaysUnlockedFeature,
  LockableFeatureKey,
} from './featurePaywallEngine';

export type ErpSubscriptionTierId = 'starter' | 'growth' | 'enterprise';
export type SubscriptionBillingCycle = 'monthly' | 'annual';

export interface ErpSubscriptionTierSpec {
  id: ErpSubscriptionTierId;
  name: string;
  badge?: string;
  audience: string;
  tagline: string;
  monthlyPriceInr: number;
  annualMonthlyEquivalentInr: number;
  annualTotalInr: number;
  maxSelectableServices: number; // In addition to always-included Front Office PMS
  allServicesIncluded: boolean;
  maxRoomsLabel: string;
  maxPropertiesLabel: string;
  staffSeatsLabel: string;
  storageLabel: string;
  supportSlaLabel: string;
  highlights: string[];
}

export interface ErpTierComparisonRow {
  id: string;
  category: 'Capacity & Scale' | 'Software Services' | 'Operations & Security' | 'Support & SLA';
  feature: string;
  starter: string;
  growth: string;
  enterprise: string;
}

export const SELECTABLE_SERVICE_KEYS: LockableFeatureKey[] = FEATURE_UNLOCK_CATALOG.filter(
  (s) => !isAlwaysUnlockedFeature(s.key)
).map((s) => s.key);

export const TOTAL_SELECTABLE_SERVICES = SELECTABLE_SERVICE_KEYS.length; // 15

export const ERP_SUBSCRIPTION_TIERS: ErpSubscriptionTierSpec[] = [
  {
    id: 'starter',
    name: 'Starter',
    audience: 'For boutique stays, lodges & guest houses',
    tagline: 'Front Office PMS always included plus your choice of any 4 ERP services.',
    monthlyPriceInr: 9999,
    annualMonthlyEquivalentInr: 7999,
    annualTotalInr: 95988,
    maxSelectableServices: 4,
    allServicesIncluded: false,
    maxRoomsLabel: 'Up to 35 rooms',
    maxPropertiesLabel: '1 property',
    staffSeatsLabel: 'Up to 15 staff seats',
    storageLabel: '5 GB encrypted storage',
    supportSlaLabel: 'Email & WhatsApp desk (24h)',
    highlights: [
      'Front Office PMS & Tape Chart included',
      'Any 4 of 15 ERP modules (swap anytime)',
      'Custom hotel dashboard & encrypted backups',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    badge: 'Most Popular',
    audience: 'For full-service hotels, resorts & banquet venues',
    tagline: 'Front Office PMS plus your choice of any 9 services across F&B, OTA & finance.',
    monthlyPriceInr: 17999,
    annualMonthlyEquivalentInr: 14399,
    annualTotalInr: 172788,
    maxSelectableServices: 9,
    allServicesIncluded: false,
    maxRoomsLabel: 'Up to 120 rooms',
    maxPropertiesLabel: 'Up to 2 properties',
    staffSeatsLabel: 'Up to 60 staff seats',
    storageLabel: '25 GB encrypted storage',
    supportSlaLabel: 'Priority phone & WhatsApp (4h)',
    highlights: [
      'Front Office PMS & Tape Chart included',
      'Any 9 of 15 ERP modules (F&B, OTA, GST & more)',
      'Priority onboarding & 4h support desk',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    audience: 'For luxury resorts, convention hotels & chains',
    tagline: 'All 16 ERP services unlocked with unlimited branch scaling and hardware bridges.',
    monthlyPriceInr: 32999,
    annualMonthlyEquivalentInr: 26399,
    annualTotalInr: 316788,
    maxSelectableServices: TOTAL_SELECTABLE_SERVICES,
    allServicesIncluded: true,
    maxRoomsLabel: 'Unlimited rooms',
    maxPropertiesLabel: 'Unlimited branches (CRS)',
    staffSeatsLabel: 'Unlimited staff seats',
    storageLabel: '100 GB encrypted storage',
    supportSlaLabel: 'Dedicated engineer & 99.95% SLA',
    highlights: [
      'All 16 ERP modules unlocked permanently',
      'Unlimited rooms, branches (CRS) & staff',
      'Hardware bridges, AI Copilot & dedicated SLA',
    ],
  },
];

export const ERP_TIER_COMPARISON_ROWS: ErpTierComparisonRow[] = [
  {
    id: 'rooms_limit',
    category: 'Capacity & Scale',
    feature: 'Room Inventory Limit',
    starter: 'Up to 35 rooms',
    growth: 'Up to 120 rooms',
    enterprise: 'Unlimited rooms',
  },
  {
    id: 'properties_limit',
    category: 'Capacity & Scale',
    feature: 'Properties / Branches',
    starter: '1 property',
    growth: 'Up to 2 properties',
    enterprise: 'Unlimited branches (CRS)',
  },
  {
    id: 'staff_seats',
    category: 'Capacity & Scale',
    feature: 'Staff Operator Logins',
    starter: 'Up to 15 seats',
    growth: 'Up to 60 seats',
    enterprise: 'Unlimited seats',
  },
  {
    id: 'pms_always',
    category: 'Software Services',
    feature: 'Front Office PMS, Tape Chart & KYC Vault',
    starter: 'Always Included',
    growth: 'Always Included',
    enterprise: 'Always Included',
  },
  {
    id: 'service_slots',
    category: 'Software Services',
    feature: 'Pick-Your-Own ERP Services',
    starter: 'Any 4 of 15 services',
    growth: 'Any 9 of 15 services',
    enterprise: 'All 15 services included',
  },
  {
    id: 'service_swapping',
    category: 'Software Services',
    feature: 'Swap Services Inside Software',
    starter: 'Self-service anytime',
    growth: 'Self-service anytime',
    enterprise: 'All unlocked permanently',
  },
  {
    id: 'banquet_pos',
    category: 'Software Services',
    feature: 'POS, Kitchen KDS, Menu Manager & Banquet BEO',
    starter: 'Pick via 4 slots',
    growth: 'Pick via 9 slots',
    enterprise: 'Included by default',
  },
  {
    id: 'ota_yield',
    category: 'Software Services',
    feature: 'Channel Manager, OTA Webhooks & Dynamic BAR',
    starter: 'Pick via 4 slots',
    growth: 'Pick via 9 slots',
    enterprise: 'Included by default',
  },
  {
    id: 'gst_tally',
    category: 'Software Services',
    feature: 'Night Audit, GST e-Invoice IRN & TallyPrime',
    starter: 'Pick via 4 slots',
    growth: 'Pick via 9 slots',
    enterprise: 'Included by default',
  },
  {
    id: 'staff_id_hardware',
    category: 'Software Services',
    feature: 'IDS Next Staff ID, Hardware Bridge & AI Copilot',
    starter: 'Pick via 4 slots',
    growth: 'Pick via 9 slots',
    enterprise: 'Included by default',
  },
  {
    id: 'custom_dashboard',
    category: 'Operations & Security',
    feature: 'Per-Hotel Customizable Dashboard Studio',
    starter: '5 presets + custom layout',
    growth: '5 presets + custom layout',
    enterprise: '5 presets + JSON chain clone',
  },
  {
    id: 'security_vault',
    category: 'Operations & Security',
    feature: 'AES-256 Offline DB, Cloud Rules & Signed Sessions',
    starter: '5 GB encrypted storage',
    growth: '25 GB encrypted storage',
    enterprise: '100 GB encrypted storage',
  },
  {
    id: 'white_label',
    category: 'Operations & Security',
    feature: 'White-Label Brand, Invoices & Android PWA/APK',
    starter: 'Property branding + PWA',
    growth: 'Full white-label + APK kit',
    enterprise: 'Chain white-label + custom domain',
  },
  {
    id: 'support_sla',
    category: 'Support & SLA',
    feature: 'Support Response & Uptime SLA',
    starter: 'Email & WhatsApp (24h)',
    growth: 'Priority phone & WhatsApp (4h)',
    enterprise: 'Dedicated engineer · 99.95% SLA',
  },
];

export function normalizeSubscriptionTier(raw?: string | null): ErpSubscriptionTierId {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'enterprise' || val === 'chain' || val === 'pro_chain') return 'enterprise';
  if (val === 'growth' || val === 'pro' || val === 'resort_pro') return 'growth';
  return 'starter';
}

export function getTierSpec(tierId: ErpSubscriptionTierId): ErpSubscriptionTierSpec {
  return ERP_SUBSCRIPTION_TIERS.find((t) => t.id === tierId) ?? ERP_SUBSCRIPTION_TIERS[0];
}

export function formatTierDisplayName(tierId: ErpSubscriptionTierId): 'Starter' | 'Growth' | 'Enterprise' {
  if (tierId === 'enterprise') return 'Enterprise';
  if (tierId === 'growth') return 'Growth';
  return 'Starter';
}

export function computeTierPricingBreakdown(
  tierId: ErpSubscriptionTierId,
  billingCycle: SubscriptionBillingCycle
): {
  baseAmountInr: number;
  effectiveMonthlyInr: number;
  gstInr: number;
  totalPayableInr: number;
  annualSavingsInr: number;
} {
  const spec = getTierSpec(tierId);
  const baseAmountInr =
    billingCycle === 'annual' ? spec.annualTotalInr : spec.monthlyPriceInr;
  const effectiveMonthlyInr =
    billingCycle === 'annual' ? spec.annualMonthlyEquivalentInr : spec.monthlyPriceInr;
  const gstInr = Math.round(baseAmountInr * 0.18);
  const totalPayableInr = baseAmountInr + gstInr;
  const annualSavingsInr = Math.max(0, spec.monthlyPriceInr * 12 - spec.annualTotalInr);

  return {
    baseAmountInr,
    effectiveMonthlyInr,
    gstInr,
    totalPayableInr,
    annualSavingsInr,
  };
}

export function getRecommendedTierForServiceCount(selectableCount: number): ErpSubscriptionTierId {
  if (selectableCount <= 4) return 'starter';
  if (selectableCount <= 9) return 'growth';
  return 'enterprise';
}

export interface ServiceSelectionValidation {
  valid: boolean;
  tierId: ErpSubscriptionTierId;
  selectedSelectableKeys: LockableFeatureKey[];
  selectedSelectableCount: number;
  maxSelectableServices: number;
  remainingSlots: number;
  recommendedTierId: ErpSubscriptionTierId;
  error?: string;
}

export function validateServiceSelectionForTier(
  tierId: ErpSubscriptionTierId,
  requestedKeys: string[]
): ServiceSelectionValidation {
  const spec = getTierSpec(tierId);
  const validSelectableSet = new Set<string>(SELECTABLE_SERVICE_KEYS);

  const selectedSelectableKeys: LockableFeatureKey[] = [];
  for (const rawKey of requestedKeys) {
    if (rawKey === 'rooms') continue; // Always included, doesn't consume a slot
    if (validSelectableSet.has(rawKey) && !selectedSelectableKeys.includes(rawKey as LockableFeatureKey)) {
      selectedSelectableKeys.push(rawKey as LockableFeatureKey);
    }
  }

  const count = selectedSelectableKeys.length;
  const recommendedTierId = getRecommendedTierForServiceCount(count);

  if (spec.allServicesIncluded) {
    return {
      valid: true,
      tierId,
      selectedSelectableKeys: [...SELECTABLE_SERVICE_KEYS],
      selectedSelectableCount: TOTAL_SELECTABLE_SERVICES,
      maxSelectableServices: TOTAL_SELECTABLE_SERVICES,
      remainingSlots: 0,
      recommendedTierId: 'enterprise',
    };
  }

  if (count > spec.maxSelectableServices) {
    const recSpec = getTierSpec(recommendedTierId);
    return {
      valid: false,
      tierId,
      selectedSelectableKeys,
      selectedSelectableCount: count,
      maxSelectableServices: spec.maxSelectableServices,
      remainingSlots: 0,
      recommendedTierId,
      error: `${spec.name} includes up to ${spec.maxSelectableServices} selectable services (you picked ${count}). Upgrade to ${recSpec.name} to activate all ${count} services.`,
    };
  }

  return {
    valid: true,
    tierId,
    selectedSelectableKeys,
    selectedSelectableCount: count,
    maxSelectableServices: spec.maxSelectableServices,
    remainingSlots: Math.max(0, spec.maxSelectableServices - count),
    recommendedTierId,
  };
}

export function buildEntitlementMapFromSelection(
  tierId: ErpSubscriptionTierId,
  selectedKeys: LockableFeatureKey[]
): ClientFeatureEntitlementMap {
  const spec = getTierSpec(tierId);
  if (spec.allServicesIncluded) {
    return createAllUnlockedEntitlements();
  }
  const map = createAllLockedEntitlements();
  map.rooms = true;
  let added = 0;
  for (const key of selectedKeys) {
    if (key === 'rooms') continue;
    if (SELECTABLE_SERVICE_KEYS.includes(key) && added < spec.maxSelectableServices) {
      map[key] = true;
      added += 1;
    }
  }
  return map;
}
