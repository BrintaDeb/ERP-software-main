import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatINR,
  calculateNights,
  getRoomGstRate,
  calculateRoomBookingTotals,
  calculateFnbOrderTotals,
  calculateBanquetEstimate,
  checkBanquetConflict,
  calculateRoomFolioSummary,
  buildWhatsAppUrl,
  generateBookingId,
  advanceBusinessDate,
  calculateRateWithMealPlan,
  calculateAdrAndRevpar,
  calculateGstLiabilitySummary,
  calculateInventoryValuation,
  generateLedgerCsv,
  validateIndianGstin,
  validateIndianPhone,
  numberToIndianWords,
  calculateGstSplitByState,
  formatTaxInvoiceNumber,
  validateSplitPayment,
  canRoleAccessModule,
  computeCashierShiftSummary,
} from './hotelLogic';
import type { AurestaState, BanquetEvent, InventoryItem, LedgerEntry, Room } from '../types/hotel';
import {
  buildWindowsDesktopLauncherBat,
  countHotelRecords,
  formatBytesCompact,
} from '../lib/localDb';

test('formatINR formats Indian currency lakhs and thousands properly', () => {
  assert.equal(formatINR(3499), '₹3,499');
  assert.equal(formatINR(124500), '₹1,24,500');
  assert.equal(formatINR(1542300), '₹15,42,300');
});

test('getRoomGstRate applies Indian GST slabs (12% <= 7500, 18% > 7500)', () => {
  assert.equal(getRoomGstRate(3499), 12);
  assert.equal(getRoomGstRate(7500), 12);
  assert.equal(getRoomGstRate(9500), 18);
});

test('calculateRoomBookingTotals computes room base, addons, CGST/SGST, and grand total', () => {
  const res = calculateRoomBookingTotals(3499, 2, ['airport_transfer']);
  assert.equal(res.roomBase, 6998);
  assert.equal(res.addonsTotal, 1200);
  assert.equal(res.gstRate, 12);
  assert.equal(res.totalGst, 900);
  assert.equal(res.cgst + res.sgst, res.totalGst);
  assert.equal(res.grandTotal, 9098);

  const royal = calculateRoomBookingTotals(9500, 1, []);
  assert.equal(royal.gstRate, 18);
  assert.equal(royal.totalGst, 1710);
  assert.equal(royal.grandTotal, 11210);
});

test('calculateFnbOrderTotals calculates 5% GST split cleanly into CGST and SGST with optional discount', () => {
  const res = calculateFnbOrderTotals([
    { menuItemId: 'm1', name: 'Kosha Mangsho', price: 680, quantity: 2, isVeg: false },
    { menuItemId: 'm2', name: 'Butter Garlic Naan', price: 140, quantity: 2, isVeg: true },
  ]);
  assert.equal(res.subtotal, 1640);
  assert.equal(res.gstRate, 5);
  assert.equal(res.gstAmount, 82);
  assert.equal(res.cgst, 41);
  assert.equal(res.sgst, 41);
  assert.equal(res.total, 1722);

  const discounted = calculateFnbOrderTotals(
    [{ menuItemId: 'm1', name: 'Platter', price: 1000, quantity: 1, isVeg: true }],
    10
  );
  assert.equal(discounted.discountAmount, 100);
  assert.equal(discounted.taxableAmount, 900);
  assert.equal(discounted.gstAmount, 45);
  assert.equal(discounted.total, 945);
});

test('calculateBanquetEstimate calculates hall, catering, decor and GST accurately', () => {
  const est = calculateBanquetEstimate({
    eventType: 'Royal Wedding',
    slot: 'Evening',
    guestCount: 300,
    cateringTier: 'heritage_nonveg',
    decorTier: 'royal_mandap',
  });
  assert.equal(est.hallRental, 105000);
  assert.equal(est.cateringCost, 300 * 1550);
  assert.equal(est.decorCost, 125000);
  assert.equal(est.subtotal, 105000 + 465000 + 125000);
  assert.equal(est.grandTotal, est.subtotal + est.gstAmount);
});

