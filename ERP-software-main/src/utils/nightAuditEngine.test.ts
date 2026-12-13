import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyNightAuditSummary,
  closeoutKotsAndTablesForNightAudit,
} from './nightAuditEngine';
import { createInitialAurestaState } from '../data/seedData';

test('buildDailyNightAuditSummary computes room revenue, POS sales, and 5%/12%/18% GST splits accurately', () => {
  const seed = createInitialAurestaState();
  const summaryWithOpen = buildDailyNightAuditSummary(seed, true);

  assert.equal(summaryWithOpen.businessDate, seed.businessDate);
  assert.ok(summaryWithOpen.occupiedCount > 0);
  assert.equal(summaryWithOpen.roomLines.length, summaryWithOpen.occupiedCount);

  // Room Gross must equal Base + GST
  assert.equal(
    summaryWithOpen.roomGrossTotal,
    summaryWithOpen.roomBaseTotal + summaryWithOpen.roomGstTotal
  );

  // CGST + SGST must sum exactly to totalOutputGst
  assert.equal(
    summaryWithOpen.taxes.cgstHalf + summaryWithOpen.taxes.sgstHalf,
    summaryWithOpen.taxes.totalOutputGst
  );

  // Grand total closeout equals pre-tax + total GST
  assert.equal(
    summaryWithOpen.grandTotalCloseout,
    summaryWithOpen.grandPreTaxRevenue + summaryWithOpen.grandTotalGst
  );

  // Slab GST sums equal totalOutputGst
  assert.equal(
    summaryWithOpen.taxes.slab5Gst +
      summaryWithOpen.taxes.slab12Gst +
      summaryWithOpen.taxes.slab18Gst,
    summaryWithOpen.taxes.totalOutputGst
  );

  // Excluding open POS tickets lowers POS gross total by exactly openPosGrossTotal
  const summarySettledOnly = buildDailyNightAuditSummary(seed, false);
  assert.equal(
    summaryWithOpen.posGrossTotal - summarySettledOnly.posGrossTotal,
    summaryWithOpen.openPosGrossTotal
  );
  assert.equal(
    summaryWithOpen.grandTotalCloseout - summarySettledOnly.grandTotalCloseout,
    summaryWithOpen.openPosGrossTotal
  );
});

test('buildDailyNightAuditSummary handles 18% luxury room GST slab above threshold', () => {
  const seed = createInitialAurestaState();
  const luxuryOnly = {
    ...seed,
    kots: [],
    banquetEvents: [],
    rooms: seed.rooms.map((r, idx) =>
      idx === 0
        ? {
            ...r,
            status: 'occupied' as const,
            currentGuest: {
              guestName: 'Test Royal Guest',
              phone: '9876543210',
              email: 'royal@example.com',
              bookingId: 'AUR-TEST-1',
              checkIn: seed.businessDate,
              checkOut: '2026-12-08',
              adults: 2,
              children: 0,
              nights: 2,
              advancePaid: 5000,
              bookingSource: 'Hotel Website' as const,
              nightlyRate: 10000,
              mealPlan: 'AP' as const,
            },
          }
        : { ...r, status: 'vacant_clean' as const, currentGuest: undefined }
    ),
  };

  const summary = buildDailyNightAuditSummary(luxuryOnly, true);
  assert.equal(summary.occupiedCount, 1);
  assert.equal(summary.roomBaseTotal, 10000);
  assert.equal(summary.roomGstTotal, 1800);
  assert.equal(summary.taxes.slab18Base, 10000);
  assert.equal(summary.taxes.slab18Gst, 1800);
  assert.equal(summary.taxes.cgstHalf, 900);
  assert.equal(summary.taxes.sgstHalf, 900);
  assert.equal(summary.grandTotalCloseout, 11800);
});

test('closeoutKotsAndTablesForNightAudit settles KOTs with lowercase served status, paymentMethod, and frees dining tables', () => {
  const seed = createInitialAurestaState();
  const unsettledKot = seed.kots.find((k) => !k.settled);
  assert.ok(unsettledKot, 'Seed data must contain an unsettled KOT for Night Audit closeout test');

  const unchanged = closeoutKotsAndTablesForNightAudit(seed.kots, seed.tables, false);
  assert.equal(unchanged.updatedKots, seed.kots);
  assert.equal(unchanged.updatedTables, seed.tables);

  const closed = closeoutKotsAndTablesForNightAudit(seed.kots, seed.tables, true);
  assert.ok(closed.updatedKots.every((k) => k.settled === true && k.status === 'served'));
  const closedRoomKots = closed.updatedKots.filter((k) => !seed.kots.find((orig) => orig.id === k.id)?.settled && k.targetType === 'room');
  const closedTableKots = closed.updatedKots.filter((k) => !seed.kots.find((orig) => orig.id === k.id)?.settled && k.targetType === 'table');
  for (const rk of closedRoomKots) assert.equal(rk.paymentMethod, 'Room Folio');
  for (const tk of closedTableKots) assert.equal(tk.paymentMethod, 'Cash');
  assert.ok(closed.updatedTables.every((t) => t.status === 'available' && t.activeKotIds.length === 0));
});
