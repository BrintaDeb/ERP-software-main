import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialAurestaState } from '../data/seedData';
import {
  buildChainCentralPulse,
  evaluateScheduledNightAuditRun,
  normalizeScheduleTime24h,
} from './multiPropAuditScheduler';

test('normalizeScheduleTime24h enforces valid 24h HH:MM schedule', () => {
  assert.equal(normalizeScheduleTime24h('23:45'), '23:45');
  assert.equal(normalizeScheduleTime24h('invalid'), '23:55');
  assert.equal(normalizeScheduleTime24h('29:99'), '23:59');
});

test('evaluateScheduledNightAuditRun detects overdue business dates and critical blockers', () => {
  const state = createInitialAurestaState();
  const res = evaluateScheduledNightAuditRun(
    state,
    {
      enabled: true,
      scheduledTime24h: '23:55',
      autoSettleZeroBalanceKots: true,
      notifyOwnerWhatsApp: true,
      lastAutoCheckAtIso: null,
    },
    '2099-01-01'
  );
  assert.equal(res.isBusinessDateBehind, true);
  assert.equal(res.projectedTotalRevenueInr >= 0, true);
  assert.equal(['Due Now', 'Action Required'].includes(res.status), true);
});

test('buildChainCentralPulse computes weighted chain occupancy, ADR, and top performer', () => {
  const pulse = buildChainCentralPulse([
    {
      id: 'h1',
      licenseKey: 'LIC-1',
      businessName: 'Grand Heritage',
      city: 'Kolkata',
      tier: 'Enterprise',
      status: 'Active',
      roomKeys: 60,
      occupancyPct: 80,
      adrInr: 7000,
      todayRevenueInr: 336000,
      openAlertsCount: 1,
    },
    {
      id: 'h2',
      licenseKey: 'LIC-2',
      businessName: 'Coastal Resort',
      city: 'Goa',
      tier: 'Growth',
      status: 'Active',
      roomKeys: 40,
      occupancyPct: 50,
      adrInr: 5000,
      todayRevenueInr: 100000,
      openAlertsCount: 4,
    },
  ]);

  assert.equal(pulse.propertyCount, 2);
  assert.equal(pulse.totalKeys, 100);
  assert.equal(pulse.weightedOccupancyPct, 68);
  assert.equal(pulse.weightedAdrInr, 6200);
  assert.equal(pulse.totalDailyRevenueInr, 436000);
  assert.equal(pulse.topPerformerName, 'Grand Heritage');
  assert.equal(pulse.attentionNeededName, 'Coastal Resort');
});