test('checkBanquetConflict detects overlapping Full Day and same-slot bookings', () => {
  const existing: BanquetEvent[] = [
    {
      id: 'b1',
      referenceCode: 'BNQ-2026-101',
      clientName: 'Sengupta Family',
      phone: '9862011111',
      eventType: 'Royal Wedding',
      layoutId: 'cluster',
      date: '2026-12-12',
      slot: 'Evening',
      guestCount: 350,
      cateringTier: 'maharaja_grand',
      decorTier: 'royal_mandap',
      perPlateRate: 2100,
      hallRental: 105000,
      decorCost: 125000,
      totalContractValue: 1000000,
      advanceReceived: 350000,
      status: 'Confirmed',
    },
  ];
  assert.ok(checkBanquetConflict(existing, '2026-12-12', 'Evening'));
  assert.ok(checkBanquetConflict(existing, '2026-12-12', 'Full Day'));
  assert.equal(checkBanquetConflict(existing, '2026-12-12', 'Morning'), undefined);
  assert.equal(checkBanquetConflict(existing, '2026-12-15', 'Evening'), undefined);
});

test('calculateRoomFolioSummary aggregates room, F&B, and allowances against advance', () => {
  const mockRoom: Room = {
    number: '201',
    floor: 2,
    categoryId: 'executive-twin',
    status: 'occupied',
    currentGuest: {
      bookingId: 'AUR-2026-4812',
      guestName: 'Dr. Anirban Debbarma',
      phone: '9862012345',
      email: 'anirban@example.com',
      checkIn: '2026-12-05',
      checkOut: '2026-12-07',
      adults: 2,
      children: 0,
      nights: 2,
      nightlyRate: 4899,
      advancePaid: 5000,
    },
    folioCharges: [
      {
        id: 'c1',
        date: '2026-12-05',
        description: 'Executive Twin Suite (2 Nights)',
        category: 'room',
        amount: 9798,
        gstRate: 12,
        gstAmount: 1176,
        total: 10974,
      },
      {
        id: 'c2',
        date: '2026-12-05',
        description: 'In-Room Dining KOT-0102',
        category: 'fnb',
        amount: 1200,
        gstRate: 5,
        gstAmount: 60,
        total: 1260,
      },
    ],
  };

  const folio = calculateRoomFolioSummary(mockRoom);
  assert.equal(folio.grandTotal, 12234);
  assert.equal(folio.advancePaid, 5000);
  assert.equal(folio.pendingBalance, 7234);
});

test('calculateNights, generateBookingId, and buildWhatsAppUrl work deterministically', () => {
  assert.equal(calculateNights('2026-12-05', '2026-12-08'), 3);
  assert.equal(calculateNights('2026-12-08', '2026-12-05'), 1);
  assert.equal(generateBookingId(21), 'AUR-2026-4821');
  const url = buildWhatsAppUrl('9862044500', 'Hello Auresta');
  assert.equal(url, 'https://wa.me/919862044500?text=Hello%20Auresta');
});

test('advanceBusinessDate rolls across month and year boundaries cleanly', () => {
  assert.equal(advanceBusinessDate('2026-12-05', 1), '2026-12-06');
  assert.equal(advanceBusinessDate('2026-12-31', 1), '2027-01-01');
  assert.equal(advanceBusinessDate('2026-12-05', 3), '2026-12-08');
});

test('calculateRateWithMealPlan adds EP/CP/MAP/AP supplements accurately', () => {
  assert.equal(calculateRateWithMealPlan(3500, 'EP'), 3500);
  assert.equal(calculateRateWithMealPlan(3500, 'CP'), 4150);
  assert.equal(calculateRateWithMealPlan(3500, 'MAP'), 4950);
  assert.equal(calculateRateWithMealPlan(3500, 'AP'), 5750);
});

