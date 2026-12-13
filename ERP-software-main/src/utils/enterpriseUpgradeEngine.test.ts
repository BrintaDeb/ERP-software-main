import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialAurestaState } from '../data/seedData';
import {
  buildBanquetMilestones,
  buildEinvoiceIrnPayload,
  buildOtaAriXmlPayload,
  buildUpiPaymentUri,
  calculateDirectBookingQuote,
  computeChainRollupSummary,
  computeCorporateAgingReport,
  computeMenuRecipeMargins,
  computeRecipeStockDeductions,
  DEFAULT_CHAIN_TENANTS,
  DEFAULT_MODULE_FLAGS,
  detectOperationalAnomalies,
  evaluateDynamicPricingRules,
  formatThermalGuestReceipt,
  formatThermalKotSlip,
  generateTallyPrimeXml,
  isModuleEnabledByLicense,
} from './enterpriseUpgradeEngine';

test('Pillar 1: computeChainRollupSummary and isModuleEnabledByLicense aggregate chain KPIs & feature flags', () => {
  const rollup = computeChainRollupSummary(DEFAULT_CHAIN_TENANTS);
  assert.equal(rollup.totalProperties, 3);
  assert.equal(rollup.totalKeys, 70);
  assert.equal(rollup.totalOccupied, 53);
  assert.equal(rollup.blendedOccupancyPct, 76);
  assert.ok(rollup.totalMonthlyRevenue > 10_000_000);
  assert.equal(rollup.expiringSoonCount, 1);

  assert.equal(isModuleEnabledByLicense('banquet', { ...DEFAULT_MODULE_FLAGS, banquet: false }), false);
  assert.equal(isModuleEnabledByLicense('settings', { ...DEFAULT_MODULE_FLAGS, pms: false }), true);
});

test('Pillar 2: buildUpiPaymentUri, 80mm thermal receipts & OTA ARI XML emit valid standards-compliant formats', () => {
  const upi = buildUpiPaymentUri({
    upiId: 'grandheritage@hdfcbank',
    payeeName: 'Grand Heritage Hotel',
    amount: 4250,
    note: 'Room 101 Settlement',
    reference: 'INV-2026-001',
  });
  assert.ok(upi.startsWith('upi://pay?pa=grandheritage%40hdfcbank'));
  assert.ok(upi.includes('am=4250.00&cu=INR'));

  const state = createInitialAurestaState();
  const kotText = formatThermalKotSlip(state.kots[0], state.propertyConfig);
  assert.ok(kotText.includes('KITCHEN ORDER TICKET'));
  assert.ok(kotText.includes(state.kots[0].kotNumber));

  const billText = formatThermalGuestReceipt({
    orderNo: 'POS-991',
    outlet: 'The Grand Kitchen',
    targetLabel: 'Table T1',
    items: state.kots[0].items,
    subtotal: 1200,
    gstAmount: 60,
    total: 1260,
    paymentMethod: 'UPI',
    property: state.propertyConfig,
  });
  assert.ok(billText.includes('GRAND TOTAL'));
  assert.ok(billText.includes('Rs.1260.00'));

  const xml = buildOtaAriXmlPayload({
    propertyId: state.propertyConfig.propertyId,
    hotelName: state.propertyConfig.hotelName,
    businessDate: state.businessDate,
    channelCode: 'MMT',
    categories: state.roomCategories,
    ratePlans: state.ratePlans,
  });
  assert.ok(xml.includes('<OTA_HotelAvailNotifRQ'));
  assert.ok(xml.includes('CurrencyCode="INR"'));
});

