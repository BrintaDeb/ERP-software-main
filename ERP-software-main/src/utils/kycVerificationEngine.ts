import { IdProofType } from '../types/hotel';
import { detectSuspiciousPayload } from '../lib/securityEngine';

export type CitizenCategory = 'indian' | 'international';

export type VisaCategory =
  | 'Tourist e-Visa'
  | 'Business Visa'
  | 'Medical Visa'
  | 'OCI Card'
  | 'Diplomatic / Official'
  | 'Employment / Student'
  | 'Nepal / Bhutan Treaty (Visa-Exempt)';

export interface KycVerificationInput {
  citizenType: CitizenCategory;
  guestName: string;
  nationality: string;
  isoCountryCode?: string; // 3-letter ICAO/ISO-3 code e.g. IND, USA, GBR, BGD
  dateOfBirth?: string; // YYYY-MM-DD
  documentType: IdProofType;
  documentNumber: string;
  documentExpiry?: string; // YYYY-MM-DD (required for passports)
  issuingCountry?: string;
  // International FRRO Form C fields
  visaCategory?: VisaCategory;
  visaNumber?: string;
  visaExpiry?: string; // YYYY-MM-DD
  portOfEntry?: string;
  arrivalDateInIndia?: string; // YYYY-MM-DD
  // Optional ICAO Doc 9303 TD3 2-line Machine-Readable Zone (44 chars x 2)
  mrzLine1?: string;
  mrzLine2?: string;
  // Stay context for validity checks
  businessDate: string; // YYYY-MM-DD
  checkOutDate?: string; // YYYY-MM-DD
}

export interface KycCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface KycVerificationResult {
  passed: boolean;
  status: 'verified' | 'rejected';
  score: number; // 0..100
  citizenType: CitizenCategory;
  documentType: IdProofType;
  normalizedNumber: string; // Ephemeral in-memory only — NEVER persist in plaintext
  maskedNumber: string;
  maskedVisaNumber?: string;
  frroRequired: boolean;
  frroReady: boolean;
  mrzVerified: boolean;
  checks: KycCheckItem[];
  blockingErrors: string[];
  warnings: string[];
}

export const INTERNATIONAL_COUNTRIES: { code: string; name: string; visaExempt?: boolean }[] = [
  { code: 'USA', name: 'United States' },
  { code: 'GBR', name: 'United Kingdom' },
  { code: 'BGD', name: 'Bangladesh' },
  { code: 'AUS', name: 'Australia' },
  { code: 'CAN', name: 'Canada' },
  { code: 'DEU', name: 'Germany' },
  { code: 'FRA', name: 'France' },
  { code: 'JPN', name: 'Japan' },
  { code: 'SGP', name: 'Singapore' },
  { code: 'ARE', name: 'United Arab Emirates' },
  { code: 'NPL', name: 'Nepal', visaExempt: true },
  { code: 'BTN', name: 'Bhutan', visaExempt: true },
  { code: 'LKA', name: 'Sri Lanka' },
  { code: 'MYS', name: 'Malaysia' },
  { code: 'THA', name: 'Thailand' },
  { code: 'NLD', name: 'Netherlands' },
  { code: 'CHE', name: 'Switzerland' },
  { code: 'ITA', name: 'Italy' },
  { code: 'KOR', name: 'South Korea' },
  { code: 'NZL', name: 'New Zealand' },
  { code: 'OTH', name: 'Other Foreign National' },
];

export const INDIAN_PORTS_OF_ENTRY = [
  'Agartala ICP (Akhaura)',
  'Maharaja Bir Bikram Airport (IXA)',
  'Kolkata Netaji Subhas Airport (CCU)',
  'Delhi Indira Gandhi Intl (DEL)',
  'Mumbai Chhatrapati Shivaji Intl (BOM)',
  'Bengaluru Kempegowda Intl (BLR)',
  'Guwahati Lokpriya Gopinath Intl (GAU)',
  'Chennai Intl Airport (MAA)',
  'Haridaspur Land ICP',
] as const;

export const VALID_INDIAN_RTO_STATES = new Set([
  'AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'DD', 'DL', 'DN', 'GA', 'GJ',
  'HP', 'HR', 'JH', 'JK', 'KA', 'KL', 'LA', 'LD', 'MH', 'ML', 'MN', 'MP',
  'MZ', 'NL', 'OD', 'OR', 'PB', 'PY', 'RJ', 'SK', 'TN', 'TR', 'TS', 'UK',
  'UP', 'WB',
]);

