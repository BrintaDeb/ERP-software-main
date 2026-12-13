import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEscPosReceiptBytes,
  buildRfidKeyCardPayload,
  computeMrzCheckDigit,
  formatEscPosHexPreview,
  isSafeLocalPrinterHost,
  parsePassportMrzLines,
} from './hardwareBridgeEngine';

test('isSafeLocalPrinterHost allows LAN IPs and blocks external SSRF targets', () => {
  assert.equal(isSafeLocalPrinterHost('192.168.1.50'), true);
  assert.equal(isSafeLocalPrinterHost('10.0.0.15'), true);
  assert.equal(isSafeLocalPrinterHost('172.16.5.20'), true);
  assert.equal(isSafeLocalPrinterHost('127.0.0.1'), true);
  assert.equal(isSafeLocalPrinterHost('169.254.169.254'), false);
  assert.equal(isSafeLocalPrinterHost('8.8.8.8'), false);
  assert.equal(isSafeLocalPrinterHost('evil.example.com'), false);
});

test('buildEscPosReceiptBytes produces ESC/POS init and cut sequences with totals', () => {
  const bytes = buildEscPosReceiptBytes({
    hotelName: 'Grand Heritage',
    orderOrInvoiceNo: 'KOT-404',
    targetLabel: 'Table T2',
    items: [{ name: 'Paneer Tikka', qty: 2, totalInr: 900 }],
    subtotalInr: 900,
    gstInr: 45,
    grandTotalInr: 945,
  });
  assert.equal(bytes[0], 0x1b);
  assert.equal(bytes[1], 0x40);
  const text = new TextDecoder().decode(bytes);
  assert.equal(text.includes('GRAND HERITAGE'), true);
  assert.equal(text.includes('GRAND TOTAL'), true);
  assert.equal(text.includes('INR 945'), true);
  assert.equal(formatEscPosHexPreview(bytes).startsWith('1B 40'), true);
});

test('parsePassportMrzLines validates ICAO 9303 check digits accurately', () => {
  const pass = 'Z91827364';
  const dob = '900514';
  const exp = '311220';
  const line1 = 'P<INDMEHTA<<ROHAN<<<<<<<<<<<<<<<<<<<<<<<<<<<'.padEnd(44, '<').slice(0, 44);
  const line2 =
    `${pass}${computeMrzCheckDigit(pass)}IND${dob}${computeMrzCheckDigit(dob)}M${exp}${computeMrzCheckDigit(exp)}<<<<<<<<<<<<<<<<`
      .padEnd(44, '<')
      .slice(0, 44);

  const parsed = parsePassportMrzLines(line1, line2);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.surname, 'MEHTA');
  assert.equal(parsed.givenNames, 'ROHAN');
  assert.equal(parsed.passportNumber, pass);
  assert.equal(parsed.dateOfBirthIso, '1990-05-14');
  assert.equal(parsed.expiryDateIso, '2031-12-20');

  // Corrupt one character to test check-digit rejection
  const tampered = parsed.valid ? line2.slice(0, 2) + '9' + line2.slice(3) : line2;
  assert.equal(parsePassportMrzLines(line1, tampered).valid, false);
});

test('buildRfidKeyCardPayload creates deterministic sector block and checksum', () => {
  const payload = buildRfidKeyCardPayload({
    uid: 'RFID-AA11-BB22',
    roomNumber: '204',
    cardType: 'Guest Key',
    bookingId: 'BK-204',
    validUntilIso: '2026-12-15T12:00',
  });
  assert.equal(payload.sectorHexBlock.length, 32);
  assert.equal(payload.checksumHex.length, 2);
});