test('calculateAdrAndRevpar computes hospitality ADR and RevPAR across room inventory', () => {
  const sampleRooms: Room[] = [
    {
      number: '101',
      floor: 1,
      categoryId: 'deluxe-king',
      status: 'occupied',
      currentGuest: {
        bookingId: 'B1',
        guestName: 'A',
        phone: '9999999999',
        email: 'a@b.com',
        checkIn: '2026-12-05',
        checkOut: '2026-12-06',
        adults: 2,
        children: 0,
        nights: 1,
        nightlyRate: 4000,
        advancePaid: 0,
      },
      folioCharges: [],
    },
    {
      number: '401',
      floor: 4,
      categoryId: 'royal-maharaja',
      status: 'occupied',
      currentGuest: {
        bookingId: 'B2',
        guestName: 'B',
        phone: '9999999998',
        email: 'b@b.com',
        checkIn: '2026-12-05',
        checkOut: '2026-12-06',
        adults: 2,
        children: 0,
        nights: 1,
        nightlyRate: 8000,
        advancePaid: 0,
      },
      folioCharges: [],
    },
    { number: '102', floor: 1, categoryId: 'deluxe-king', status: 'vacant_clean', folioCharges: [] },
    { number: '103', floor: 1, categoryId: 'deluxe-king', status: 'vacant_clean', folioCharges: [] },
  ];
  const metrics = calculateAdrAndRevpar(sampleRooms);
  assert.equal(metrics.occupiedOrReserved, 2);
  assert.equal(metrics.adr, 6000);
  assert.equal(metrics.revpar, 3000);
});

test('calculateGstLiabilitySummary computes slab-wise Output GST minus Input ITC', () => {
  const entries: LedgerEntry[] = [
    {
      id: '1',
      voucherNo: 'RV-1',
      date: '2026-12-05',
      type: 'Income',
      category: 'F&B POS',
      description: 'Lunch',
      paymentMode: 'UPI',
      baseAmount: 10000,
      gstRate: 5,
      gstAmount: 500,
      totalAmount: 10500,
    },
    {
      id: '2',
      voucherNo: 'RV-2',
      date: '2026-12-05',
      type: 'Income',
      category: 'Room Revenue',
      description: 'Rooms',
      paymentMode: 'Card',
      baseAmount: 20000,
      gstRate: 12,
      gstAmount: 2400,
      totalAmount: 22400,
    },
    {
      id: '3',
      voucherNo: 'PV-1',
      date: '2026-12-05',
      type: 'Expense',
      category: 'Procurement / AP',
      description: 'Linens',
      paymentMode: 'Bank Transfer',
      baseAmount: 10000,
      gstRate: 12,
      gstAmount: 1200,
      totalAmount: 11200,
    },
  ];
  const gst = calculateGstLiabilitySummary(entries);
  assert.equal(gst.outputGst5, 500);
  assert.equal(gst.outputGst12, 2400);
  assert.equal(gst.totalOutputGst, 2900);
  assert.equal(gst.totalInputGst, 1200);
  assert.equal(gst.netGstPayable, 1700);
  assert.equal(gst.cgstPayable + gst.sgstPayable, 1700);
});

test('calculateInventoryValuation and generateLedgerCsv output valid totals and CSV rows', () => {
  const items: InventoryItem[] = [
    { id: 'i1', sku: 'S1', name: 'Bhetki', department: 'Kitchen', stock: 5, unit: 'kg', unitCost: 900, reorderLevel: 8, lastUpdated: 'now' },
    { id: 'i2', sku: 'S2', name: 'Rice', department: 'Kitchen', stock: 20, unit: 'kg', unitCost: 150, reorderLevel: 10, lastUpdated: 'now' },
  ];
  const val = calculateInventoryValuation(items);
  assert.equal(val.totalValuation, 7500);
  assert.equal(val.lowStockCount, 1);

  const csv = generateLedgerCsv([
    {
      id: '1',
      voucherNo: 'RV-1',
      date: '2026-12-05',
      type: 'Income',
      category: 'Room Revenue',
      description: 'Room 101, Deluxe',
      paymentMode: 'UPI',
      baseAmount: 3500,
      gstRate: 12,
      gstAmount: 420,
      totalAmount: 3920,
    },
  ]);
  assert.ok(csv.includes('Voucher No,Date,Type'));
  assert.ok(csv.includes('"Room 101, Deluxe"'));
});