// ============================================================================
// 1. UIDAI VERHOEFF DIHEDRAL-GROUP CHECKSUM (OFFICIAL AADHAAR ALGORITHM)
// ============================================================================

const VERHOEFF_D: readonly (readonly number[])[] = [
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

const VERHOEFF_P: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

const VERHOEFF_INV: readonly number[] = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

export function validateVerhoeffChecksum(digits: string): boolean {
  if (!/^[0-9]+$/.test(digits)) return false;
  let c = 0;
  const len = digits.length;
  for (let i = 0; i < len; i++) {
    const digit = digits.charCodeAt(len - 1 - i) - 48;
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][digit]];
  }
  return c === 0;
}

export function generateVerhoeffCheckDigit(partialDigits: string): string {
  let c = 0;
  const len = partialDigits.length;
  for (let i = 0; i < len; i++) {
    const digit = partialDigits.charCodeAt(len - 1 - i) - 48;
    c = VERHOEFF_D[c][VERHOEFF_P[(i + 1) % 8][digit]];
  }
  return String(VERHOEFF_INV[c]);
}

// ============================================================================
// 2. ICAO DOC 9303 MOD-10 CHECKSUM & TD3 PASSPORT MRZ PARSER
// ============================================================================

const ICAO_WEIGHTS = [7, 3, 1] as const;

export function computeIcaoCheckDigit(input: string): number {
  let sum = 0;
  const upper = input.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    const ch = upper[i];
    let val = 0;
    if (ch >= '0' && ch <= '9') {
      val = ch.charCodeAt(0) - 48;
    } else if (ch >= 'A' && ch <= 'Z') {
      val = ch.charCodeAt(0) - 55; // A=10 .. Z=35
    } else {
      val = 0; // '<' filler
    }
    sum += val * ICAO_WEIGHTS[i % 3];
  }
  return sum % 10;
}

export interface ParsedMrzResult {
  validFormat: boolean;
  passportNumber: string;
  issuingState: string;
  nationality: string;
  surname: string;
  givenNames: string;
  dobYYMMDD: string;
  expiryYYMMDD: string;
  sex: string;
  passportCheckOk: boolean;
  dobCheckOk: boolean;
  expiryCheckOk: boolean;
  compositeCheckOk: boolean;
  allChecksPassed: boolean;
  errors: string[];
}

