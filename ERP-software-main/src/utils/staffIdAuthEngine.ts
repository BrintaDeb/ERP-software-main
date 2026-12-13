/**
 * IDS Next-Style Staff ID Verification, Government ID Validation,
 * Rotating Shift Authentication Code, Payroll & Loyalty Engines.
 */

export type StaffGovIdType = 'Aadhaar' | 'PAN' | 'Passport' | 'Driving License' | 'Voter ID';

export interface StaffIdValidationResult {
  valid: boolean;
  normalized: string;
  masked: string;
  checksumVerified: boolean;
  error?: string;
}

export interface StaffPayrollInput {
  staffName: string;
  role: string;
  baseMonthlySalaryInr: number;
  daysWorked: number;
  totalWorkingDays: number;
  overtimeHours: number;
  roomsTurnedAround?: number;
  fnbUpsellRevenueInr?: number;
}

export interface StaffPayrollSlip {
  staffName: string;
  role: string;
  earnedBaseInr: number;
  overtimePayInr: number;
  housekeepingBonusInr: number;
  fnbCommissionInr: number;
  grossEarningsInr: number;
  pfDeductionInr: number;
  professionalTaxInr: number;
  netPayableInr: number;
}

export interface GuestLoyaltyComputation {
  points: number;
  tier: 'Silver' | 'Gold' | 'Platinum' | 'Royal Heritage';
  nextTierPointsNeeded: number;
  redeemableValueInr: number;
}

// Verhoeff algorithm tables for authentic Indian Aadhaar 12-digit checksum verification
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verifyVerhoeffChecksum(digitsOnly: string): boolean {
  if (!/^\d+$/.test(digitsOnly)) return false;
  let c = 0;
  const reversed = digitsOnly.split('').reverse().map(Number);
  for (let i = 0; i < reversed.length; i++) {
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][reversed[i]]];
  }
  return c === 0;
}

export function maskGovernmentId(idType: StaffGovIdType, normalized: string): string {
  const clean = normalized.replace(/\s+/g, '');
  if (clean.length <= 4) return 'XXXX';
  const last4 = clean.slice(-4);
  if (idType === 'Aadhaar') {
    return `XXXX-XXXX-${last4}`;
  }
  return `${'X'.repeat(Math.max(4, clean.length - 4))}${last4}`;
}

export function validateStaffGovId(
  idType: StaffGovIdType,
  rawInput: string
): StaffIdValidationResult {
  const trimmed = rawInput.trim().toUpperCase();

  if (idType === 'Aadhaar') {
    const digits = trimmed.replace(/[\s-]/g, '');
    if (!/^[2-9]\d{11}$/.test(digits)) {
      return {
        valid: false,
        normalized: digits,
        masked: maskGovernmentId(idType, digits),
        checksumVerified: false,
        error: 'Aadhaar must be 12 digits and cannot start with 0 or 1.',
      };
    }
    const verhoeffOk = verifyVerhoeffChecksum(digits);
    return {
      valid: verhoeffOk,
      normalized: `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8, 12)}`,
      masked: maskGovernmentId(idType, digits),
      checksumVerified: verhoeffOk,
      error: verhoeffOk ? undefined : 'Aadhaar Verhoeff checksum failed. Verify scanned digits.',
    };
  }

  if (idType === 'PAN') {
    const compact = trimmed.replace(/\s+/g, '');
    const ok = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(compact);
    return {
      valid: ok,
      normalized: compact,
      masked: maskGovernmentId(idType, compact),
      checksumVerified: ok,
      error: ok ? undefined : 'PAN must match format ABCDE1234F (10 alphanumeric chars).',
    };
  }

  if (idType === 'Passport') {
    const compact = trimmed.replace(/\s+/g, '');
    const ok = /^[A-Z][0-9]{7}$/.test(compact) || /^[A-Z0-9]{8,9}$/.test(compact);
    return {
      valid: ok,
      normalized: compact,
      masked: maskGovernmentId(idType, compact),
      checksumVerified: ok,
      error: ok ? undefined : 'Passport number must be 8–9 alphanumeric characters (e.g. Z4829103).',
    };
  }

  if (idType === 'Driving License') {
    const compact = trimmed.replace(/[\s-]/g, '');
    const ok = /^[A-Z]{2}[0-9]{2}[0-9A-Z]{8,13}$/.test(compact);
    return {
      valid: ok,
      normalized: compact,
      masked: maskGovernmentId(idType, compact),
      checksumVerified: ok,
      error: ok ? undefined : 'Enter a valid Indian Driving License (e.g. WB0220190012345).',
    };
  }

  const compact = trimmed.replace(/\s+/g, '');
  const ok = /^[A-Z]{3}[0-9]{7}$/.test(compact);
  return {
    valid: ok,
    normalized: compact,
    masked: maskGovernmentId(idType, compact),
    checksumVerified: ok,
    error: ok ? undefined : 'Voter ID (EPIC) must match format ABC1234567.',
  };
}

