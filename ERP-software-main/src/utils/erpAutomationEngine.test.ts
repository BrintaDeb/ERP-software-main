import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeOperationalPrecision,
  applyDynamicYieldMultiplier,
  buildAutoReplenishmentPOs,
  computeDynamicYieldRecommendation,
  findLowStockReplenishments,
  pickBalancedAttendant,
} from './erpAutomationEngine';
import { AurestaState, HousekeepingRecord, RoomCategory } from '../types/hotel';

const SAMPLE_CATEGORIES: RoomCategory[] = [
  {
    id: 'deluxe-king',
    name: 'Deluxe Suite',
    tagline: 'Refined comfort',
    tariff: 4500,
    sizeSqFt: 380,
    maxAdults: 2,
    maxChildren: 1,
    bedType: 'King',
    view: 'City',
    description: 'Deluxe',
    amenities: [],
    images: [],
    sacCode: '996311',
  },
  {
    id: 'royal-maharaja',
    name: 'Royal Suite',
    tagline: 'Palace heritage',
    tariff: 9200,
    sizeSqFt: 720,
    maxAdults: 3,
    maxChildren: 2,
    bedType: 'King',
    view: 'Garden',
    description: 'Royal',
    amenities: [],
    images: [],
    sacCode: '996311',
  },
];

test('pickBalancedAttendant chooses the housekeeping attendant with fewest active rooms', () => {
  const hk: HousekeepingRecord[] = [
    {
      roomNumber: '101',
      attendant: 'Sujit Tripura',
      priority: 'Normal',
      cleanState: 'Dirty',
      linenChanged: false,
      minibarChecked: false,
      amenitiesRestocked: false,
      lastCleanedAt: '10:00 AM',
    },
    {
      roomNumber: '102',
      attendant: 'Sujit Tripura',
      priority: 'Normal',
      cleanState: 'In Progress',
      linenChanged: false,
      minibarChecked: false,
      amenitiesRestocked: false,
      lastCleanedAt: '10:15 AM',
    },
    {
      roomNumber: '103',
      attendant: 'Mousumi Das',
      priority: 'Normal',
      cleanState: 'Dirty',
      linenChanged: false,
      minibarChecked: false,
      amenitiesRestocked: false,
      lastCleanedAt: '10:20 AM',
    },
  ];
  const chosen = pickBalancedAttendant(hk, ['Sujit Tripura', 'Mousumi Das', 'Biplab Deb']);
  assert.equal(chosen, 'Biplab Deb');
});

test('computeDynamicYieldRecommendation computes high-demand, balanced, and low-demand bands', () => {
  const high = computeDynamicYieldRecommendation(13, 16); // 81%
  assert.equal(high.band, 'high_demand');
  assert.equal(high.suggestedDeltaPct, 10);

  const balanced = computeDynamicYieldRecommendation(9, 16); // 56%
  assert.equal(balanced.band, 'balanced');
  assert.equal(balanced.suggestedDeltaPct, 0);

  const low = computeDynamicYieldRecommendation(4, 16); // 25%
  assert.equal(low.band, 'low_demand');
  assert.equal(low.suggestedDeltaPct, -8);
});

test('applyDynamicYieldMultiplier rounds new tariffs cleanly to nearest INR 50', () => {
  const surged = applyDynamicYieldMultiplier(SAMPLE_CATEGORIES, 10);
  assert.equal(surged[0].tariff, 4950);
  assert.equal(surged[1].tariff, 10100);

  const boosted = applyDynamicYieldMultiplier(SAMPLE_CATEGORIES, -8);
  assert.equal(boosted[0].tariff, 4150);
  assert.equal(boosted[1].tariff, 8450);
});

