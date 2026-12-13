export type BuyerPropertyKind = 'Hotel Only' | 'Banquet Only' | 'Hotel + Banquet';

export type SaasSubscriptionTier = 'Starter' | 'Growth' | 'Enterprise' | 'Chain';

export type TenantBillingStatus = 'Active' | 'Trial' | 'Past Due' | 'Suspended';

export interface CapacityEstimatorInput {
  propertyKind: BuyerPropertyKind;
  propertyCount: number;
  roomKeysPerProperty: number;
  banquetHallsPerProperty: number;
  avgOccupancyPct: number;
  banquetEventsPerMonth: number;
  dailyPosOrdersPerProperty: number;
  aiCopilotEnabled: boolean;
}

export interface CapacityEstimateResult {
  totalProperties: number;
  totalKeys: number;
  totalBanquetHalls: number;
  monthlyActiveUsers: {
    staffUsers: number;
    qrInRoomGuests: number;
    directBookingVisitors: number;
    totalMau: number;
  };
  databaseOps: {
    monthlyReads: number;
    monthlyWrites: number;
    monthlyDeletes: number;
    dailyPeakReads: number;
  };
  storageAndBandwidth: {
    monthlyNewStorageGb: number;
    year1CumulativeStorageGb: number;
    monthlyBandwidthGb: number;
  };
  aiAndIntegrations: {
    monthlyAiCalls: number;
    monthlyOtaWebhooks: number;
  };
  economicsInr: {
    estimatedCloudInfraCostInr: number;
    recommendedMonthlyPlanInr: number;
    recommendedAnnualPlanInr: number;
    grossMarginPct: number;
    recommendedTier: SaasSubscriptionTier;
  };
}

export interface SubscriptionTierSpec {
  tier: SaasSubscriptionTier;
  targetSegment: string;
  maxRooms: number;
  maxBanquetHalls: number;
  includedMau: number;
  includedReadsMillions: number;
  includedWritesMillions: number;
  includedStorageGb: number;
  includedBandwidthGb: number;
  includedAiCalls: number;
  monthlyPriceInr: number;
  annualPriceInr: number;
  overagePer100kOpsInr: number;
  overagePerGbStorageInr: number;
  overagePer100AiCallsInr: number;
  estimatedInfraCostInr: number;
}

export interface ManagedSaasTenant {
  id: string;
  licenseKey: string;
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  city: string;
  propertyKind: BuyerPropertyKind;
  roomKeys: number;
  banquetHalls: number;
  tier: SaasSubscriptionTier;
  billingCycle: 'Monthly' | 'Annual';
  status: TenantBillingStatus;
  renewalDate: string;
  createdAt: string;
  usage: {
    activeStaff: number;
    monthlyActiveUsers: number;
    dbReads: number;
    dbWrites: number;
    storageMb: number;
    bandwidthGb: number;
    aiCalls: number;
  };
  modules: {
    pms: boolean;
    pos: boolean;
    banquet: boolean;
    channels: boolean;
    inventory: boolean;
    finance: boolean;
    aiCopilot: boolean;
  };
  assignedErpModelId?: string;
  assignedErpModelLabel?: string;
  unlockedFeatureCount?: number;
  totalFeatureCount?: number;
  monthlyAddonInr?: number;
  pcDeploymentGranted?: boolean;
  pcDeploymentTerminals?: number;
  pcDeploymentProfile?: 'ultra_light_2gb' | 'standard_4gb';
  pcDeploymentDownloads?: number;
  adminCredential?: {
    adminUsername: string;
    passwordUpdatedAt: string | null;
    otpVerifiedPhoneMasked: string | null;
    hasPasswordAssigned?: boolean;
  };
}

export interface TenantInvoiceBreakdown {
  baseSubscriptionInr: number;
  dbOpsOverageInr: number;
  storageOverageInr: number;
  aiOverageInr: number;
  totalUsageOverageInr: number;
  subtotalInr: number;
  gst18Inr: number;
  grandTotalInr: number;
  dbUtilizationPct: number;
  storageUtilizationPct: number;
}

