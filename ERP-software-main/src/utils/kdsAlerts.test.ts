import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyKdsAlertKind,
  computeActiveFlashingIds,
  detectNewlyDispatchedKots,
  formatKdsAlertAnnouncement,
  getKdsChimePattern,
  playKdsChime,
} from './kdsAlerts';

test('classifyKdsAlertKind distinguishes Room Service / Room QR orders from Dine-In table orders', () => {
  assert.equal(
    classifyKdsAlertKind({
      targetType: 'room',
      outlet: 'In-Room Dining',
      orderSource: 'Room QR',
      captain: 'Guest QR Order',
    }),
    'room-service'
  );

  assert.equal(
    classifyKdsAlertKind({
      targetType: 'room',
      outlet: 'In-Room Dining',
      orderSource: 'POS Terminal',
      captain: 'Subham Sen',
    }),
    'room-service'
  );

  assert.equal(
    classifyKdsAlertKind({
      targetType: 'table',
      outlet: 'The Auresta Kitchen',
      orderSource: 'POS Terminal',
      captain: 'Subham Sen',
    }),
    'dine-in'
  );

  assert.equal(
    classifyKdsAlertKind({
      targetType: 'table',
      outlet: 'The Onyx & Brass Lounge',
    }),
    'dine-in'
  );
});

test('getKdsChimePattern provides distinct harmonic multi-note patterns for room service vs dine-in', () => {
  const dineIn = getKdsChimePattern('dine-in');
  const roomService = getKdsChimePattern('room-service');

  assert.equal(dineIn.length, 2);
  assert.equal(roomService.length, 4);
  assert.notEqual(dineIn[0].frequencyHz, roomService[0].frequencyHz);

  for (const note of [...dineIn, ...roomService]) {
    assert.ok(note.frequencyHz >= 200 && note.frequencyHz <= 4000);
    assert.ok(note.harmonicHz > note.frequencyHz);
    assert.ok(note.durationSec > 0.1);
    assert.ok(note.gain > 0 && note.gain <= 0.5);
  }
});

test('detectNewlyDispatchedKots returns only unseen unsettled tickets in new status sorted newest first', () => {
  const prev = new Set(['kot-1', 'kot-2']);
  const current = [
    { id: 'kot-1', status: 'new' as const, settled: false, createdAt: 1000 },
    { id: 'kot-2', status: 'preparing' as const, settled: false, createdAt: 2000 },
    { id: 'kot-3', status: 'new' as const, settled: false, createdAt: 3000 },
    { id: 'kot-4', status: 'preparing' as const, settled: false, createdAt: 4000 },
    { id: 'kot-5', status: 'new' as const, settled: true, createdAt: 5000 },
    { id: 'kot-6', status: 'new' as const, settled: false, createdAt: 6000 },
  ];

  const newlyDispatched = detectNewlyDispatchedKots(prev, current);
  assert.deepEqual(
    newlyDispatched.map((k) => k.id),
    ['kot-6', 'kot-3']
  );
});

test('computeActiveFlashingIds respects flash time window, acknowledgements, and status transitions', () => {
  const now = 100_000;
  const kots = [
    { id: 'fresh-new', status: 'new' as const, settled: false, createdAt: now - 5_000 },
    { id: 'expired-new', status: 'new' as const, settled: false, createdAt: now - 35_000 },
    { id: 'acked-new', status: 'new' as const, settled: false, createdAt: now - 2_000 },
    { id: 'already-preparing', status: 'preparing' as const, settled: false, createdAt: now - 1_000 },
    { id: 'explicit-alert', status: 'new' as const, settled: false, createdAt: now - 40_000 },
  ];

  const acknowledged = new Set(['acked-new']);
  const explicit = new Set(['explicit-alert']);

  const flashing = computeActiveFlashingIds(kots, acknowledged, now, 20_000, explicit);
  assert.equal(flashing.has('fresh-new'), true);
  assert.equal(flashing.has('explicit-alert'), true);
  assert.equal(flashing.has('expired-new'), false);
  assert.equal(flashing.has('acked-new'), false);
  assert.equal(flashing.has('already-preparing'), false);
});

test('formatKdsAlertAnnouncement generates crisp human-readable labels for Room QR, IRD, and Dine-In', () => {
  const qr = formatKdsAlertAnnouncement({
    kotNumber: 'KOT-0105',
    targetType: 'room',
    targetLabel: 'Room 201 · Dr. Anirban Debbarma',
    outlet: 'In-Room Dining',
    orderSource: 'Room QR',
    captain: 'Guest QR Order',
    items: [
      { menuItemId: 'm1', name: 'Kosha Mangsho', price: 720, quantity: 2, isVeg: false },
      { menuItemId: 'm2', name: 'Garlic Naan', price: 140, quantity: 1, isVeg: true },
    ],
  });
  assert.equal(qr.kind, 'room-service');
  assert.equal(qr.headline, 'New Room QR Dining Order');
  assert.equal(qr.badgeLabel, 'New Room QR');
  assert.equal(qr.detail, 'KOT-0105 · Room 201 · Dr. Anirban Debbarma · 3 dishes');

  const dineIn = formatKdsAlertAnnouncement({
    kotNumber: 'KOT-0106',
    targetType: 'table',
    targetLabel: 'Table T3',
    outlet: 'The Auresta Kitchen',
    orderSource: 'POS Terminal',
    captain: 'Subham Sen',
    items: [{ menuItemId: 'm1', name: 'Dal Auresta', price: 460, quantity: 1, isVeg: true }],
  });
  assert.equal(dineIn.kind, 'dine-in');
  assert.equal(dineIn.headline, 'New Dine-In Kitchen Order');
  assert.equal(dineIn.detail, 'KOT-0106 · Table T3 · 1 dish');
});

test('playKdsChime safely returns muted or unsupported in non-browser Node environment without throwing', () => {
  const muted = playKdsChime('dine-in', { enabled: false });
  assert.equal(muted.played, false);
  assert.equal(muted.reason, 'muted');

  const unsupported = playKdsChime('room-service', { enabled: true });
  assert.equal(unsupported.played, false);
  assert.equal(unsupported.reason, 'unsupported');
});
