/**
 * Pure Hardware Bridge Engine (#5):
 * 1. Binary ESC/POS Thermal Receipt & KOT Byte Encoder (58mm/80mm printers)
 * 2. ISO-14443A RFID Hotel Keycard Sector Payload Builder
 * 3. ICAO 9303 TD3 Passport MRZ Parser & 7-3-1 Check Digit Verifier
 * 4. UIDAI Aadhaar Secure QR Parser & SSRF-Safe LAN Printer Validator
 */

export interface EscPosReceiptInput {
  hotelName: string;
  subtitle?: string;
  orderOrInvoiceNo: string;
  targetLabel: string;
  items: { name: string; qty: number; totalInr: number }[];
  subtotalInr: number;
  gstInr: number;
  grandTotalInr: number;
  paperWidthCols?: 32 | 42;
}

export interface RfidKeyPayload {
  uid: string;
  roomNumber: string;
  cardType: 'Guest Key' | 'Master Key' | 'Housekeeping Pass';
  bookingId: string;
  validUntilIso: string;
  sectorHexBlock: string;
  checksumHex: string;
}

export interface ParsedPassportMrz {
  valid: boolean;
  documentCode: string;
  issuingCountry: string;
  surname: string;
  givenNames: string;
  passportNumber: string;
  nationality: string;
  dateOfBirthIso: string;
  sex: string;
  expiryDateIso: string;
  checks: {
    passportDigitOk: boolean;
    dobDigitOk: boolean;
    expiryDigitOk: boolean;
  };
  error?: string;
}

/** Strict SSRF guard: only RFC1918 LAN IPv4 addresses or loopback are valid local printer targets. */
export function isSafeLocalPrinterHost(rawHost: string): boolean {
  const host = rawHost.trim().split(':')[0];
  if (host === '127.0.0.1' || host === 'localhost') return true;
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const octets = m.slice(1).map(Number);
  if (octets.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return false;
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function asciiBytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out.push(code >= 0x20 && code <= 0x7e ? code : code === 0x0a ? 0x0a : 0x20);
  }
  return out;
}

function padLine(left: string, right: string, width: number): string {
  const cleanL = left.trim().slice(0, Math.max(8, width - right.length - 1));
  const spaces = Math.max(1, width - cleanL.length - right.length);
  return `${cleanL}${' '.repeat(spaces)}${right}`;
}

/**
 * Generates real binary ESC/POS byte stream (init, centered header, bold totals, paper cut)
 * for direct WebUSB / WebSerial / TCP-9100 thermal receipt printing.
 */