test('findLowStockReplenishments & buildAutoReplenishmentPOs skip items with open POs and compute GST accurately', () => {
  const mockState = {
    businessDate: '2026-12-05',
    inventory: [
      {
        id: 'inv-1',
        sku: 'KIT-01',
        name: 'Basmati Rice',
        department: 'Kitchen' as const,
        stock: 4,
        unit: 'kg',
        unitCost: 140,
        reorderLevel: 10,
        vendorId: 'v-1',
        lastUpdated: '10:00 AM',
      },
      {
        id: 'inv-2',
        sku: 'KIT-02',
        name: 'Pure Ghee',
        department: 'Kitchen' as const,
        stock: 2,
        unit: 'L',
        unitCost: 650,
        reorderLevel: 5,
        vendorId: 'v-1',
        lastUpdated: '10:00 AM',
      },
      {
        id: 'inv-3',
        sku: 'HK-01',
        name: 'Bath Towels',
        department: 'Housekeeping' as const,
        stock: 40,
        unit: 'pcs',
        unitCost: 350,
        reorderLevel: 15,
        vendorId: 'v-2',
        lastUpdated: '10:00 AM',
      },
    ],
    vendors: [
      {
        id: 'v-1',
        name: 'Tripura Agro Foods',
        category: 'Kitchen' as const,
        contactPerson: 'Arjun',
        phone: '+91 98620 00001',
        email: 'sales@agro.in',
        gstin: '16AABCA1234K1Z8',
        city: 'Agartala',
        creditDays: 15,
        rating: 4.8,
      },
    ],
    purchaseOrders: [
      {
        id: 'po-existing',
        poNumber: 'PO-101',
        vendorId: 'v-1',
        vendorName: 'Tripura Agro Foods',
        department: 'Kitchen' as const,
        createdAt: '2026-12-05',
        expectedDate: '2026-12-07',
        items: [
          {
            inventoryItemId: 'inv-2',
            itemName: 'Pure Ghee',
            quantity: 8,
            unit: 'L',
            unitCost: 650,
            total: 5200,
          },
        ],
        subtotal: 5200,
        gstAmount: 260,
        grandTotal: 5460,
        status: 'Approved' as const,
      },
    ],
  };

  const needed = findLowStockReplenishments(mockState);
  assert.equal(needed.length, 1);
  assert.equal(needed[0].item.id, 'inv-1');
  assert.equal(needed[0].orderQty, 16); // reorderLevel*2 (20) - stock (4)

  const pos = buildAutoReplenishmentPOs(mockState, 1700000000000);
  assert.equal(pos.length, 1);
  assert.equal(pos[0].subtotal, 2240); // 16 * 140
  assert.equal(pos[0].gstAmount, 112); // 5% Kitchen GST
  assert.equal(pos[0].grandTotal, 2352);
  assert.equal(pos[0].expectedDate, '2026-12-07');
});

test('analyzeOperationalPrecision detects dirty rooms, unbilled room KOTs, new concierge, and folio math integrity', () => {
  const minimalState = {
    businessDate: '2026-12-05',
    rooms: [
      {
        number: '101',
        floor: 1,
        categoryId: 'deluxe-king',
        status: 'housekeeping',
        folioCharges: [],
      },
      {
        number: '201',
        floor: 2,
        categoryId: 'royal-maharaja',
        status: 'occupied',
        currentGuest: {
          bookingId: 'AUR-1001',
          guestName: 'Test Guest',
          phone: '+91 98620 11111',
          email: 'guest@test.in',
          checkIn: '2026-12-05',
          checkOut: '2026-12-07',
          nights: 2,
          adults: 2,
          children: 0,
          nightlyRate: 4500,
          advancePaid: 2000,
        },
        folioCharges: [
          {
            id: 'fc-1',
            date: '2026-12-05',
            description: 'Room Tariff',
            category: 'room',
            amount: 4500,
            gstRate: 12,
            gstAmount: 540,
            total: 5040,
          },
        ],
      },
    ],
    housekeeping: [
      {
        roomNumber: '101',
        attendant: 'Sujit Tripura',
        priority: 'Normal',
        cleanState: 'Dirty',
        linenChanged: false,
        minibarChecked: false,
        amenitiesRestocked: false,
        lastCleanedAt: '09:00 AM',
      },
    ],
    inventory: [],
    vendors: [],
    purchaseOrders: [],
    kots: [
      {
        id: 'kot-1',
        kotNumber: 'KOT-901',
        targetType: 'room',
        targetId: '201',
        targetLabel: 'Room 201',
        items: [],
        kitchenNote: '',
        status: 'ready',
        createdAt: Date.now(),
        subtotal: 1000,
        gstAmount: 50,
        total: 1050,
        settled: false,
      },
    ],
    conciergeRequests: [
      {
        id: 'req-1',
        requestCode: 'REQ-1001',
        roomNumber: '201',
        guestName: 'Test Guest',
        category: 'Extra Towels & Linen',
        department: 'Housekeeping',
        priority: 'Normal',
        notes: '2 towels',
        assignedTo: 'Unassigned',
        status: 'New',
        createdAt: Date.now(),
        createdAtLabel: '10:00 AM',
        slaTargetMins: 10,
        source: 'Room QR',
      },
    ],
  } as unknown as AurestaState;

  const report = analyzeOperationalPrecision(minimalState);
  assert.deepEqual(report.pendingDirtyRoomNumbers, ['101']);
  assert.equal(report.readyRoomKotsToPost.length, 1);
  assert.equal(report.unbilledRoomKotValue, 1050);
  assert.equal(report.newConciergeRequests.length, 1);
  assert.equal(report.totalFolioLinesChecked, 1);
  assert.equal(report.folioDiscrepancies, 0);
  assert.equal(report.totalAutomatedActionsPending, 3);
  assert.equal(report.precisionScorePct, 85); // 100 - 4 (HK) - 6 (KOT) - 5 (QR)
});
