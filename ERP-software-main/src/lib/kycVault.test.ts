import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDocumentBlindFingerprint,
  sealVerifiedKycRecord,
  unsealKycRecord,
} from './kycVault';
import { generateVerhoeffCheckDigit, verifyGuestIdentity } from '../utils/kycVerificationEngine';
import { generateSaltHex } from './securityEngine';

test('AES-256-GCM KYC vault seals verified Indian Aadhaar with zero plaintext leakage and decrypts cleanly', async () => {
  const masterSecret = generateSaltHex(32);
  const pepper = generateSaltHex(32);
  const validAadhaar = '64829103847' + generateVerhoeffCheckDigit('64829103847');

  const input = {
    citizenType: 'indian' as const,
    guestName: 'Debapriya Majumdar',
    nationality: 'Indian',
    dateOfBirth: '1990-08-12',
    documentType: 'Aadhaar Card' as const,
    documentNumber: validAadhaar,
    businessDate: '2026-12-05',
    checkOutDate: '2026-12-07',
  };
  const verification = verifyGuestIdentity(input);
  assert.equal(verification.passed, true);

  const sealed = await sealVerifiedKycRecord({
    bookingId: 'AUR-2026-9901',
    roomNumber: '102',
    input,
    result: verification,
    verifiedBy: 'Front Desk',
    masterSecretHex: masterSecret,
    pepperHex: pepper,
    iterations: 10000, // faster in unit tests while testing real PBKDF2 + AES-256-GCM
  });

  // Zero plaintext leakage check across serialized vault envelope
  const serialized = JSON.stringify(sealed);
  assert.equal(serialized.includes(validAadhaar), false);
  assert.equal(sealed.maskedNumber, `XXXX-XXXX-${validAadhaar.slice(-4)}`);
  assert.equal(sealed.algorithm, 'AES-256-GCM');
  assert.equal(sealed.ivHex.length, 24);
  assert.equal(sealed.saltHex.length, 32);
  assert.equal(sealed.documentFingerprint.length, 64);

  // Authorized decryption succeeds
  const decrypted = await unsealKycRecord(sealed, masterSecret, 10000);
  assert.equal(decrypted.documentNumber, validAadhaar);
  assert.equal(decrypted.dateOfBirth, '1990-08-12');

  // Wrong key fails authentication
  const wrongKey = generateSaltHex(32);
  await assert.rejects(() => unsealKycRecord(sealed, wrongKey, 10000));

  // Tampered ciphertext fails GCM authentication tag
  const tampered = {
    ...sealed,
    encryptedPayload:
      (sealed.encryptedPayload[0] === 'A' ? 'B' : 'A') + sealed.encryptedPayload.slice(1),
  };
  await assert.rejects(() => unsealKycRecord(tampered, masterSecret, 10000));

  // Tampered AAD context (bookingId swap attack) fails GCM tag
  const swappedBooking = {
    ...sealed,
    bookingId: 'AUR-2026-ATTACK',
  };
  await assert.rejects(() => unsealKycRecord(swappedBooking, masterSecret, 10000));
});

test('sealVerifiedKycRecord refuses to seal a rejected KYC result and blind fingerprint is deterministic', async () => {
  const masterSecret = generateSaltHex(32);
  const pepper = generateSaltHex(32);

  const badInput = {
    citizenType: 'indian' as const,
    guestName: 'Test Guest',
    nationality: 'Indian',
    documentType: 'Aadhaar Card' as const,
    documentNumber: '222222222222',
    businessDate: '2026-12-05',
  };
  const badResult = verifyGuestIdentity(badInput);
  assert.equal(badResult.passed, false);

  await assert.rejects(() =>
    sealVerifiedKycRecord({
      bookingId: 'AUR-2026-0001',
      roomNumber: '102',
      input: badInput,
      result: badResult,
      verifiedBy: 'Front Desk',
      masterSecretHex: masterSecret,
      pepperHex: pepper,
      iterations: 10000,
    })
  );

  const fp1 = await computeDocumentBlindFingerprint(pepper, 'international', 'Passport', '538910472');
  const fp2 = await computeDocumentBlindFingerprint(pepper, 'international', 'Passport', '538910472');
  const fpOther = await computeDocumentBlindFingerprint(pepper, 'international', 'Passport', '538910473');
  assert.equal(fp1, fp2);
  assert.notEqual(fp1, fpOther);
  assert.equal(fp1.includes('538910472'), false);
});