export function buildEscPosReceiptBytes(input: EscPosReceiptInput): Uint8Array {
  const width = input.paperWidthCols ?? 42;
  const sep = '-'.repeat(width);
  const bytes: number[] = [];
  const push = (...nums: number[]) => bytes.push(...nums);
  const line = (txt: string) => push(...asciiBytes(`${txt}\n`));

  // ESC @ (Initialize), ESC a 1 (Center), ESC E 1 (Bold on)
  push(0x1b, 0x40);
  push(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
  line(input.hotelName.toUpperCase());
  push(0x1b, 0x45, 0x00);
  if (input.subtitle) line(input.subtitle);
  line(`${input.orderOrInvoiceNo} | ${input.targetLabel}`);
  push(0x1b, 0x61, 0x00); // Left align
  line(sep);

  for (const item of input.items) {
    const left = `${item.qty}x ${item.name}`;
    const right = `INR ${Math.round(item.totalInr)}`;
    line(padLine(left, right, width));
  }

  line(sep);
  line(padLine('Subtotal', `INR ${Math.round(input.subtotalInr)}`, width));
  line(padLine('GST Tax', `INR ${Math.round(input.gstInr)}`, width));
  push(0x1b, 0x45, 0x01);
  line(padLine('GRAND TOTAL', `INR ${Math.round(input.grandTotalInr)}`, width));
  push(0x1b, 0x45, 0x00);
  line(sep);
  push(0x1b, 0x61, 0x01);
  line('THANK YOU FOR YOUR VISIT');
  push(0x0a, 0x0a, 0x0a);
  // GS V 66 3 (Feed and partial paper cut)
  push(0x1d, 0x56, 0x42, 0x03);

  return new Uint8Array(bytes);
}

export function formatEscPosHexPreview(bytes: Uint8Array, maxBytes = 64): string {
  return Array.from(bytes.slice(0, maxBytes))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

export function buildRfidKeyCardPayload(params: {
  uid: string;
  roomNumber: string;
  cardType: RfidKeyPayload['cardType'];
  bookingId: string;
  validUntilIso: string;
}): RfidKeyPayload {
  const seed = `${params.uid}|${params.roomNumber}|${params.cardType}|${params.bookingId}|${params.validUntilIso}`;
  let xorSum = 0x5a;
  let hex = '';
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    xorSum = (xorSum ^ ((c + i * 7) & 0xff)) & 0xff;
    if (hex.length < 32) {
      hex += (c & 0xff).toString(16).padStart(2, '0').toUpperCase();
    }
  }
  return {
    uid: params.uid,
    roomNumber: params.roomNumber,
    cardType: params.cardType,
    bookingId: params.bookingId,
    validUntilIso: params.validUntilIso,
    sectorHexBlock: hex.padEnd(32, '0').slice(0, 32),
    checksumHex: xorSum.toString(16).padStart(2, '0').toUpperCase(),
  };
}

const MRZ_WEIGHTS = [7, 3, 1];

export function computeMrzCheckDigit(field: string): number {
  let sum = 0;
  for (let i = 0; i < field.length; i++) {
    const ch = field[i];
    let val = 0;
    if (ch >= '0' && ch <= '9') {
      val = ch.charCodeAt(0) - 48;
    } else if (ch >= 'A' && ch <= 'Z') {
      val = ch.charCodeAt(0) - 55; // A=10 .. Z=35
    } else {
      val = 0; // '<' filler
    }
    sum += val * MRZ_WEIGHTS[i % 3];
  }
  return sum % 10;
}

function yymmddToIso(yymmdd: string, pivotYear = 35): string {
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const century = yy > pivotYear ? '19' : '20';
  return `${century}${String(yy).padStart(2, '0')}-${mm}-${dd}`;
}

/** Parses standard 2-line 44-character ICAO 9303 TD3 passport MRZ strings. */
export function parsePassportMrzLines(rawLine1: string, rawLine2: string): ParsedPassportMrz {
  const l1 = rawLine1.trim().toUpperCase().replace(/\s+/g, '');
  const l2 = rawLine2.trim().toUpperCase().replace(/\s+/g, '');

  if (l1.length < 44 || l2.length < 44 || !l1.startsWith('P')) {
    return {
      valid: false,
      documentCode: '',
      issuingCountry: '',
      surname: '',
      givenNames: '',
      passportNumber: '',
      nationality: '',
      dateOfBirthIso: '',
      sex: '',
      expiryDateIso: '',
      checks: { passportDigitOk: false, dobDigitOk: false, expiryDigitOk: false },
      error: 'Enter valid 44-character TD3 Passport MRZ lines (Line 1 starts with P<).',
    };
  }

  const documentCode = l1.slice(0, 2).replace(/</g, '');
  const issuingCountry = l1.slice(2, 5).replace(/</g, '');
  const [rawSurname = '', rawGiven = ''] = l1.slice(5, 44).split('<<');
  const surname = rawSurname.replace(/</g, ' ').trim();
  const givenNames = rawGiven.replace(/</g, ' ').trim();

  const rawPass = l2.slice(0, 9);
  const passCheck = Number(l2[9]);
  const nationality = l2.slice(10, 13).replace(/</g, '');
  const rawDob = l2.slice(13, 19);
  const dobCheck = Number(l2[19]);
  const sex = l2[20] === '<' ? 'X' : l2[20];
  const rawExp = l2.slice(21, 27);
  const expCheck = Number(l2[27]);

  const passportDigitOk = computeMrzCheckDigit(rawPass) === passCheck;
  const dobDigitOk = computeMrzCheckDigit(rawDob) === dobCheck;
  const expiryDigitOk = computeMrzCheckDigit(rawExp) === expCheck;

  return {
    valid: passportDigitOk && dobDigitOk && expiryDigitOk,
    documentCode,
    issuingCountry,
    surname,
    givenNames,
    passportNumber: rawPass.replace(/</g, ''),
    nationality,
    dateOfBirthIso: yymmddToIso(rawDob, 26),
    sex,
    expiryDateIso: yymmddToIso(rawExp, 85),
    checks: { passportDigitOk, dobDigitOk, expiryDigitOk },
    error:
      passportDigitOk && dobDigitOk && expiryDigitOk
        ? undefined
        : 'MRZ check-digit verification failed on scanned line.',
  };
}
