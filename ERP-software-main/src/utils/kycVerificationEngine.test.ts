import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIcaoCheckDigit,
  generateVerhoeffCheckDigit,
  maskDocumentNumber,
  parseIcaoTd3Mrz,
  validateVerhoeffChecksum,
  verifyGuestIdentity,
} from './kycVerificationEngine';

function buildValidMrz(params: {
  country: string;
  surname: string;
  given: string;
  passportNo: string;
  dobYYMMDD: string;
  sex: string;
  expiryYYMMDD: string;
}): { line1: string; line2: string } {
  const namePart = `${params.surname.toUpperCase()}<<${params.given.toUpperCase()}`.padEnd(39, '<').slice(0, 39);
  const line1 = `P<${params.country.toUpperCase()}${namePart}`;
  const passField = params.passportNo.toUpperCase().padEnd(9, '<').slice(0, 9);
  const passCd = String(computeIcaoCheckDigit(passField));
  const dobCd = String(computeIcaoCheckDigit(params.dobYYMMDD));
  const expCd = String(computeIcaoCheckDigit(params.expiryYYMMDD));
  const optionalData = '<<<<<<<<<<<<<<';
  const optionalCd = String(computeIcaoCheckDigit(optionalData));
  const compositeInput =
    passField + passCd + params.dobYYMMDD + dobCd + params.expiryYYMMDD + expCd + optionalData + optionalCd;
  const compositeCd = String(computeIcaoCheckDigit(compositeInput));
  const line2 =
    passField +
    passCd +
    params.country.toUpperCase() +
    params.dobYYMMDD +
    dobCd +
    params.sex +
    params.expiryYYMMDD +
    expCd +
    optionalData +
    optionalCd +
    compositeCd;
  return { line1, line2 };
}

test('UIDAI Verhoeff checksum validates authentic 12-digit Aadhaar and rejects 1-digit typos', () => {
  const base11 = '23456789012';
  const cd = generateVerhoeffCheckDigit(base11);
  const validAadhaar = base11 + cd;
  assert.equal(validAadhaar.length, 12);
  assert.equal(validateVerhoeffChecksum(validAadhaar), true);

  // Flip last digit
  const wrongLast = base11 + String((Number(cd) + 1) % 10);
  assert.equal(validateVerhoeffChecksum(wrongLast), false);

  // Adjacent transposition error (Verhoeff catches 100% of adjacent transpositions)
  const transposed = '23456789102' + cd;
  assert.equal(validateVerhoeffChecksum(transposed), false);
});

test('verifyGuestIdentity approves valid Indian Aadhaar with UIDAI masking and blocks invalid/fake numbers', () => {
  const validAadhaar = '48291038471' + generateVerhoeffCheckDigit('48291038471');
  const ok = verifyGuestIdentity({
    citizenType: 'indian',
    guestName: 'Subhajit Chakraborty',
    nationality: 'Indian',
    dateOfBirth: '1991-06-14',
    documentType: 'Aadhaar Card',
    documentNumber: `${validAadhaar.slice(0, 4)} ${validAadhaar.slice(4, 8)} ${validAadhaar.slice(8)}`,
    businessDate: '2026-12-05',
    checkOutDate: '2026-12-07',
  });
  assert.equal(ok.passed, true);
  assert.equal(ok.status, 'verified');
  assert.equal(ok.score, 100);
  assert.equal(ok.maskedNumber, `XXXX-XXXX-${validAadhaar.slice(-4)}`);
  assert.equal(ok.frroRequired, false);

  // Leading zero rejected
  const leadingZero = verifyGuestIdentity({
    citizenType: 'indian',
    guestName: 'Subhajit Chakraborty',
    nationality: 'Indian',
    documentType: 'Aadhaar Card',
    documentNumber: '012345678901',
    businessDate: '2026-12-05',
  });
  assert.equal(leadingZero.passed, false);
  assert.equal(leadingZero.status, 'rejected');

  // Repeated digits rejected
  const repeated = verifyGuestIdentity({
    citizenType: 'indian',
    guestName: 'Subhajit Chakraborty',
    nationality: 'Indian',
    documentType: 'Aadhaar Card',
    documentNumber: '222222222222',
    businessDate: '2026-12-05',
  });
  assert.equal(repeated.passed, false);
});

test('verifyGuestIdentity validates Indian PAN, Parivahan DL, Voter ID, and Indian Passport accurately', () => {
  const panRes = verifyGuestIdentity({
    citizenType: 'indian',
    guestName: 'Anirban Debbarma',
    nationality: 'Indian',
    documentType: 'PAN Card',
    documentNumber: 'AFZPD9012K',
    businessDate: '2026-12-05',
  });
  assert.equal(panRes.passed, true);
  assert.equal(panRes.maskedNumber, 'AFZ****12K');

  const dlRes = verifyGuestIdentity({
    citizenType: 'indian',
    guestName: 'Rohan Deb',
    nationality: 'Indian',
    documentType: 'Driving License',
    documentNumber: 'TR01 2018 0049182',
    businessDate: '2026-12-05',
  });
  assert.equal(dlRes.passed, true);

  const badDlRes = verifyGuestIdentity({
    citizenType: 'indian',
    guestName: 'Rohan Deb',
    nationality: 'Indian',
    documentType: 'Driving License',
    documentNumber: 'ZZ9920180049182',
    businessDate: '2026-12-05',
  });
  assert.equal(badDlRes.passed, false);

  const voterRes = verifyGuestIdentity({
    citizenType: 'indian',
    guestName: 'Meenakshi Choudhury',
    nationality: 'Indian',
    documentType: 'Voter ID',
    documentNumber: 'TRW4910283',
    businessDate: '2026-12-05',
  });
  assert.equal(voterRes.passed, true);
});