test('Pillar 3: TallyPrime XML, GST e-Invoice IRN, and Corporate AR aging calculate accurately', () => {
  const state = createInitialAurestaState();
  const tallyXml = generateTallyPrimeXml(state.ledgerEntries.slice(0, 4), state.propertyConfig);
  assert.ok(tallyXml.includes('<TALLYREQUEST>Import Data</TALLYREQUEST>'));
  assert.ok(tallyXml.includes('<VOUCHER'));

  const sampleInv = state.issuedInvoices[0] ?? {
    id: 'inv-1',
    invoiceNo: 'HTL-INV/26-27/0001',
    issuedAt: '2026-12-05',
    businessDate: '2026-12-05',
    roomNumber: '101',
    bookingId: 'BK-101',
    guestName: 'Test Corporate',
    guestPhone: '9862044500',
    companyName: 'ONGC',
    companyGstin: '16AAACO1598A1Z4',
    isInterState: false,
    taxableAmount: 10000,
    cgst: 600,
    sgst: 600,
    igst: 0,
    totalGst: 1200,
    grandTotal: 11200,
    advancePaid: 0,
    netSettled: 11200,
    payments: [],
    amountInWords: 'Eleven Thousand Two Hundred Rupees Only',
    issuedBy: 'Admin',
  };
  const irn = buildEinvoiceIrnPayload(sampleInv, state.propertyConfig);
  assert.equal(irn.irn.length, 64);
  assert.ok(irn.ackNo.startsWith('1126'));
  assert.equal(irn.jsonSchema.Version, '1.1');

  const aging = computeCorporateAgingReport(state.corporateAccounts, state.issuedInvoices);
  assert.equal(aging.rows.length, state.corporateAccounts.length);
  for (const row of aging.rows) {
    assert.equal(
      row.bucket0To30 + row.bucket31To60 + row.bucket61To90 + row.bucket90Plus,
      row.outstandingBalance
    );
  }
});

test('Pillar 4: Recipe BOM costing, auto stock deduction, dynamic pricing & banquet milestones work accurately', () => {
  const state = createInitialAurestaState();
  const margins = computeMenuRecipeMargins(state.menuItems, state.inventory);
  assert.equal(margins.length, state.menuItems.length);
  assert.ok(margins.every((m) => m.foodCostPct >= 0 && m.grossMarginPct <= 100));

  const deductions = computeRecipeStockDeductions(
    [{ menuItemId: 'm1', name: 'Kosha Mangsho', price: 680, quantity: 2, isVeg: false }],
    state.inventory
  );
  assert.ok(deductions.length >= 1);

  const pricing = evaluateDynamicPricingRules({
    occupancyPct: 88,
    isWeekend: true,
    categories: state.roomCategories,
  });
  assert.equal(pricing.multiplierPct, 22);
  assert.equal(pricing.weekendBoostPct, 10);
  assert.equal(pricing.totalDeltaPct, 32);
  assert.ok(pricing.categoryRates.every((r) => r.recommendedRate > r.currentRate));

  const milestones = buildBanquetMilestones(state.banquetEvents[0]);
  assert.equal(milestones.length, 3);
  const sumExpected = milestones.reduce((s, m) => s + m.expectedAmount, 0);
  assert.equal(sumExpected, state.banquetEvents[0].totalContractValue);
});

test('Pillar 5 & 6: Direct Booking quote applies promo & GST slabs, and anomaly detector catches high discounts', () => {
  const state = createInitialAurestaState();
  const quote = calculateDirectBookingQuote({
    category: state.roomCategories[0],
    nights: 3,
    mealPlan: 'CP',
    ratePlan: state.ratePlans[0],
    promoCode: 'LONGSTAY20',
    roomGstThreshold: state.propertyConfig.roomGstThreshold,
  });
  assert.equal(quote.promoApplied, 'LONGSTAY20');
  assert.ok(quote.promoDiscount > 0);
  assert.equal(quote.cgst + quote.sgst, quote.totalGst);
  assert.equal(quote.taxableAmount + quote.totalGst, quote.grandTotal);

  const highDiscState = {
    ...state,
    kots: [{ ...state.kots[0], discountPct: 25 }],
  };
  const anomalies = detectOperationalAnomalies(highDiscState);
  assert.ok(anomalies.some((a) => a.category === 'POS Discount'));

  const minimalKot = {
    ...state.kots[0],
    outlet: undefined,
    captain: undefined,
  };
  const fallbackSlip = formatThermalKotSlip(minimalKot, state.propertyConfig);
  assert.equal(fallbackSlip.includes('undefined'), false);
  assert.ok(fallbackSlip.includes('Duty Captain'));
});