test('validateIndianGstin and validateIndianPhone enforce Indian statutory formats', () => {
  const valid = validateIndianGstin('16aabca9421k1z8');
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized, '16AABCA9421K1Z8');
  assert.equal(valid.stateCode, '16');
  assert.equal(valid.stateName, 'Tripura');

  assert.equal(validateIndianGstin('INVALID123').valid, false);
  assert.equal(validateIndianGstin('99AABCA9421K1Z8').valid, false);

  assert.equal(validateIndianPhone('9862044500'), true);
  assert.equal(validateIndianPhone('+91 98620 44500'), true);
  assert.equal(validateIndianPhone('12345'), false);
  assert.equal(validateIndianPhone('5123456789'), false);
});

test('numberToIndianWords converts INR amounts accurately using Lakh/Crore system', () => {
  assert.equal(numberToIndianWords(0), 'Rupees Zero Only');
  assert.equal(numberToIndianWords(9098), 'Rupees Nine Thousand Ninety Eight Only');
  assert.equal(numberToIndianWords(124500), 'Rupees One Lakh Twenty Four Thousand Five Hundred Only');
  assert.equal(numberToIndianWords(10500000), 'Rupees One Crore Five Lakh Only');
});

test('calculateGstSplitByState distinguishes Intra-State CGST+SGST vs Inter-State IGST', () => {
  const intra = calculateGstSplitByState(1001, '16', '16AAACO1234F1Z2');
  assert.equal(intra.isInterState, false);
  assert.equal(intra.cgst + intra.sgst, 1001);
  assert.equal(intra.igst, 0);

  const inter = calculateGstSplitByState(1001, '16', '27AABCT3518Q1Z2');
  assert.equal(inter.isInterState, true);
  assert.equal(inter.cgst, 0);
  assert.equal(inter.sgst, 0);
  assert.equal(inter.igst, 1001);
});

test('formatTaxInvoiceNumber follows Indian April-March Financial Year sequence', () => {
  assert.equal(formatTaxInvoiceNumber('AUR-INV', '2026-12-05', 1), 'AUR-INV/26-27/0001');
  assert.equal(formatTaxInvoiceNumber('AUR-INV', '2027-02-15', 42), 'AUR-INV/26-27/0042');
  assert.equal(formatTaxInvoiceNumber('RHP', '2027-04-01', 7), 'RHP/27-28/0007');
});

test('validateSplitPayment validates exact balance match and Corporate Credit account requirement', () => {
  const ok = validateSplitPayment(
    [
      { method: 'UPI', amount: 3000 },
      { method: 'Cash', amount: 2000 },
    ],
    5000
  );
  assert.equal(ok.valid, true);
  assert.equal(ok.totalTendered, 5000);

  const short = validateSplitPayment([{ method: 'UPI', amount: 3000 }], 5000);
  assert.equal(short.valid, false);
  assert.equal(short.difference, 2000);

  const missingCorp = validateSplitPayment([{ method: 'Corporate Credit', amount: 5000 }], 5000);
  assert.equal(missingCorp.valid, false);

  const validCorp = validateSplitPayment(
    [{ method: 'Corporate Credit', amount: 5000, corporateAccountId: 'corp-1' }],
    5000
  );
  assert.equal(validCorp.valid, true);
});

