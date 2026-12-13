import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialAurestaState } from '../data/seedData';
import {
  DEFAULT_WHITE_LABEL_NAMING,
  computeNightAuditReadiness,
  computeSacGstSummary,
  deriveMonogram,
  extractNamingTableRows,
  generateGstr1SacCsv,
  resolveWhiteLabelBranding,
  sanitizeNamingPatch,
  simulateMonthlyYieldProjection,
} from './whiteLabelEngine';

test('resolveWhiteLabelBranding falls back to neutral non-Auresta defaults and respects custom names', () => {
  const fallback = resolveWhiteLabelBranding({});
  assert.equal(fallback.softwareName, DEFAULT_WHITE_LABEL_NAMING.softwareName);
  assert.equal(fallback.hotelName.toLowerCase().includes('auresta'), false);
  assert.equal(fallback.softwareName.toLowerCase().includes('auresta'), false);

  const custom = resolveWhiteLabelBranding({
    softwareName: 'Vanguard HMS',
    hotelName: 'The Imperial Crown',
    primaryOutletName: 'Crown Spice Kitchen',
  });
  assert.equal(custom.softwareName, 'Vanguard HMS');
  assert.equal(custom.hotelName, 'The Imperial Crown');
  assert.equal(custom.primaryOutletName, 'Crown Spice Kitchen');
  assert.equal(custom.brandMonogram, 'TI');
});

test('deriveMonogram and sanitizeNamingPatch normalize client inputs safely', () => {
  assert.equal(deriveMonogram('Royal Orchid Resort'), 'RO');
  assert.equal(deriveMonogram('Monolith'), 'MO');

  const patch = sanitizeNamingPatch({
    hotelName: '  Silver Pine Suites  ',
    invoicePrefix: 'sp-inv$99',
    brandMonogram: 'sp123',
  });
  assert.equal(patch.hotelName, 'Silver Pine Suites');
  assert.equal(patch.invoicePrefix, 'SP-INV99');
  assert.equal(patch.brandMonogram, 'SP1');
});

test('extractNamingTableRows returns all 13 reseller naming rows with custom status tracking', () => {
  const state = createInitialAurestaState();
  const rows = extractNamingTableRows({
    ...state.propertyConfig,
    softwareName: 'Custom Cloud PMS',
  });
  assert.equal(rows.length, 13);
  const swRow = rows.find((r) => r.key === 'softwareName');
  assert.ok(swRow);
  assert.equal(swRow.isCustom, true);
  assert.equal(swRow.value, 'Custom Cloud PMS');
});

test('computeNightAuditReadiness scores operational readiness and flags blockers', () => {
  const state = createInitialAurestaState();
  const report = computeNightAuditReadiness(state);
  assert.equal(report.checks.length, 5);
  assert.ok(report.readinessScore >= 20 && report.readinessScore <= 100);
  assert.ok(report.blockersCount >= 1);
});

test('computeSacGstSummary and generateGstr1SacCsv aggregate Room, F&B, and Banquet SAC buckets', () => {
  const state = createInitialAurestaState();
  const summary = computeSacGstSummary(state.ledgerEntries, state.propertyConfig);
  assert.equal(summary.length, 3);
  const roomBucket = summary.find((s) => s.sacCode === state.propertyConfig.sacRoom);
  assert.ok(roomBucket && roomBucket.grossValue > 0);
  const csv = generateGstr1SacCsv(summary, state.propertyConfig);
  assert.ok(csv.includes('SAC Code'));
  assert.ok(csv.includes(state.propertyConfig.gstin));
  assert.ok(csv.includes(state.propertyConfig.sacRoom));
});

test('simulateMonthlyYieldProjection accurately computes RevPAR, Revenue, and GOP', () => {
  const res = simulateMonthlyYieldProjection({
    totalRooms: 20,
    targetOccupancyPct: 75,
    targetAdr: 8000,
    monthlyBanquetEvents: 4,
    avgBanquetValue: 300000,
    fnbCapturePerOccupiedRoom: 1200,
    operatingExpenseRatioPct: 40,
  });
  assert.equal(res.monthlyRoomNights, 450);
  assert.equal(res.projectedRevpar, 6000);
  assert.equal(res.monthlyRoomRevenue, 3600000);
  assert.equal(res.monthlyFnbRevenue, 540000);
  assert.equal(res.monthlyBanquetRevenue, 1200000);
  assert.equal(res.totalMonthlyRevenue, 5340000);
  assert.equal(res.projectedMonthlyGop, Math.round(5340000 * 0.6));
  assert.equal(res.annualizedRunRate, 5340000 * 12);
});
