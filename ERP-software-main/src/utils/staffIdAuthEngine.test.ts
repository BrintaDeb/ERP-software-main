import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGuestLoyaltyStatus,
  computeStaffPayrollSlip,
  computeStaffShiftCode,
  validateStaffGovId,
  verifyVerhoeffChecksum,
} from './staffIdAuthEngine.ts';

describe('staffIdAuthEngine — IDS Next Gov ID Validation & Shift Codes', () => {
  it('validates Aadhaar Verhoeff checksum, PAN format, and masks IDs safely', () => {
    // Valid Verhoeff checksum number starting with 2-9 (234123412346 -> let's test Verhoeff directly)
    assert.equal(verifyVerhoeffChecksum('236000000008'), false);
    // Construct a verified Aadhaar: 999941057058 is a known Verhoeff-valid 12-digit test sequence
    const aadhaar = validateStaffGovId('Aadhaar', '9999 4105 7058');
    assert.equal(aadhaar.valid, true);
    assert.equal(aadhaar.checksumVerified, true);
    assert.equal(aadhaar.masked, 'XXXX-XXXX-7058');

    const badAadhaar = validateStaffGovId('Aadhaar', '9999 4105 7059');
    assert.equal(badAadhaar.valid, false);

    const pan = validateStaffGovId('PAN', 'abcde1234f');
    assert.equal(pan.valid, true);
    assert.equal(pan.masked, 'XXXXXX234F');
  });

  it('generates deterministic 6-digit 30-second rotating shift verification codes', () => {
    const a = computeStaffShiftCode('staff-1', 'BADGE-101', 1_700_000_010_000);
    const b = computeStaffShiftCode('staff-1', 'BADGE-101', 1_700_000_015_000);
    const nextWindow = computeStaffShiftCode('staff-1', 'BADGE-101', 1_700_000_045_000);
    assert.equal(a.code.length, 6);
    assert.equal(a.code, b.code);
    assert.notEqual(a.code, nextWindow.code);
  });

  it('computes payroll with attendance proration, overtime, HK bonuses, and F&B commissions', () => {
    const slip = computeStaffPayrollSlip({
      staffName: 'Arjun Das',
      role: 'POS Captain',
      baseMonthlySalaryInr: 24000,
      daysWorked: 26,
      totalWorkingDays: 26,
      overtimeHours: 4,
      roomsTurnedAround: 10,
      fnbUpsellRevenueInr: 50000,
    });
    assert.equal(slip.earnedBaseInr, 24000);
    assert.equal(slip.housekeepingBonusInr, 350);
    assert.equal(slip.fnbCommissionInr, 1500);
    assert.equal(slip.pfDeductionInr, 1800);
    assert.equal(slip.professionalTaxInr, 200);
    assert.ok(slip.netPayableInr > 23000);
  });

  it('computes guest loyalty tier and redeemable INR credit accurately', () => {
    const silver = computeGuestLoyaltyStatus(25000);
    assert.equal(silver.tier, 'Silver');
    assert.equal(silver.points, 250);

    const plat = computeGuestLoyaltyStatus(200000);
    assert.equal(plat.tier, 'Platinum');
    assert.equal(plat.redeemableValueInr, 4000);
  });
});
