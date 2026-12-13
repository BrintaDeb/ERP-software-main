import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTenantMonthlyBill,
  estimateHospitalitySaasCapacity,
  ManagedSaasTenant,
  SUBSCRIPTION_TIER_CATALOG,
} from './saasPricingEngine';

test('estimateHospitalitySaasCapacity computes realistic MAU, Firestore reads/writes, storage & margins for Hotel + Banquet', () => {
  const res = estimateHospitalitySaasCapacity({
    propertyKind: 'Hotel + Banquet',
    propertyCount: 1,
    roomKeysPerProperty: 40,
    banquetHallsPerProperty: 2,
    avgOccupancyPct: 72,
    banquetEventsPerMonth: 14,
    dailyPosOrdersPerProperty: 65,
    aiCopilotEnabled: true,
  });

  assert.equal(res.totalKeys, 40);
  assert.equal(res.totalBanquetHalls, 2);
  assert.ok(res.monthlyActiveUsers.staffUsers >= 20, 'staff users should scale with rooms & halls');
  assert.ok(res.monthlyActiveUsers.totalMau > 500, 'total MAU includes staff + QR guests + bookers');
  assert.ok(res.databaseOps.monthlyReads > 1_000_000, 'active 40-key hotel + banquet generates >1M reads');
  assert.ok(res.databaseOps.monthlyWrites > 15_000, 'writes include check-ins, KOTs, BEOs & night audit');
  assert.ok(res.storageAndBandwidth.year1CumulativeStorageGb > 0.5);
  assert.ok(res.storageAndBandwidth.monthlyBandwidthGb > 5);
  assert.equal(res.economicsInr.recommendedTier, 'Growth');
  assert.ok(res.economicsInr.grossMarginPct > 75, 'SaaS gross margin should exceed 75%');
});

test('estimateHospitalitySaasCapacity handles Banquet Only and Multi-Property Chain scaling cleanly', () => {
  const banquetOnly = estimateHospitalitySaasCapacity({
    propertyKind: 'Banquet Only',
    propertyCount: 1,
    roomKeysPerProperty: 30,
    banquetHallsPerProperty: 1,
    avgOccupancyPct: 80,
    banquetEventsPerMonth: 18,
    dailyPosOrdersPerProperty: 15,
    aiCopilotEnabled: false,
  });
  assert.equal(banquetOnly.totalKeys, 0);
  assert.equal(banquetOnly.totalBanquetHalls, 1);
  assert.equal(banquetOnly.aiAndIntegrations.monthlyAiCalls, 0);
  assert.equal(banquetOnly.economicsInr.recommendedTier, 'Starter');

  const chain = estimateHospitalitySaasCapacity({
    propertyKind: 'Hotel + Banquet',
    propertyCount: 5,
    roomKeysPerProperty: 50,
    banquetHallsPerProperty: 2,
    avgOccupancyPct: 75,
    banquetEventsPerMonth: 12,
    dailyPosOrdersPerProperty: 80,
    aiCopilotEnabled: true,
  });
  assert.equal(chain.totalKeys, 250);
  assert.equal(chain.economicsInr.recommendedTier, 'Chain');
  assert.equal(chain.economicsInr.recommendedMonthlyPlanInr, SUBSCRIPTION_TIER_CATALOG.Chain.monthlyPriceInr);
});

test('computeTenantMonthlyBill computes base subscription + metered overages + 18% GST accurately', () => {
  const tenant: ManagedSaasTenant = {
    id: 't-1',
    licenseKey: 'DEV-LIC-1001',
    businessName: 'Royal Orchid Convention & Suites',
    ownerName: 'Rajesh Sharma',
    ownerEmail: 'rajesh@royalorchid.in',
    city: 'Guwahati',
    propertyKind: 'Hotel + Banquet',
    roomKeys: 45,
    banquetHalls: 2,
    tier: 'Starter', // deliberately on Starter with high usage to trigger overage
    billingCycle: 'Monthly',
    status: 'Active',
    renewalDate: '2027-03-31',
    createdAt: '2026-08-01',
    usage: {
      activeStaff: 26,
      monthlyActiveUsers: 980,
      dbReads: 1_900_000,
      dbWrites: 550_000, // total 2.45M vs 1.95M included -> 500k excess -> 5 * 60 = 300
      storageMb: 7168, // 7 GB vs 5 GB included -> 2 GB excess -> 2 * 45 = 90
      bandwidthGb: 18,
      aiCalls: 450, // 200 excess -> 2 * 120 = 240
    },
    modules: {
      pms: true,
      pos: true,
      banquet: true,
      channels: true,
      inventory: true,
      finance: true,
      aiCopilot: true,
    },
  };

  const bill = computeTenantMonthlyBill(tenant);
  assert.equal(bill.baseSubscriptionInr, 9999);
  assert.equal(bill.dbOpsOverageInr, 300);
  assert.equal(bill.storageOverageInr, 90);
  assert.equal(bill.aiOverageInr, 240);
  assert.equal(bill.totalUsageOverageInr, 630);
  assert.equal(bill.subtotalInr, 10629);
  assert.equal(bill.gst18Inr, Math.round(10629 * 0.18));
  assert.equal(bill.grandTotalInr, 10629 + bill.gst18Inr);
});