export const SUBSCRIPTION_TIER_CATALOG: Record<SaasSubscriptionTier, SubscriptionTierSpec> = {
  Starter: {
    tier: 'Starter',
    targetSegment: 'Boutique Hotels (up to 25 keys) or Standalone Banquet Hall',
    maxRooms: 25,
    maxBanquetHalls: 1,
    includedMau: 450,
    includedReadsMillions: 1.5,
    includedWritesMillions: 0.45,
    includedStorageGb: 5,
    includedBandwidthGb: 20,
    includedAiCalls: 250,
    monthlyPriceInr: 9999,
    annualPriceInr: 99990,
    overagePer100kOpsInr: 60,
    overagePerGbStorageInr: 45,
    overagePer100AiCallsInr: 120,
    estimatedInfraCostInr: 380,
  },
  Growth: {
    tier: 'Growth',
    targetSegment: 'Mid-Scale Hotels + Banquets (26–60 keys, up to 3 halls)',
    maxRooms: 60,
    maxBanquetHalls: 3,
    includedMau: 1400,
    includedReadsMillions: 4.5,
    includedWritesMillions: 1.4,
    includedStorageGb: 15,
    includedBandwidthGb: 60,
    includedAiCalls: 1000,
    monthlyPriceInr: 17999,
    annualPriceInr: 179990,
    overagePer100kOpsInr: 50,
    overagePerGbStorageInr: 40,
    overagePer100AiCallsInr: 100,
    estimatedInfraCostInr: 1150,
  },
  Enterprise: {
    tier: 'Enterprise',
    targetSegment: 'Luxury Hotels, Resorts & Convention Venues (61–150 keys)',
    maxRooms: 150,
    maxBanquetHalls: 8,
    includedMau: 4000,
    includedReadsMillions: 12,
    includedWritesMillions: 4,
    includedStorageGb: 50,
    includedBandwidthGb: 180,
    includedAiCalls: 3500,
    monthlyPriceInr: 32999,
    annualPriceInr: 329990,
    overagePer100kOpsInr: 40,
    overagePerGbStorageInr: 35,
    overagePer100AiCallsInr: 85,
    estimatedInfraCostInr: 3100,
  },
  Chain: {
    tier: 'Chain',
    targetSegment: 'Multi-Property Hotel & Banquet Groups (3–10 branches)',
    maxRooms: 500,
    maxBanquetHalls: 25,
    includedMau: 15000,
    includedReadsMillions: 45,
    includedWritesMillions: 15,
    includedStorageGb: 200,
    includedBandwidthGb: 600,
    includedAiCalls: 12000,
    monthlyPriceInr: 59999,
    annualPriceInr: 599990,
    overagePer100kOpsInr: 30,
    overagePerGbStorageInr: 25,
    overagePer100AiCallsInr: 70,
    estimatedInfraCostInr: 9800,
  },
};

function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

/**
 * Estimates realistic monthly active users, Firestore reads/writes, storage, bandwidth,
 * cloud infrastructure cost (Firebase Blaze + Cloud Run + Gemini API), and subscription pricing.
 */