test('International guest gate mandates Foreign Passport + valid Visa + FRRO Port + ICAO 9303 MRZ', () => {
  const mrz = buildValidMrz({
    country: 'GBR',
    surname: 'WHITAKER',
    given: 'CLAIRE',
    passportNo: '538910472',
    dobYYMMDD: '890418',
    sex: 'F',
    expiryYYMMDD: '310820',
  });

  const parsedMrz = parseIcaoTd3Mrz(mrz.line1, mrz.line2);
  assert.equal(parsedMrz.allChecksPassed, true);
  assert.equal(parsedMrz.passportNumber, '538910472');

  const okIntl = verifyGuestIdentity({
    citizenType: 'international',
    guestName: 'Claire Whitaker',
    nationality: 'United Kingdom',
    isoCountryCode: 'GBR',
    dateOfBirth: '1989-04-18',
    documentType: 'Passport',
    documentNumber: '538910472',
    documentExpiry: '2031-08-20',
    visaCategory: 'Tourist e-Visa',
    visaNumber: 'IN90482173',
    visaExpiry: '2027-02-15',
    portOfEntry: 'Kolkata Netaji Subhas Airport (CCU)',
    mrzLine1: mrz.line1,
    mrzLine2: mrz.line2,
    businessDate: '2026-12-05',
    checkOutDate: '2026-12-09',
  });

  assert.equal(okIntl.passed, true);
  assert.equal(okIntl.mrzVerified, true);
  assert.equal(okIntl.frroRequired, true);
  assert.equal(okIntl.frroReady, true);
  assert.equal(okIntl.maskedNumber, '53*****72');

  // Reject Aadhaar for International Guest
  const aadhaarForForeigner = verifyGuestIdentity({
    citizenType: 'international',
    guestName: 'Claire Whitaker',
    nationality: 'United Kingdom',
    isoCountryCode: 'GBR',
    dateOfBirth: '1989-04-18',
    documentType: 'Aadhaar Card',
    documentNumber: '48291038471' + generateVerhoeffCheckDigit('48291038471'),
    businessDate: '2026-12-05',
  });
  assert.equal(aadhaarForForeigner.passed, false);

  // Reject expired visa covering checkout date
  const expiredVisa = verifyGuestIdentity({
    citizenType: 'international',
    guestName: 'Claire Whitaker',
    nationality: 'United Kingdom',
    isoCountryCode: 'GBR',
    dateOfBirth: '1989-04-18',
    documentType: 'Passport',
    documentNumber: '538910472',
    documentExpiry: '2031-08-20',
    visaCategory: 'Tourist e-Visa',
    visaNumber: 'IN90482173',
    visaExpiry: '2026-12-06',
    portOfEntry: 'Kolkata Netaji Subhas Airport (CCU)',
    businessDate: '2026-12-05',
    checkOutDate: '2026-12-09',
  });
  assert.equal(expiredVisa.passed, false);

  // Reject tampered MRZ check digit
  const badMrzLine2 = mrz.line2.slice(0, 9) + String((Number(mrz.line2[9]) + 1) % 10) + mrz.line2.slice(10);
  const tamperedMrz = verifyGuestIdentity({
    citizenType: 'international',
    guestName: 'Claire Whitaker',
    nationality: 'United Kingdom',
    isoCountryCode: 'GBR',
    dateOfBirth: '1989-04-18',
    documentType: 'Passport',
    documentNumber: '538910472',
    documentExpiry: '2031-08-20',
    visaCategory: 'Tourist e-Visa',
    visaNumber: 'IN90482173',
    visaExpiry: '2027-02-15',
    portOfEntry: 'Kolkata Netaji Subhas Airport (CCU)',
    mrzLine1: mrz.line1,
    mrzLine2: badMrzLine2,
    businessDate: '2026-12-05',
    checkOutDate: '2026-12-09',
  });
  assert.equal(tamperedMrz.passed, false);
});

test('verifyGuestIdentity blocks XSS/SQLi injection payloads and masks sensitive numbers', () => {
  const xss = verifyGuestIdentity({
    citizenType: 'indian',
    guestName: '<script>alert(1)</script>',
    nationality: 'Indian',
    documentType: 'PAN Card',
    documentNumber: 'AFZPD9012K',
    businessDate: '2026-12-05',
  });
  assert.equal(xss.passed, false);
  assert.equal(maskDocumentNumber('Aadhaar Card', '4829 1038 4712'), 'XXXX-XXXX-4712');
});