/**
 * Computes a deterministic 6-digit rotating shift verification code (30s TOTP window)
 * derived from staffId + badgeCode so managers can verify shift punch-ins offline too.
 */
export function computeStaffShiftCode(
  staffId: string,
  badgeCode: string,
  nowMs: number = Date.now()
): { code: string; secondsRemaining: number } {
  const windowStep = Math.floor(nowMs / 30_000);
  const secondsRemaining = 30 - (Math.floor(nowMs / 1000) % 30);
  const seed = `${staffId}:${badgeCode}:${windowStep}:IDS-SHIFT`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = hash >>> 0;
  const code = String(positive % 1_000_000).padStart(6, '0');
  return { code, secondsRemaining };
}

/**
 * Calculates Indian hotel staff monthly payroll with attendance proration,
 * overtime, housekeeping turnaround bonuses, and F&B upsell incentives.
 */
export function computeStaffPayrollSlip(input: StaffPayrollInput): StaffPayrollSlip {
  const totalDays = Math.max(1, input.totalWorkingDays);
  const workedDays = Math.max(0, Math.min(totalDays, input.daysWorked));
  const earnedBaseInr = Math.round((input.baseMonthlySalaryInr / totalDays) * workedDays);
  const hourlyRate = input.baseMonthlySalaryInr / (totalDays * 8);
  const overtimePayInr = Math.round(Math.max(0, input.overtimeHours) * hourlyRate * 1.5);
  const housekeepingBonusInr = Math.round(Math.max(0, input.roomsTurnedAround || 0) * 35);
  const fnbCommissionInr = Math.round(Math.max(0, input.fnbUpsellRevenueInr || 0) * 0.03);

  const grossEarningsInr =
    earnedBaseInr + overtimePayInr + housekeepingBonusInr + fnbCommissionInr;

  // Standard 12% EPF capped at 15,000 basic wage (Rs 1,800 max)
  const pfDeductionInr = Math.min(1800, Math.round(earnedBaseInr * 0.12));
  const professionalTaxInr = grossEarningsInr >= 20000 ? 200 : grossEarningsInr >= 12000 ? 150 : 0;
  const netPayableInr = Math.max(0, grossEarningsInr - pfDeductionInr - professionalTaxInr);

  return {
    staffName: input.staffName,
    role: input.role,
    earnedBaseInr,
    overtimePayInr,
    housekeepingBonusInr,
    fnbCommissionInr,
    grossEarningsInr,
    pfDeductionInr,
    professionalTaxInr,
    netPayableInr,
  };
}

/**
 * Computes guest loyalty points (1 point per INR 100 spent), tier, and voucher redemption value.
 */
export function computeGuestLoyaltyStatus(lifetimeSpendInr: number): GuestLoyaltyComputation {
  const points = Math.max(0, Math.floor(lifetimeSpendInr / 100));
  let tier: GuestLoyaltyComputation['tier'] = 'Silver';
  let nextTierPointsNeeded = Math.max(0, 500 - points);

  if (points >= 3500) {
    tier = 'Royal Heritage';
    nextTierPointsNeeded = 0;
  } else if (points >= 1500) {
    tier = 'Platinum';
    nextTierPointsNeeded = 3500 - points;
  } else if (points >= 500) {
    tier = 'Gold';
    nextTierPointsNeeded = 1500 - points;
  }

  // 1 point = INR 2 redeemable credit
  const redeemableValueInr = points * 2;
  return {
    points,
    tier,
    nextTierPointsNeeded,
    redeemableValueInr,
  };
}
