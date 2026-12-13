import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoomQrUrl,
  computeQrConciergeMetrics,
  generateConciergeCode,
  parseRoomQrParam,
  resolveConciergeDispatchRoute,
} from './qrConciergeEngine';
import { ConciergeRequest, KOTTicket } from '../types/hotel';

test('buildRoomQrUrl and parseRoomQrParam safely build and validate room QR deep links', () => {
  const url = buildRoomQrUrl('https://hotelauresta.com/', '201');
  assert.equal(url, 'https://hotelauresta.com/?mode=room-qr&room=201');

  const validRooms = ['101', '201', '301', '401'];
  assert.deepEqual(parseRoomQrParam('?mode=room-qr&room=201', validRooms), {
    isQrMode: true,
    roomNumber: '201',
  });

  // Malicious or non-existent room falls back safely to first valid room
  assert.deepEqual(parseRoomQrParam('?mode=room-qr&room=<script>alert(1)</script>', validRooms), {
    isQrMode: true,
    roomNumber: '101',
  });

  // Non-QR URL returns isQrMode: false
  assert.deepEqual(parseRoomQrParam('?mode=os&room=201', validRooms), {
    isQrMode: false,
    roomNumber: null,
  });
});

test('resolveConciergeDispatchRoute routes Housekeeping, Engineering, and Concierge accurately', () => {
  const towels = resolveConciergeDispatchRoute('Extra Towels & Linen', 'Sujit Tripura');
  assert.equal(towels.department, 'Housekeeping');
  assert.equal(towels.assignedTo, 'Sujit Tripura');
  assert.equal(towels.autoCreateEngineeringTicket, false);

  const acFix = resolveConciergeDispatchRoute('AC / Technical Fix', 'Sujit Tripura');
  assert.equal(acFix.department, 'Engineering');
  assert.equal(acFix.assignedTo, 'Tapas Paul (Chief Eng.)');
  assert.equal(acFix.autoCreateEngineeringTicket, true);

  const cab = resolveConciergeDispatchRoute('Bellboy / Airport Cab', 'Rina Reang');
  assert.equal(cab.department, 'Concierge');
  assert.ok(cab.assignedTo.includes('Concierge'));
});

test('computeQrConciergeMetrics aggregates open concierge requests and QR dining revenue', () => {
  const requests: ConciergeRequest[] = [
    {
      id: 'cr-1',
      requestCode: generateConciergeCode(1),
      roomNumber: '201',
      guestName: 'Dr. Debbarma',
      category: 'Extra Towels & Linen',
      department: 'Housekeeping',
      priority: 'Urgent',
      notes: '2 fresh bath towels',
      assignedTo: 'Sujit Tripura',
      status: 'New',
      createdAt: Date.now() - 120000,
      createdAtLabel: '12:15 PM',
      slaTargetMins: 10,
      source: 'Room QR',
    },
    {
      id: 'cr-2',
      requestCode: generateConciergeCode(2),
      roomNumber: '401',
      guestName: 'Priya Sengupta',
      category: 'Toiletries & Water',
      department: 'Housekeeping',
      priority: 'Normal',
      notes: '4 mineral water bottles',
      assignedTo: 'Mousumi Das',
      status: 'Completed',
      createdAt: Date.now() - 600000,
      createdAtLabel: '11:45 AM',
      completedAtLabel: '11:52 AM',
      slaTargetMins: 10,
      source: 'Room QR',
    },
  ];

  const kots: KOTTicket[] = [
    {
      id: 'kot-qr-1',
      kotNumber: 'KOT-0105',
      outlet: 'In-Room Dining',
      captain: 'Guest QR Order',
      orderSource: 'Room QR',
      targetType: 'room',
      targetId: '201',
      targetLabel: 'Room 201 · Dr. Debbarma',
      items: [{ menuItemId: 'm1', name: 'Butter Chicken', price: 620, quantity: 2, isVeg: false }],
      kitchenNote: 'Less spicy',
      status: 'new',
      createdAt: Date.now(),
      subtotal: 1240,
      gstAmount: 62,
      total: 1302,
      settled: false,
    },
    {
      id: 'kot-table-1',
      kotNumber: 'KOT-0106',
      outlet: 'The Auresta Kitchen',
      captain: 'Debashis Roy',
      orderSource: 'POS Terminal',
      targetType: 'table',
      targetId: 'T2',
      targetLabel: 'Table T2',
      items: [{ menuItemId: 'm2', name: 'Naan', price: 120, quantity: 2, isVeg: true }],
      kitchenNote: '',
      status: 'preparing',
      createdAt: Date.now(),
      subtotal: 240,
      gstAmount: 12,
      total: 252,
      settled: false,
    },
  ];

  const metrics = computeQrConciergeMetrics(requests, kots);
  assert.equal(metrics.activeRequestsCount, 1);
  assert.equal(metrics.urgentRequestsCount, 1);
  assert.equal(metrics.completedRequestsCount, 1);
  assert.equal(metrics.activeQrDiningCount, 1);
  assert.equal(metrics.totalQrDiningCount, 1);
  assert.equal(metrics.qrDiningRevenue, 1302);
});
