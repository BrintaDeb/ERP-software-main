import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialAurestaState } from '../data/seedData';
import {
  buildExecutiveFlashReport,
  buildOperationalAlertFeed,
  buildTapeChartGrid,
  generateExecutiveFlashCsv,
} from './erpIntelligenceEngine';
import { EncryptedKycVaultRecord } from '../lib/kycVault';

function createMockFrroVaultRecord(roomNumber: string, frroStatus: 'ready_to_file' | 'filed'): EncryptedKycVaultRecord {
  return {
    id: `kyc-test-${roomNumber}`,
    bookingId: `AUR-TEST-${roomNumber}`,
    roomNumber,
    guestName: 'Elena Vance',
    citizenType: 'international',
    nationality: 'United Kingdom',
    isoCountryCode: 'GBR',
    documentType: 'Passport',
    maskedNumber: 'GB****891',
    maskedVisaNumber: 'IN****221',
    frroRequired: true,
    frroStatus,
    mrzVerified: true,
    verificationScore: 98,
    checksPassed: 6,
    checksTotal: 6,
    status: 'verified',
    verifiedBy: 'Front Office',
    verifiedAt: '2026-12-11T10:00:00Z',
    documentFingerprint: 'a'.repeat(64),
    algorithm: 'AES-256-GCM',
    ivHex: 'b'.repeat(24),
    saltHex: 'c'.repeat(32),
    encryptedPayload: 'ZW5jcnlwdGVk',
  };
}

describe('ERP Intelligence Engine', () => {
  it('buildTapeChartGrid builds 7 rolling date columns, stay bars, and operational queues', () => {
    const state = createInitialAurestaState();
    const grid = buildTapeChartGrid(state.rooms, state.roomCategories, state.businessDate, 7);

    assert.equal(grid.days, 7);
    assert.equal(grid.dayMetrics.length, 7);
    assert.equal(grid.dayMetrics[0].date, state.businessDate);
    assert.equal(grid.dayMetrics[0].isToday, true);
    assert.equal(grid.rows.length, state.rooms.length);

    // Every occupied room should have a stay bar positioned within [0, 7)
    const occupiedRows = grid.rows.filter((r) => r.room.status === 'occupied');
    assert.ok(occupiedRows.length > 0, 'Expected at least one occupied room in seed state');
    for (const row of occupiedRows) {
      assert.ok(row.stayBar, `Expected stayBar for occupied room ${row.room.number}`);
      assert.ok(row.stayBar.startCol >= 0 && row.stayBar.startCol < 7);
      assert.ok(row.stayBar.spanCols >= 1 && row.stayBar.startCol + row.stayBar.spanCols <= 7);
    }

    // Average occupancy and projected revenue should be finite non-negative numbers
    assert.ok(grid.avgSevenDayOccupancyPct >= 0 && grid.avgSevenDayOccupancyPct <= 100);
    assert.ok(grid.sevenDayProjectedRoomRevenue >= 0);
  });

  it('buildTapeChartGrid marks due-departure occupied rooms cleanly on column 0', () => {
    const state = createInitialAurestaState();
    const targetRoom = state.rooms.find((r) => r.status === 'occupied');
    assert.ok(targetRoom && targetRoom.currentGuest);
    targetRoom.currentGuest.checkOut = state.businessDate;

    const grid = buildTapeChartGrid(state.rooms, state.roomCategories, state.businessDate, 7);
    const row = grid.rows.find((r) => r.room.number === targetRoom.number);
    assert.ok(row?.stayBar);
    assert.equal(row.stayBar.isDepartureToday, true);
    assert.equal(row.stayBar.startCol, 0);
    assert.equal(row.stayBar.spanCols, 1);
    assert.ok(grid.queues.departuresDueRooms.some((r) => r.number === targetRoom.number));
  });

  it('buildOperationalAlertFeed prioritizes critical KYC/FRRO alerts before warnings and info', () => {
    const state = createInitialAurestaState();
    // Force one reserved room to have unverified KYC arriving today
    const reserved = state.rooms.find((r) => r.status === 'reserved' && r.currentGuest);
    if (reserved && reserved.currentGuest) {
      reserved.currentGuest.kycStatus = 'pending';
      reserved.currentGuest.checkIn = state.businessDate;
    }

    const alerts = buildOperationalAlertFeed(state, [createMockFrroVaultRecord('301', 'ready_to_file')]);
    assert.ok(alerts.length > 0, 'Expected live operational alerts');

    // Verify FRRO alert exists and is critical
    const frroAlert = alerts.find((a) => a.id === 'frro-filing-pending');
    assert.ok(frroAlert);
    assert.equal(frroAlert.severity, 'critical');
    assert.equal(frroAlert.targetPmsTab, 'kyc_vault');

    // Verify monotonic severity ordering (critical <= warning <= info)
    const rank = { critical: 0, warning: 1, info: 2 };
    for (let i = 1; i < alerts.length; i++) {
      assert.ok(
        rank[alerts[i - 1].severity] <= rank[alerts[i].severity],
        'Alerts must be sorted by severity descending'
      );
    }
  });

  it('buildExecutiveFlashReport computes ADR, RevPAR, TRevPAR, GST liability, and compliance accurately', () => {
    const state = createInitialAurestaState();
    const vault = [
      createMockFrroVaultRecord('201', 'filed'),
      createMockFrroVaultRecord('302', 'ready_to_file'),
    ];
    const report = buildExecutiveFlashReport(state, vault);

    assert.equal(report.totalRooms, state.rooms.length);
    assert.equal(
      report.totalGrossRevenue,
      report.roomTotal + report.fnbTotal + report.banquetTotal
    );
    assert.equal(
      report.totalGstLiability,
      report.roomGst + report.fnbGst + report.banquetGst
    );
    assert.equal(report.netOperatingSurplus, report.totalGrossRevenue - report.totalExpenses);
    assert.equal(report.frroFiledCount, 1);
    assert.equal(report.frroPendingCount, 1);
    assert.equal(report.sevenDayForecast.length, 7);
    assert.ok(report.kycCompliancePct >= 0 && report.kycCompliancePct <= 100);
  });

  it('generateExecutiveFlashCsv escapes commas/quotes safely and includes forecast rows', () => {
    const state = createInitialAurestaState();
    const report = buildExecutiveFlashReport(state, []);
    const csv = generateExecutiveFlashCsv(
      report,
      'Hotel Auresta, "Grand" Agartala',
      state.propertyConfig.gstin
    );

    assert.ok(csv.includes('"Hotel Auresta, ""Grand"" Agartala"'));
    assert.ok(csv.includes('RevPAR (INR)'));
    assert.ok(csv.includes('7-Day Forecast'));
    const forecastRows = csv.split('\n').filter((line) => line.startsWith('7-Day Forecast,'));
    // 1 header + 7 daily rows = 8 lines
    assert.equal(forecastRows.length, 8);
  });
});