export function parseIcaoTd3Mrz(line1Raw: string, line2Raw: string): ParsedMrzResult {
  const line1 = line1Raw.trim().toUpperCase().replace(/\s+/g, '');
  const line2 = line2Raw.trim().toUpperCase().replace(/\s+/g, '');
  const errors: string[] = [];

  if (line1.length !== 44 || line2.length !== 44) {
    errors.push(`ICAO TD3 MRZ requires exactly 44 characters per line (got ${line1.length} and ${line2.length}).`);
  }
  if (!line1.startsWith('P')) {
    errors.push('MRZ Line 1 must start with document type "P" (Passport).');
  }
  if (!/^[A-Z0-9<]+$/.test(line1) || !/^[A-Z0-9<]+$/.test(line2)) {
    errors.push('MRZ may contain only uppercase A-Z, digits 0-9, and "<" fillers.');
  }

  if (errors.length > 0) {
    return {
      validFormat: false,
      passportNumber: '',
      issuingState: '',
      nationality: '',
      surname: '',
      givenNames: '',
      dobYYMMDD: '',
      expiryYYMMDD: '',
      sex: '',
      passportCheckOk: false,
      dobCheckOk: false,
      expiryCheckOk: false,
      compositeCheckOk: false,
      allChecksPassed: false,
      errors,
    };
  }

  const issuingState = line1.slice(2, 5).replace(/</g, '');
  const nameSection = line1.slice(5);
  const [rawSurname = '', rawGiven = ''] = nameSection.split('<<');
  const surname = rawSurname.replace(/</g, ' ').trim();
  const givenNames = rawGiven.replace(/</g, ' ').trim();

  const rawPassField = line2.slice(0, 9);
  const passportNumber = rawPassField.replace(/</g, '');
  const passCheckChar = line2[9];
  const nationality = line2.slice(10, 13).replace(/</g, '');
  const dobYYMMDD = line2.slice(13, 19);
  const dobCheckChar = line2[19];
  const sex = line2[20];
  const expiryYYMMDD = line2.slice(21, 27);
  const expiryCheckChar = line2[27];
  const optionalData = line2.slice(28, 42);
  const optionalCheckChar = line2[42];
  const compositeCheckChar = line2[43];

  const passportCheckOk = String(computeIcaoCheckDigit(rawPassField)) === passCheckChar;
  const dobCheckOk =
    /^[0-9]{6}$/.test(dobYYMMDD) && String(computeIcaoCheckDigit(dobYYMMDD)) === dobCheckChar;
  const expiryCheckOk =
    /^[0-9]{6}$/.test(expiryYYMMDD) &&
    String(computeIcaoCheckDigit(expiryYYMMDD)) === expiryCheckChar;

  const compositeInput =
    rawPassField +
    passCheckChar +
    dobYYMMDD +
    dobCheckChar +
    expiryYYMMDD +
    expiryCheckChar +
    optionalData +
    optionalCheckChar;
  const compositeCheckOk = String(computeIcaoCheckDigit(compositeInput)) === compositeCheckChar;

  if (!passportCheckOk) errors.push('MRZ passport number Mod-10 check digit mismatch.');
  if (!dobCheckOk) errors.push('MRZ date-of-birth Mod-10 check digit mismatch.');
  if (!expiryCheckOk) errors.push('MRZ passport expiry Mod-10 check digit mismatch.');
  if (!compositeCheckOk) errors.push('MRZ composite integrity check digit mismatch.');

  return {
    validFormat: true,
    passportNumber,
    issuingState,
    nationality,
    surname,
    givenNames,
    dobYYMMDD,
    expiryYYMMDD,
    sex,
    passportCheckOk,
    dobCheckOk,
    expiryCheckOk,
    compositeCheckOk,
    allChecksPassed: passportCheckOk && dobCheckOk && expiryCheckOk && compositeCheckOk,
    errors,
  };
}

// ============================================================================
// 3. STRICT DATA MASKING (ZERO PLAINTEXT DISPLAY / STORAGE OUTSIDE VAULT)
// ============================================================================

export function normalizeDocumentNumber(docType: IdProofType, raw: string): string {
  const cleaned = raw.trim().toUpperCase();
  if (docType === 'Aadhaar Card') {
    return cleaned.replace(/[\s-]+/g, '');
  }
  return cleaned.replace(/[\s-]+/g, '');
}

export function maskDocumentNumber(docType: IdProofType, raw: string): string {
  const norm = normalizeDocumentNumber(docType, raw);
  if (!norm) return '****';
  if (docType === 'Aadhaar Card') {
    // UIDAI Aadhaar Act compliance: show ONLY the last 4 digits
    const last4 = norm.slice(-4);
    return `XXXX-XXXX-${last4}`;
  }
  if (docType === 'PAN Card' && norm.length >= 10) {
    return `${norm.slice(0, 3)}****${norm.slice(-3)}`;
  }
  if (docType === 'Passport') {
    if (norm.length <= 4) return `${norm.slice(0, 1)}***`;
    return `${norm.slice(0, 2)}${'*'.repeat(Math.max(3, norm.length - 4))}${norm.slice(-2)}`;
  }
  if (norm.length <= 4) return `****`;
  return `${norm.slice(0, 2)}${'*'.repeat(Math.max(4, norm.length - 6))}${norm.slice(-4)}`;
}

export function maskVisaNumber(raw: string | undefined): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const norm = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (norm.length <= 4) return '****';
  return `${norm.slice(0, 2)}${'*'.repeat(Math.max(3, norm.length - 4))}${norm.slice(-2)}`;
}

// ============================================================================
// 4. DATE & AGE HELPERS
// ============================================================================

function isValidIsoDate(val: string | undefined): val is string {
  if (!val || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(val)) return false;
  const parsed = Date.parse(`${val}T00:00:00Z`);
  if (Number.isNaN(parsed)) return false;
  const d = new Date(parsed);
  return d.toISOString().slice(0, 10) === val;
}

