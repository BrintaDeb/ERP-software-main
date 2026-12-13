import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialAurestaState } from '../data/seedData';
import type { FolioCharge } from '../types/hotel';
import {
  buildGstInvoicePrintHtml,
  calculateEarlyLateStayFee,
  computeGroupMasterFolio,
  splitFolioCharges,
} from './frontDeskAdvEngine';
import { calculateRoomFolioSummary } from './hotelLogic';

test('calculateEarlyLateStayFee computes exact slabs and GST splits', () => {
  const grace = calculateEarlyLateStayFee({
    baseTariffInr: 6000,
    roomGstRatePct: 12,
    mode: 'late_checkout',
    hoursDeviation: 1,
  });
  assert.equal(grace.chargePct, 0);
  assert.equal(grace.totalAmountInr, 0);

  const halfDay = calculateEarlyLateStayFee({
    baseTariffInr: 6000,
    roomGstRatePct: 12,
    mode: 'late_checkout',
    hoursDeviation: 4,
  });
  assert.equal(halfDay.chargePct, 50);
  assert.equal(halfDay.baseAmountInr, 3000);
  assert.equal(halfDay.gstAmountInr, 360);
  assert.equal(halfDay.totalAmountInr, 3360);

  const fullDay = calculateEarlyLateStayFee({
    baseTariffInr: 6000,
    roomGstRatePct: 12,
    mode: 'early_checkin',
    hoursDeviation: 6,
  });
  assert.equal(fullDay.chargePct, 100);
  assert.equal(fullDay.totalAmountInr, 6720);
});

test('splitFolioCharges conserves total GST and Grand Total exactly across Bill A and Bill B', () => {
  const charges: FolioCharge[] = [
    { id: 'c1', date: '2026-12-10', description: 'Room Night', category: 'room', amount: 5000, gstRate: 12, gstAmount: 600, total: 5600 },
    { id: 'c2', date: '2026-12-10', description: 'Minibar / POS', category: 'fnb', amount: 1000, gstRate: 5, gstAmount: 50, total: 1050 },
    { id: 'c3', date: '2026-12-10', description: 'Spa Service', category: 'service', amount: 2000, gstRate: 18, gstAmount: 360, total: 2360 },
  ];
  const res = splitFolioCharges(charges, ['c1'], 3000);
  assert.equal(res.billA.grandTotalInr, 5600);
  assert.equal(res.billA.advanceAppliedInr, 3000);
  assert.equal(res.billA.payableInr, 2600);
  assert.equal(res.billB.grandTotalInr, 3410);
  assert.equal(res.billB.advanceAppliedInr, 0);
  assert.equal(res.totalBalancedInr, 9010);
});

test('computeGroupMasterFolio and buildGstInvoicePrintHtml summarize live PMS folios', () => {
  const state = createInitialAurestaState();
  const occupied = state.rooms.filter((r) => r.status === 'occupied');
  assert.ok(occupied.length >= 1);

  const group = computeGroupMasterFolio(state.rooms, '');
  assert.equal(group.guestCount >= occupied.length, true);
  const expectedSum = state.rooms
    .filter((r) => Boolean(r.currentGuest))
    .reduce((acc, r) => acc + calculateRoomFolioSummary(r).grandTotal, 0);
  assert.equal(group.grandTotalInr, expectedSum);

  const html = buildGstInvoicePrintHtml({
    property: state.propertyConfig,
    invoiceNo: 'AUR-2026-001',
    businessDate: state.businessDate,
    room: occupied[0],
  });
  assert.equal(html.includes('<!doctype html>'), true);
  assert.equal(html.includes('TAX INVOICE AUR-2026-001'), true);
});
