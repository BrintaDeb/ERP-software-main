import assert from 'node:assert/strict';
import test from 'node:test';
import type { KOTTicket } from '../types/hotel';
import {
  classifyLanLinkHealth,
  LanSyncPacket,
  mergeLanKotTicket,
  shouldAcceptLanPacket,
} from './lanSyncEngine';

test('shouldAcceptLanPacket enforces hotel isolation, ignores self-echo, and checks monotonic rev', () => {
  const packet: LanSyncPacket = {
    packetId: 'p1',
    hotelId: 'saas-t-101',
    rev: 5,
    sourceTerminalId: 'term-kds',
    sourceRole: 'Kitchen KDS',
    kind: 'kot_status',
    summary: 'KOT #101 ready',
    sentAtIso: '2026-12-13T10:00:00.000Z',
  };

  assert.equal(shouldAcceptLanPacket(packet, 'saas-t-101', 'term-reception', 4), true);
  assert.equal(shouldAcceptLanPacket(packet, 'saas-t-102', 'term-reception', 4), false);
  assert.equal(shouldAcceptLanPacket(packet, 'saas-t-101', 'term-kds', 4), false);
  assert.equal(shouldAcceptLanPacket(packet, 'saas-t-101', 'term-reception', 5), false);
});

test('mergeLanKotTicket never regresses kitchen status progression', () => {
  const local: KOTTicket[] = [
    {
      id: 'k1',
      kotNumber: 'KOT-101',
      outlet: 'Main Kitchen',
      targetType: 'table',
      targetId: 'T1',
      targetLabel: 'Table T1',
      items: [],
      subtotal: 500,
      gstAmount: 25,
      total: 525,
      status: 'ready',
      captain: 'Vikram',
      kitchenNote: '',
      createdAt: 1700000000000,
      settled: false,
    },
  ];
  const staleIncoming: KOTTicket = { ...local[0], status: 'new' };
  const merged = mergeLanKotTicket(local, staleIncoming);
  assert.equal(merged[0].status, 'ready');

  const settledIncoming: KOTTicket = { ...local[0], status: 'served', settled: true, paymentMethod: 'UPI' };
  const mergedSettled = mergeLanKotTicket(local, settledIncoming);
  assert.equal(mergedSettled[0].status, 'served');
  assert.equal(mergedSettled[0].settled, true);
  assert.equal(mergedSettled[0].paymentMethod, 'UPI');

  const brandNew: KOTTicket = { ...local[0], id: 'k2', kotNumber: 'KOT-102', status: 'new' };
  const withNew = mergeLanKotTicket(local, brandNew);
  assert.equal(withNew.length, 2);
});

test('classifyLanLinkHealth distinguishes online, reconnecting, stale, and offline links', () => {
  const now = 1_700_000_000_000;
  assert.equal(classifyLanLinkHealth(true, false, now, now).status, 'offline');
  assert.equal(classifyLanLinkHealth(false, true, now, now).status, 'reconnecting');
  assert.equal(classifyLanLinkHealth(true, true, now - 5_000, now).status, 'connected');
  assert.equal(classifyLanLinkHealth(true, true, now - 120_000, now).status, 'reconnecting');
});