test('canRoleAccessModule and computeCashierShiftSummary enforce RBAC and tender totals', () => {
  assert.equal(canRoleAccessModule('GM / Owner', 'settings'), true);
  assert.equal(canRoleAccessModule('Housekeeping', 'finance'), false);
  assert.equal(canRoleAccessModule('Housekeeping', 'housekeeping'), true);
  assert.equal(canRoleAccessModule('Night Auditor', 'finance'), true);

  const shift = computeCashierShiftSummary(
    [
      {
        id: '1',
        voucherNo: 'RV-1',
        date: '2026-12-05',
        type: 'Income',
        category: 'Room Revenue',
        description: 'Checkout',
        paymentMode: 'Cash',
        baseAmount: 2000,
        gstRate: 12,
        gstAmount: 240,
        totalAmount: 2240,
      },
      {
        id: '2',
        voucherNo: 'RV-2',
        date: '2026-12-05',
        type: 'Income',
        category: 'F&B POS',
        description: 'Dinner',
        paymentMode: 'UPI',
        baseAmount: 1000,
        gstRate: 5,
        gstAmount: 50,
        totalAmount: 1050,
      },
      {
        id: '3',
        voucherNo: 'RV-3',
        date: '2026-12-04',
        type: 'Income',
        category: 'Room Revenue',
        description: 'Prior Day',
        paymentMode: 'Cash',
        baseAmount: 5000,
        gstRate: 12,
        gstAmount: 600,
        totalAmount: 5600,
      },
    ],
    '2026-12-05'
  );
  assert.equal(shift.expectedCash, 2240);
  assert.equal(shift.upiTotal, 1050);
  assert.equal(shift.grandCollection, 3290);
  assert.equal(shift.voucherCount, 2);
});

test('formatBytesCompact formats bytes, KB, MB, GB cleanly', () => {
  assert.equal(formatBytesCompact(0), '0 KB');
  assert.equal(formatBytesCompact(512), '512 B');
  assert.equal(formatBytesCompact(2048), '2.0 KB');
  assert.equal(formatBytesCompact(5 * 1024 * 1024), '5.0 MB');
  assert.equal(formatBytesCompact(2 * 1024 * 1024 * 1024), '2.00 GB');
});

test('buildWindowsDesktopLauncherBat emits valid Windows CRLF launcher pointing to /?mode=os with isolated DB profile', () => {
  const bat = buildWindowsDesktopLauncherBat('https://grandheritage.com/', 'Grand Heritage & Banquet');
  assert.ok(bat.includes('\r\n'));
  assert.ok(bat.includes('set "ERP_URL=https://grandheritage.com/?mode=os"'));
  assert.ok(bat.includes('set "DATA_DIR=%LOCALAPPDATA%\\HotelOS_LocalDB"'));
  assert.ok(bat.includes('--app="%ERP_URL%" --user-data-dir="%DATA_DIR%"'));
  assert.ok(!bat.includes('&')); // stripped special chars from title
});

test('countHotelRecords aggregates all operational ERP collections including conciergeRequests', () => {
  const emptyCollections = {
    rooms: [{}, {}],
    menuItems: [{}, {}, {}],
    tables: [{}],
    kots: [],
    settledOrders: [{}],
    banquetEvents: [{}],
    guestProfiles: [{}, {}],
    corporateAccounts: [],
    inventory: [{}],
    vendors: [],
    purchaseOrders: [],
    ledgerEntries: [{}, {}],
    issuedInvoices: [],
    nightAudits: [],
    cashierShifts: [],
    staffMembers: [{}],
    maintenanceTickets: [],
    lostAndFound: [],
    conciergeRequests: [{}, {}],
  } as unknown as AurestaState;
  assert.equal(countHotelRecords(emptyCollections), 16);

  // Legacy backup missing conciergeRequests / maintenanceTickets must not throw
  const legacyPartial = {
    rooms: [{}],
    menuItems: [{}],
  } as unknown as AurestaState;
  assert.equal(countHotelRecords(legacyPartial), 2);
});

