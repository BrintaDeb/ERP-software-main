import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGstEInvoice,
  buildTallySalesVoucherXml,
  computeAuditEntryHash,
  computeDynamicRateSuggestions,
  evaluateDirectPromoSavings,
  evaluateKdsTicketSla,
  evaluateTenantPortfolioHealth,
  inferKitchenStation,
  verifyAuditChain,
  type AuditTrailEntry,
} from './flagshipUpgradesEngine.ts';

describe('flagshipUpgradesEngine — KDS Station Routing & Prep SLA (#2)', () => {
  it('routes dishes to Tandoor, Bar, Bakery, and Main Kitchen accurately', () => {
    assert.equal(inferKitchenStation('Paneer Tikka Platter'), 'Tandoor');
    assert.equal(inferKitchenStation('Virgin Mojito Pitcher', 'Beverages'), 'Bar');
    assert.equal(inferKitchenStation('Warm Gulab Jamun'), 'Bakery');
    assert.equal(inferKitchenStation('Dal Makhani & Jeera Rice'), 'Main Kitchen');
  });

  it('flags overdue tickets past station target SLA', () => {
    const now = Date.parse('2026-12-12T12:30:00Z');
    const overdueBar = evaluateKdsTicketSla('2026-12-12T12:15:00Z', 'Bar', now);
    assert.equal(overdueBar.elapsedMinutes, 15);
    assert.equal(overdueBar.slaStatus, 'overdue');

    const freshMain = evaluateKdsTicketSla('2026-12-12T12:25:00Z', 'Main Kitchen', now);
    assert.equal(freshMain.slaStatus, 'on_time');
  });
});

describe('flagshipUpgradesEngine — GST E-Invoice IRN & Tally XML (#4)', () => {
  it('generates deterministic 64-hex IRN, CGST/SGST split, and valid TallyPrime XML', () => {
    const einv = buildGstEInvoice({
      invoiceNo: 'INV-2026-8841',
      invoiceDate: '2026-12-12',
      sellerGstin: '16AABCG1234F1Z5',
      sellerLegalName: 'Grand Heritage Hotel & Convention',
      buyerName: 'Apex Infra Corp Pvt Ltd',
      buyerGstin: '19AABCA9999K1Z2',
      hsnSacCode: '996311',
      taxableValueInr: 20000,
      gstRatePct: 12,
    });
    assert.equal(einv.irn.length, 64);
    assert.equal(einv.cgstInr, 1200);
    assert.equal(einv.sgstInr, 1200);
    assert.equal(einv.igstInr, 0);
    assert.equal(einv.totalInvoiceInr, 22400);
    assert.ok(einv.qrPayloadString.includes(einv.irn));

    const xml = buildTallySalesVoucherXml('Grand Heritage Hotel & Convention', [
      {
        invoiceNo: 'INV-2026-8841',
        dateYyyyMmDd: '2026-12-12',
        partyName: 'Apex Infra Corp Pvt Ltd',
        ledgerName: 'Room Tariff Revenue',
        taxableInr: einv.taxableValueInr,
        cgstInr: einv.cgstInr,
        sgstInr: einv.sgstInr,
        igstInr: einv.igstInr,
        irn: einv.irn,
      },
    ]);
    assert.ok(xml.includes('<VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>'));
    assert.ok(xml.includes('Output CGST'));
    assert.ok(xml.includes(einv.irn));
  });
});

describe('flagshipUpgradesEngine — Dynamic Revenue & Direct Promo (#5)', () => {
  it('increases BAR rates under peak occupancy + weekend surge and quantifies direct savings', () => {
    const recs = computeDynamicRateSuggestions(
      [{ id: 'deluxe', name: 'Deluxe King', baseRate: 6000 }],
      86,
      8,
      { weekendSurgeEnabled: true, weekendSurgePct: 15, weddingSeasonEnabled: false, weddingSeasonPct: 20, lastMinuteDiscountEnabled: true }
    );
    assert.equal(recs[0].demandBand, 'Peak Surge');
    assert.ok(recs[0].suggestedRateInr > 6000);
    assert.ok(recs[0].deltaPct >= 35);

    const promo = evaluateDirectPromoSavings(10000, 10, 18);
    assert.equal(promo.directGuestPaysInr, 9000);
    assert.equal(promo.hotelNetOtaInr, 8200);
    assert.equal(promo.netSavingsInr, 800);
  });
});

describe('flagshipUpgradesEngine — Tamper-Proof Audit Chain & Portfolio Health (#7, #12)', () => {
  it('validates intact hash chains and catches tampered entries', () => {
    const e1Base = {
      id: 'aud-1',
      timestamp: '2026-12-12T08:00:00Z',
      hotelId: 'saas-t-101',
      actorName: 'Debshreyam Roy',
      actorRole: 'GM',
      staffBadgeId: 'STF-101',
      category: 'Discount' as const,
      actionSummary: 'Applied 10% corporate discount on Room 201',
      amountInr: 1200,
      prevHash: 'GENESIS-0000000000000000',
    };
    const e1: AuditTrailEntry = { ...e1Base, entryHash: computeAuditEntryHash(e1Base) };
    const e2Base = {
      id: 'aud-2',
      timestamp: '2026-12-12T09:15:00Z',
      hotelId: 'saas-t-101',
      actorName: 'Priya Sen',
      actorRole: 'F&B Manager',
      staffBadgeId: 'STF-104',
      category: 'Void' as const,
      actionSummary: 'Voided duplicate KOT #408 for Table 4',
      amountInr: 840,
      prevHash: e1.entryHash,
    };
    const e2: AuditTrailEntry = { ...e2Base, entryHash: computeAuditEntryHash(e2Base) };

    assert.equal(verifyAuditChain([e1, e2]).valid, true);
    const tampered = [{ ...e1 }, { ...e2, amountInr: 99999 }];
    const result = verifyAuditChain(tampered);
    assert.equal(result.valid, false);
    assert.equal(result.brokenEntryId, 'aud-2');
  });

  it('scores active healthy hotels above past-due or suspended properties', () => {
    const healthy = evaluateTenantPortfolioHealth(
      { id: 't1', status: 'Active', renewalDate: '2027-06-30', unlockedFeatureCount: 6, totalFeatureCount: 16, mau: 1200, storageGb: 10 },
      '2026-12-12'
    );
    const risky = evaluateTenantPortfolioHealth(
      { id: 't2', status: 'Suspended', renewalDate: '2026-11-01', unlockedFeatureCount: 1, totalFeatureCount: 16, mau: 80, storageGb: 2 },
      '2026-12-12'
    );
    assert.equal(healthy.healthGrade, 'Healthy');
    assert.equal(risky.healthGrade, 'At Risk');
    assert.ok(healthy.healthScore > risky.healthScore);
  });
});