export function estimateHospitalitySaasCapacity(
  input: CapacityEstimatorInput
): CapacityEstimateResult {
  const properties = Math.round(clampNum(input.propertyCount, 1, 200));
  const rawKeys =
    input.propertyKind === 'Banquet Only'
      ? 0
      : Math.round(clampNum(input.roomKeysPerProperty, 1, 500));
  const rawHalls =
    input.propertyKind === 'Hotel Only'
      ? 0
      : Math.round(clampNum(input.banquetHallsPerProperty, 1, 30));
  const occupancy = clampNum(input.avgOccupancyPct, 10, 100) / 100;
  const eventsPerProp =
    input.propertyKind === 'Hotel Only'
      ? 0
      : Math.round(clampNum(input.banquetEventsPerMonth, 0, 120));
  const posOrdersPerDay = Math.round(clampNum(input.dailyPosOrdersPerProperty, 0, 600));

  const totalKeys = properties * rawKeys;
  const totalBanquetHalls = properties * rawHalls;

  // 1. Monthly Active Users (MAU)
  // Staff: ~0.45 ERP operators per room key (min 6) + 3 per banquet hall
  const staffPerProp = Math.max(
    6,
    Math.round(rawKeys * 0.45 + rawHalls * 3.5 + (posOrdersPerDay > 40 ? 4 : 2))
  );
  const staffUsers = staffPerProp * properties;

  // In-room QR portal guests: avg 1.6 unique guests per occupied room stay (~1.8 nights avg stay)
  const monthlyOccupiedRoomNightsPerProp = rawKeys * 30 * occupancy;
  const monthlyCheckInsPerProp = Math.round(monthlyOccupiedRoomNightsPerProp / 1.8);
  const qrInRoomGuests = Math.round(monthlyCheckInsPerProp * 0.72 * properties);

  // Direct booking & Banquet inquiry visitors (high-intent portal sessions)
  const directBookingVisitors = Math.round(
    (monthlyCheckInsPerProp * 1.4 + eventsPerProp * 8) * properties
  );
  const totalMau = staffUsers + qrInRoomGuests + directBookingVisitors;

  // 2. Database Reads & Writes (Firestore document-level telemetry)
  // Real-time multi-shift hospitality terminals (Front Desk, KDS, Housekeeping, Cashier, Banquet)
  // maintain active Firestore listeners plus folio/KOT/inventory reads (~45k-75k reads/room/month).
  const staffReads = staffUsers * 28_000;
  const liveSyncReads =
    properties * (rawKeys * 22_000 + rawHalls * 110_000 + posOrdersPerDay * 30 * 140);
  const guestPortalReads = qrInRoomGuests * 85 + directBookingVisitors * 35;
  const monthlyReads = Math.round(staffReads + liveSyncReads + guestPortalReads);

  const staffWrites = staffUsers * 6_500;
  const operationalWrites =
    properties *
    (monthlyCheckInsPerProp * 65 +
      posOrdersPerDay * 30 * 24 +
      eventsPerProp * 140 +
      30 * 180); // night audit + shift closures + inventory deductions + channel sync
  const guestPortalWrites = qrInRoomGuests * 12 + Math.round(directBookingVisitors * 0.5);
  const monthlyWrites = Math.round(staffWrites + operationalWrites + guestPortalWrites);
  const monthlyDeletes = Math.round(monthlyWrites * 0.04);
  const dailyPeakReads = Math.round((monthlyReads / 30) * 1.45);

  // 3. Storage & Bandwidth
  // Encrypted KYC proofs (~0.45 MB/check-in), BEO floorplans/PDFs (~2.5 MB/event), invoices & ledger docs
  const monthlyNewStorageMb =
    properties *
    (monthlyCheckInsPerProp * 0.45 +
      eventsPerProp * 2.5 +
      posOrdersPerDay * 30 * 0.015 +
      18); // backups/snapshots
  const monthlyNewStorageGb = Number((monthlyNewStorageMb / 1024).toFixed(2));
  const year1CumulativeStorageGb = Number(
    (properties * 0.35 + monthlyNewStorageGb * 12).toFixed(2)
  );

  // Bandwidth: SPA bundle (~1.6 MB cached), JSON sync payloads, QR menus, BEO/invoice PDFs
  const monthlyBandwidthGb = Number(
    (
      (staffUsers * 420 + qrInRoomGuests * 12 + directBookingVisitors * 6.5) / 1024 +
      properties * 1.8
    ).toFixed(2)
  );

  // 4. AI Copilot & OTA Webhooks
  const monthlyAiCalls = input.aiCopilotEnabled
    ? Math.round(
        properties * (30 * 2 + Math.round(monthlyCheckInsPerProp * 0.35) + eventsPerProp * 2)
      )
    : 0;
  const monthlyOtaWebhooks = Math.round(monthlyCheckInsPerProp * 0.65 * properties);

  // 5. Realistic Cloud Infrastructure Cost Estimate (Firebase Blaze + Cloud Run + Gemini API, converted to INR at ~₹85/$)
  const USD_TO_INR = 85;
  // Firestore pricing: $0.06 / 100k reads, $0.18 / 100k writes, $0.02 / 100k deletes, $0.18 / GB storage, $0.12 / GB egress
  const firestoreCostUsd =
    (monthlyReads / 100_000) * 0.06 +
    (monthlyWrites / 100_000) * 0.18 +
    (monthlyDeletes / 100_000) * 0.02 +
    year1CumulativeStorageGb * 0.18 +
    monthlyBandwidthGb * 0.12;

  // Cloud Run / Hosting base share + Gemini Flash/Hydrogen average ~₹0.22 per call
  const hostingShareUsd = 1.5 + properties * 0.65;
  const aiCostInr = monthlyAiCalls * 0.24;
  const estimatedCloudInfraCostInr = Math.max(
    180,
    Math.round((firestoreCostUsd + hostingShareUsd) * USD_TO_INR + aiCostInr)
  );

  // Recommended Tier & Commercial Price
  let recommendedTier: SaasSubscriptionTier = 'Starter';
  if (properties >= 3 || totalKeys > 150) {
    recommendedTier = 'Chain';
  } else if (totalKeys > 60 || totalBanquetHalls > 3) {
    recommendedTier = 'Enterprise';
  } else if (totalKeys > 25 || totalBanquetHalls > 1 || input.propertyKind === 'Hotel + Banquet') {
    recommendedTier = 'Growth';
  }

  const tierSpec = SUBSCRIPTION_TIER_CATALOG[recommendedTier];
  const recommendedMonthlyPlanInr =
    recommendedTier === 'Chain' && properties > 5
      ? tierSpec.monthlyPriceInr + (properties - 5) * 8500
      : tierSpec.monthlyPriceInr * (properties > 1 && recommendedTier !== 'Chain' ? properties : 1);
  const recommendedAnnualPlanInr = Math.round(recommendedMonthlyPlanInr * 10); // 2 months free on annual
  const grossMarginPct = Number(
    (
      ((recommendedMonthlyPlanInr - estimatedCloudInfraCostInr) /
        Math.max(1, recommendedMonthlyPlanInr)) *
      100
    ).toFixed(1)
  );

  return {
    totalProperties: properties,
    totalKeys,
    totalBanquetHalls,
    monthlyActiveUsers: {
      staffUsers,
      qrInRoomGuests,
      directBookingVisitors,
      totalMau,
    },
    databaseOps: {
      monthlyReads,
      monthlyWrites,
      monthlyDeletes,
      dailyPeakReads,
    },
    storageAndBandwidth: {
      monthlyNewStorageGb,
      year1CumulativeStorageGb,
      monthlyBandwidthGb,
    },
    aiAndIntegrations: {
      monthlyAiCalls,
      monthlyOtaWebhooks,
    },
    economicsInr: {
      estimatedCloudInfraCostInr,
      recommendedMonthlyPlanInr,
      recommendedAnnualPlanInr,
      grossMarginPct,
      recommendedTier,
    },
  };
}