function diffDays(laterIso: string, earlierIso: string): number {
  const a = Date.parse(`${laterIso}T00:00:00Z`);
  const b = Date.parse(`${earlierIso}T00:00:00Z`);
  return Math.round((a - b) / (24 * 60 * 60 * 1000));
}

function isoToYYMMDD(iso: string): string {
  // YYYY-MM-DD -> YYMMDD
  return iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10);
}

// ============================================================================
// 5. MAIN DETERMINISTIC PRE-ONBOARDING IDENTITY VERIFICATION ENGINE
// ============================================================================

export function verifyGuestIdentity(input: KycVerificationInput): KycVerificationResult {
  const checks: KycCheckItem[] = [];
  const normNumber = normalizeDocumentNumber(input.documentType, input.documentNumber);
  const maskedNumber = maskDocumentNumber(input.documentType, normNumber);
  const maskedVisa = maskVisaNumber(input.visaNumber);
  const refDate = isValidIsoDate(input.businessDate) ? input.businessDate : '2026-12-05';
  const stayEnd = isValidIsoDate(input.checkOutDate) ? input.checkOutDate : refDate;
  const frroRequired = input.citizenType === 'international';

  // 1. Security Injection Screening across all string inputs
  const fieldsToScan = [
    input.guestName,
    input.nationality,
    input.documentNumber,
    input.visaNumber ?? '',
    input.portOfEntry ?? '',
    input.mrzLine1 ?? '',
    input.mrzLine2 ?? '',
  ];
  let threatFound: string | null = null;
  for (const f of fieldsToScan) {
    const res = detectSuspiciousPayload(f);
    if (res.suspicious) {
      threatFound = `${res.category} detected in identity payload`;
      break;
    }
  }
  if (threatFound) {
    checks.push({
      id: 'payload-security',
      label: 'Input Security & Anti-Injection Screen',
      status: 'fail',
      detail: threatFound,
    });
  } else {
    checks.push({
      id: 'payload-security',
      label: 'Input Security & Anti-Injection Screen',
      status: 'pass',
      detail: 'Payload sanitized — zero XSS/SQLi/NoSQL injection patterns.',
    });
  }

  // 2. Guest Full Name verification
  const cleanName = input.guestName.trim();
  if (cleanName.length < 2 || !/^[a-zA-Z.\s'-]{2,100}$/.test(cleanName)) {
    checks.push({
      id: 'guest-name',
      label: 'Primary Guest Legal Name',
      status: 'fail',
      detail: 'Enter a valid full name matching the official ID (letters, spaces, dots, hyphens only).',
    });
  } else {
    checks.push({
      id: 'guest-name',
      label: 'Primary Guest Legal Name',
      status: 'pass',
      detail: `Name "${cleanName}" matches statutory formatting rules.`,
    });
  }

  // 3. Date of Birth & Age Check (Mandatory for International, Recommended for Indian)
  if (input.dateOfBirth && input.dateOfBirth.trim()) {
    if (!isValidIsoDate(input.dateOfBirth)) {
      checks.push({
        id: 'dob-age',
        label: 'Date of Birth & Legal Adult Check',
        status: 'fail',
        detail: 'Invalid Date of Birth format (expected YYYY-MM-DD).',
      });
    } else {
      const ageDays = diffDays(refDate, input.dateOfBirth);
      const ageYears = ageDays / 365.25;
      if (ageYears < 18) {
        checks.push({
          id: 'dob-age',
          label: 'Date of Birth & Legal Adult Check',
          status: 'fail',
          detail: 'Primary check-in guest must be at least 18 years old.',
        });
      } else if (ageYears > 115) {
        checks.push({
          id: 'dob-age',
          label: 'Date of Birth & Legal Adult Check',
          status: 'fail',
          detail: 'Date of Birth exceeds realistic age bounds.',
        });
      } else {
        checks.push({
          id: 'dob-age',
          label: 'Date of Birth & Legal Adult Check',
          status: 'pass',
          detail: `Verified adult guest (${Math.floor(ageYears)} yrs on ${refDate}).`,
        });
      }
    }
  } else if (input.citizenType === 'international') {
    checks.push({
      id: 'dob-age',
      label: 'Date of Birth & Legal Adult Check',
      status: 'fail',
      detail: 'Date of Birth is mandatory for International Guests (FRRO Form C).',
    });
  }

  let mrzVerified = false;
  let frroReady = !frroRequired;

  // 4. CITIZENSHIP-SPECIFIC DOCUMENT VERIFICATION
  if (input.citizenType === 'indian') {
    // Check Nationality consistency
    if (input.nationality.trim().toLowerCase() !== 'indian' && input.nationality.trim().toLowerCase() !== 'india') {
      checks.push({
        id: 'nationality-match',
        label: 'Indian Citizenship Classification',
        status: 'warn',
        detail: `Nationality entered as "${input.nationality}" under Indian Citizen mode — switch to International Guest for foreign passports.`,
      });
    } else {
      checks.push({
        id: 'nationality-match',
        label: 'Indian Citizenship Classification',
        status: 'pass',
        detail: 'Classified as Indian Resident / Citizen (Domestic KYC).',
      });
    }

    if (input.documentType === 'Aadhaar Card') {
      const formatOk = /^[2-9][0-9]{11}$/.test(normNumber);
      const isRepeated = /^([0-9])\1{11}$/.test(normNumber);
      const isSequential =
        normNumber === '234567890123' ||
        normNumber === '987654321098' ||
        normNumber === '123456789012';
      if (!formatOk) {
        checks.push({
          id: 'aadhaar-format',
          label: 'UIDAI Aadhaar 12-Digit Format',
          status: 'fail',
          detail: 'Aadhaar must be exactly 12 numeric digits and cannot start with 0 or 1.',
        });
      } else if (isRepeated || isSequential) {
        checks.push({
          id: 'aadhaar-format',
          label: 'UIDAI Aadhaar Anti-Fake Pattern',
          status: 'fail',
          detail: 'Rejected repetitive or sequential placeholder Aadhaar number.',
        });
      } else {
        checks.push({
          id: 'aadhaar-format',
          label: 'UIDAI Aadhaar 12-Digit Format',
          status: 'pass',
          detail: `Valid 12-digit structure (masked as ${maskedNumber}).`,
        });

        const verhoeffOk = validateVerhoeffChecksum(normNumber);
        checks.push({
          id: 'aadhaar-verhoeff',
          label: 'UIDAI Verhoeff Cryptographic Checksum',
          status: verhoeffOk ? 'pass' : 'fail',
          detail: verhoeffOk
            ? 'Official UIDAI Verhoeff dihedral checksum PASSED — zero transposition errors.'
            : 'UIDAI Verhoeff checksum FAILED — verify every digit against the physical/e-Aadhaar card.',
        });
      }
    } else if (input.documentType === 'PAN Card') {
      const panOk = /^[A-Z]{3}[PCHFATBLJG][A-Z][0-9]{4}[A-Z]$/.test(normNumber);
      if (!panOk) {
        checks.push({
          id: 'pan-format',
          label: 'Income Tax PAN Structure',
          status: 'fail',
          detail: 'Invalid PAN format. Expected 10 characters: 5 letters (4th = entity code P/C/H/F), 4 digits, 1 letter (e.g. ABCDE1234F).',
        });
      } else {
        const entityCode = normNumber[3];
        checks.push({
          id: 'pan-format',
          label: 'Income Tax PAN Structure',
          status: 'pass',
          detail: `Valid 10-char PAN (Entity Code "${entityCode}", masked ${maskedNumber}).`,
        });
        const nameParts = cleanName.toUpperCase().split(/\s+/).filter(Boolean);
        const surname = nameParts.length > 1 ? nameParts[nameParts.length - 1] : nameParts[0] || '';
        const expectedInitial = surname[0];
        if (entityCode === 'P' && expectedInitial && normNumber[4] !== expectedInitial) {
          checks.push({
            id: 'pan-surname',
            label: 'PAN 5th-Letter Surname Cross-Check',
            status: 'warn',
            detail: `PAN 5th letter is "${normNumber[4]}", while guest surname starts with "${expectedInitial}". Verify physical card.`,
          });
        } else if (entityCode === 'P') {
          checks.push({
            id: 'pan-surname',
            label: 'PAN 5th-Letter Surname Cross-Check',
            status: 'pass',
            detail: `5th letter "${normNumber[4]}" matches guest surname initial.`,
          });
        }
      }
    } else if (input.documentType === 'Passport') {
      const indianPassOk = /^[A-PR-WY][1-9][0-9]{6}$/.test(normNumber);
      checks.push({
        id: 'indian-passport-format',
        label: 'Indian Passport MEA Format',
        status: indianPassOk ? 'pass' : 'fail',
        detail: indianPassOk
          ? `Valid 8-character Indian Passport (${maskedNumber}).`
          : 'Invalid Indian Passport format. Expected 1 letter (excluding Q/X/Z) followed by 7 digits (e.g. Z4921803).',
      });
      if (!isValidIsoDate(input.documentExpiry)) {
        checks.push({
          id: 'passport-expiry',
          label: 'Passport Expiry Validation',
          status: 'fail',
          detail: 'Passport expiry date is required.',
        });
      } else if (diffDays(input.documentExpiry, stayEnd) < 0) {
        checks.push({
          id: 'passport-expiry',
          label: 'Passport Expiry Validation',
          status: 'fail',
          detail: `Passport expired (${input.documentExpiry}) prior to checkout (${stayEnd}).`,
        });
      } else {
        checks.push({
          id: 'passport-expiry',
          label: 'Passport Expiry Validation',
          status: 'pass',
          detail: `Passport valid until ${input.documentExpiry}.`,
        });
      }
    } else if (input.documentType === 'Driving License') {
      const rtoState = normNumber.slice(0, 2);
      const dlPatternOk = /^[A-Z]{2}[0-9]{2}(19|20)[0-9]{2}[0-9]{7}$/.test(normNumber);
      const currentYear = Number(refDate.slice(0, 4));
      const issueYear = Number(normNumber.slice(4, 8));
      const yearOk = issueYear >= 1960 && issueYear <= currentYear;

      if (!dlPatternOk || !VALID_INDIAN_RTO_STATES.has(rtoState) || !yearOk) {
        checks.push({
          id: 'dl-format',
          label: 'Parivahan Driving License RTO Check',
          status: 'fail',
          detail: 'Invalid Indian Driving License. Expected 15 chars: State RTO (e.g. TR01) + Issue Year (YYYY) + 7 digits.',
        });
      } else {
        checks.push({
          id: 'dl-format',
          label: 'Parivahan Driving License RTO Check',
          status: 'pass',
          detail: `Valid ${rtoState} RTO Driving License issued ${issueYear} (${maskedNumber}).`,
        });
      }
    } else if (input.documentType === 'Voter ID') {
      const epicOk = /^[A-Z]{3}[0-9]{7}$/.test(normNumber);
      checks.push({
        id: 'voter-format',
        label: 'ECI Voter ID (EPIC) Format',
        status: epicOk ? 'pass' : 'fail',
        detail: epicOk
          ? `Valid 10-character EPIC Voter ID (${maskedNumber}).`
          : 'Invalid Voter ID. Expected 3 uppercase letters followed by 7 digits (e.g. ABC1234567).',
      });
    }
  } else {
    // INTERNATIONAL GUEST (FOREIGN NATIONAL) — STRICT PASSPORT + FRRO FORM C GATE
    if (input.documentType !== 'Passport') {
      checks.push({
        id: 'intl-doc-type',
        label: 'Mandatory Foreign Passport Requirement',
        status: 'fail',
        detail: 'International guests MUST present a valid Foreign Passport (domestic IDs are not legally accepted under Indian FRRO rules).',
      });
    } else {
      checks.push({
        id: 'intl-doc-type',
        label: 'Mandatory Foreign Passport Requirement',
        status: 'pass',
        detail: 'International Passport selected for FRRO Form C compliance.',
      });
    }

    const isoCode = (input.isoCountryCode ?? '').trim().toUpperCase();
    const natLower = input.nationality.trim().toLowerCase();
    if (!natLower || natLower === 'indian' || natLower === 'india' || isoCode === 'IND') {
      checks.push({
        id: 'intl-nationality',
        label: 'Foreign Nationality & Country Code',
        status: 'fail',
        detail: 'Select a non-Indian nationality for International Guest onboarding.',
      });
    } else {
      checks.push({
        id: 'intl-nationality',
        label: 'Foreign Nationality & Country Code',
        status: 'pass',
        detail: `Foreign nationality confirmed: ${input.nationality}${isoCode ? ` (${isoCode})` : ''}.`,
      });
    }

    const passFormatOk =
      /^[A-Z0-9]{6,12}$/.test(normNumber) &&
      /[0-9]/.test(normNumber) &&
      !/^([A-Z0-9])\1+$/.test(normNumber);
    checks.push({
      id: 'intl-passport-format',
      label: 'ICAO Doc 9303 Passport Number',
      status: passFormatOk ? 'pass' : 'fail',
      detail: passFormatOk
        ? `Valid ICAO alphanumeric passport format (${maskedNumber}).`
        : 'Passport number must be 6–12 alphanumeric characters containing at least one digit.',
    });

    // Passport Expiry Date
    if (!isValidIsoDate(input.documentExpiry)) {
      checks.push({
        id: 'intl-passport-expiry',
        label: 'Passport Validity & Expiry Check',
        status: 'fail',
        detail: 'Passport expiry date is mandatory for International Guests.',
      });
    } else {
      const daysUntilExpiry = diffDays(input.documentExpiry, stayEnd);
      if (daysUntilExpiry < 0) {
        checks.push({
          id: 'intl-passport-expiry',
          label: 'Passport Validity & Expiry Check',
          status: 'fail',
          detail: `Passport expires on ${input.documentExpiry}, before scheduled checkout (${stayEnd}). Cannot onboard with expired passport.`,
        });
      } else if (daysUntilExpiry < 180) {
        checks.push({
          id: 'intl-passport-expiry',
          label: 'Passport Validity & Expiry Check',
          status: 'warn',
          detail: `Passport valid during stay (${input.documentExpiry}), but less than 6 months validity remaining (${daysUntilExpiry} days).`,
        });
      } else {
        checks.push({
          id: 'intl-passport-expiry',
          label: 'Passport Validity & Expiry Check',
          status: 'pass',
          detail: `Passport valid through ${input.documentExpiry} (${daysUntilExpiry} days past checkout).`,
        });
      }
    }

    // Visa / OCI / Treaty Exemption Verification (FRRO Form C)
    const isTreatyExempt =
      input.visaCategory === 'Nepal / Bhutan Treaty (Visa-Exempt)' ||
      isoCode === 'NPL' ||
      isoCode === 'BTN';
    const isOciCard = input.visaCategory === 'OCI Card';

    if (isTreatyExempt) {
      checks.push({
        id: 'intl-visa',
        label: 'Indian Visa / Treaty Status (FRRO)',
        status: 'pass',
        detail: 'Indo-Nepal / Indo-Bhutan Treaty — visa-exempt arrival recorded for FRRO Form C.',
      });
    } else {
      const cleanVisa = (input.visaNumber ?? '').trim().toUpperCase().replace(/\s+/g, '');
      const visaFmtOk = /^[A-Z0-9\-\/]{6,18}$/.test(cleanVisa);
      if (!input.visaCategory || !visaFmtOk) {
        checks.push({
          id: 'intl-visa',
          label: 'Indian Visa / OCI Number (FRRO)',
          status: 'fail',
          detail: 'Valid Indian Visa / e-Visa / OCI number (6–18 alphanumeric chars) is required before onboarding.',
        });
      } else {
        checks.push({
          id: 'intl-visa',
          label: 'Indian Visa / OCI Number (FRRO)',
          status: 'pass',
          detail: `${input.visaCategory} verified (${maskedVisa}).`,
        });
      }

      if (!isOciCard) {
        if (!isValidIsoDate(input.visaExpiry)) {
          checks.push({
            id: 'intl-visa-expiry',
            label: 'Indian Visa Expiry Coverage',
            status: 'fail',
            detail: 'Indian Visa expiry date is mandatory (except lifelong OCI Card).',
          });
        } else if (diffDays(input.visaExpiry, stayEnd) < 0) {
          checks.push({
            id: 'intl-visa-expiry',
            label: 'Indian Visa Expiry Coverage',
            status: 'fail',
            detail: `Visa expires on ${input.visaExpiry}, before guest checkout (${stayEnd}). Overstay risk blocked.`,
          });
        } else {
          checks.push({
            id: 'intl-visa-expiry',
            label: 'Indian Visa Expiry Coverage',
            status: 'pass',
            detail: `Visa remains valid through ${input.visaExpiry} (covers full stay).`,
          });
        }
      } else {
        checks.push({
          id: 'intl-visa-expiry',
          label: 'OCI Lifelong Residency Status',
          status: 'pass',
          detail: 'OCI Card grants lifelong visa-free stay in India.',
        });
      }
    }

    // Port of Entry check (FRRO Form C)
    if (!input.portOfEntry || input.portOfEntry.trim().length < 3) {
      checks.push({
        id: 'frro-port',
        label: 'FRRO Form C Port of Entry',
        status: 'fail',
        detail: 'Select or enter Indian Port of Entry for mandatory 24-hour FRRO Form C reporting.',
      });
    } else {
      checks.push({
        id: 'frro-port',
        label: 'FRRO Form C Port of Entry',
        status: 'pass',
        detail: `Entry logged via ${input.portOfEntry.trim()}.`,
      });
    }
  }

  // 5. Optional ICAO Doc 9303 MRZ 2-Line Cryptographic Verification (for any Passport)
  const hasMrz = Boolean(input.mrzLine1?.trim() || input.mrzLine2?.trim());
  if (hasMrz && input.documentType === 'Passport') {
    const mrz = parseIcaoTd3Mrz(input.mrzLine1 ?? '', input.mrzLine2 ?? '');
    if (!mrz.validFormat || !mrz.allChecksPassed) {
      checks.push({
        id: 'icao-mrz',
        label: 'ICAO Doc 9303 MRZ Cryptographic Check',
        status: 'fail',
        detail: mrz.errors.join(' '),
      });
    } else {
      // Cross-match MRZ fields against manually entered Passport, Expiry, DOB & Country
      const mismatches: string[] = [];
      if (mrz.passportNumber !== normNumber) {
        mrzVerified = false;
        mismatches.push(`Passport number mismatch (MRZ has ${maskDocumentNumber('Passport', mrz.passportNumber)})`);
      }
      if (isValidIsoDate(input.documentExpiry) && mrz.expiryYYMMDD !== isoToYYMMDD(input.documentExpiry)) {
        mismatches.push('Passport expiry date does not match MRZ');
      }
      if (isValidIsoDate(input.dateOfBirth) && mrz.dobYYMMDD !== isoToYYMMDD(input.dateOfBirth)) {
        mismatches.push('Date of birth does not match MRZ');
      }
      if (
        input.isoCountryCode &&
        input.isoCountryCode !== 'OTH' &&
        mrz.nationality !== input.isoCountryCode.toUpperCase()
      ) {
        mismatches.push(`Nationality code mismatch (MRZ: ${mrz.nationality})`);
      }

      if (mismatches.length > 0) {
        checks.push({
          id: 'icao-mrz',
          label: 'ICAO Doc 9303 MRZ Cross-Match',
          status: 'fail',
          detail: `MRZ check digits valid, but data mismatch detected: ${mismatches.join('; ')}.`,
        });
      } else {
        mrzVerified = true;
        checks.push({
          id: 'icao-mrz',
          label: 'ICAO Doc 9303 MRZ Cryptographic Check',
          status: 'pass',
          detail: 'All 4 ICAO Mod-10 check digits PASSED & cross-matched with passport fields.',
        });
      }
    }
  }

  const blockingErrors = checks.filter((c) => c.status === 'fail').map((c) => c.detail);
  const warnings = checks.filter((c) => c.status === 'warn').map((c) => c.detail);
  const passed = blockingErrors.length === 0;

  // Deterministic precision score (0..100)
  const totalChecks = Math.max(1, checks.length);
  const passPoints = checks.filter((c) => c.status === 'pass').length;
  const warnPoints = checks.filter((c) => c.status === 'warn').length * 0.7;
  const rawScore = Math.round(((passPoints + warnPoints) / totalChecks) * 100);
  const score = passed ? Math.max(85, Math.min(100, rawScore)) : Math.min(60, rawScore);

  if (frroRequired) {
    frroReady = passed;
  }

  return {
    passed,
    status: passed ? 'verified' : 'rejected',
    score,
    citizenType: input.citizenType,
    documentType: input.documentType,
    normalizedNumber: normNumber,
    maskedNumber,
    maskedVisaNumber: maskedVisa,
    frroRequired,
    frroReady,
    mrzVerified,
    checks,
    blockingErrors,
    warnings,
  };
}