/**
 * Computes monthly subscription + metered usage overage invoice (with 18% Indian SaaS GST SAC 998314)
 * for any managed hotel or banquet client in Developer Mode.
 */
export function computeTenantMonthlyBill(tenant: ManagedSaasTenant): TenantInvoiceBreakdown {
  const spec = SUBSCRIPTION_TIER_CATALOG[tenant.tier];
  const baseSubscriptionInr =
    tenant.billingCycle === 'Annual'
      ? Math.round(spec.annualPriceInr / 12)
      : spec.monthlyPriceInr;

  const includedOps = Math.round((spec.includedReadsMillions + spec.includedWritesMillions) * 1_000_000);
  const actualOps = Math.max(0, tenant.usage.dbReads) + Math.max(0, tenant.usage.dbWrites);
  const excessOps = Math.max(0, actualOps - includedOps);
  const dbOpsOverageInr = Math.ceil(excessOps / 100_000) * spec.overagePer100kOpsInr;

  const actualStorageGb = Math.max(0, tenant.usage.storageMb) / 1024;
  const excessStorageGb = Math.max(0, actualStorageGb - spec.includedStorageGb);
  const storageOverageInr = Math.ceil(excessStorageGb) * spec.overagePerGbStorageInr;

  const excessAiCalls = Math.max(0, tenant.usage.aiCalls - spec.includedAiCalls);
  const aiOverageInr = Math.ceil(excessAiCalls / 100) * spec.overagePer100AiCallsInr;

  const totalUsageOverageInr = dbOpsOverageInr + storageOverageInr + aiOverageInr;
  const subtotalInr = baseSubscriptionInr + totalUsageOverageInr;
  const gst18Inr = Math.round(subtotalInr * 0.18);
  const grandTotalInr = subtotalInr + gst18Inr;

  const dbUtilizationPct = Math.min(200, Math.round((actualOps / Math.max(1, includedOps)) * 100));
  const storageUtilizationPct = Math.min(
    200,
    Math.round((actualStorageGb / Math.max(0.1, spec.includedStorageGb)) * 100)
  );

  return {
    baseSubscriptionInr,
    dbOpsOverageInr,
    storageOverageInr,
    aiOverageInr,
    totalUsageOverageInr,
    subtotalInr,
    gst18Inr,
    grandTotalInr,
    dbUtilizationPct,
    storageUtilizationPct,
  };
}

export function formatCompactNumber(n: number): string {
  if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(2)} Cr`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}
