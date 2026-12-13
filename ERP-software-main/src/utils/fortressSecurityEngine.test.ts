import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOtpAuthUri,
  decodeBase32,
  encodeBase32,
  evaluateExponentialLockout,
  evaluateFortressPassword,
  formatRecoveryCode,
  generateTotpCode,
  normalizeRecoveryCode,
  recordExponentialAuthFailure,
  verifyTotpCode,
} from './fortressSecurityEngine';

test('RFC 4648 Base32 encode/decode round-trip matches standard vectors', () => {
  const secretStr = '12345678901234567890';
  const bytes = new TextEncoder().encode(secretStr);
  const b32 = encodeBase32(bytes);
  assert.equal(b32, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  const decoded = new TextDecoder().decode(decodeBase32(b32));
  assert.equal(decoded, secretStr);
});

test('RFC 6238 TOTP matches official SHA1 test vectors and blocks replay attacks', () => {
  // Official RFC 6238 Appendix B SHA1 secret: ASCII "12345678901234567890"
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  // Timestamp 59s -> RFC 6238 8-digit is 94287082 -> 6-digit is 287082
  assert.equal(generateTotpCode(rfcSecret, 59_000, 30, 6), '287082');
  // Timestamp 1111111109s -> 8-digit is 07081804 -> 6-digit is 081804
  assert.equal(generateTotpCode(rfcSecret, 1_111_111_109_000, 30, 6), '081804');

  const now = 1_765_000_000_000;
  const code = generateTotpCode(rfcSecret, now, 30, 6);
  const firstVerify = verifyTotpCode(rfcSecret, code, { nowMs: now });
  assert.equal(firstVerify.valid, true);
  assert.ok(typeof firstVerify.matchedStep === 'number');

  // Replaying the exact same TOTP code in the same window must be blocked
  const replayVerify = verifyTotpCode(rfcSecret, code, {
    nowMs: now,
    lastAcceptedStep: firstVerify.matchedStep,
  });
  assert.equal(replayVerify.valid, false);
  assert.equal(replayVerify.replayBlocked, true);

  // Wrong code must fail
  const badVerify = verifyTotpCode(rfcSecret, '000000', { nowMs: now });
  assert.equal(badVerify.valid, false);
});

test('buildOtpAuthUri emits valid authenticator URI', () => {
  const uri = buildOtpAuthUri({
    issuer: 'HotelOS Vault',
    accountName: 'owner@hotelos.app',
    base32Secret: 'JBSWY3DPEHPK3PXP',
  });
  assert.ok(uri.startsWith('otpauth://totp/'));
  assert.ok(uri.includes('secret=JBSWY3DPEHPK3PXP'));
  assert.ok(uri.includes('digits=6'));
  assert.ok(uri.includes('period=30'));
});

test('exponential brute-force lockout escalates duration across tiers (5m -> 15m -> 60m)', () => {
  const baseMs = 5 * 60 * 1000;
  let state = undefined;
  let now = 1_000_000;

  // 4 failures -> not locked yet
  for (let i = 0; i < 4; i++) {
    const res = recordExponentialAuthFailure(state, 5, baseMs, now);
    assert.equal(res.justLocked, false);
    state = res.nextState;
  }
  assert.equal(evaluateExponentialLockout(state, 5, now).attemptsLeftBeforeLock, 1);

  // 5th failure -> Tier 1 lockout (5 min)
  const lock1 = recordExponentialAuthFailure(state, 5, baseMs, now);
  assert.equal(lock1.justLocked, true);
  assert.equal(lock1.lockoutDurationMs, baseMs);
  state = lock1.nextState;
  assert.equal(evaluateExponentialLockout(state, 5, now + 1000).locked, true);

  // Fast-forward past Tier 1 lock, then fail 5 more times -> Tier 2 lockout (15 min = 3x)
  now = state.lockedUntilMs + 5000;
  for (let i = 0; i < 4; i++) {
    state = recordExponentialAuthFailure(state, 5, baseMs, now).nextState;
  }
  const lock2 = recordExponentialAuthFailure(state, 5, baseMs, now);
  assert.equal(lock2.justLocked, true);
  assert.equal(lock2.lockoutDurationMs, baseMs * 3);
});

test('strict password policy enforces 12+ chars for Developer Vault, 10+ for Hotel, and blocks weak patterns', () => {
  assert.equal(evaluateFortressPassword('Short@123', 'developer').valid, false);
  assert.equal(evaluateFortressPassword('Developer@123', 'developer').valid, false); // blocked common
  assert.equal(evaluateFortressPassword('AAAA1234!abcD', 'developer').valid, false); // 4 repeated chars
  const devOk = evaluateFortressPassword('V@ult#Fortress2026!', 'developer');
  assert.equal(devOk.valid, true);
  assert.equal(devOk.label, 'Fortress');

  assert.equal(evaluateFortressPassword('Hotel@2026', 'hotel').valid, true);
  assert.equal(evaluateFortressPassword('123456', 'hotel').valid, false);
});

test('recovery code formatting & normalization strips hyphens and spaces cleanly', () => {
  assert.equal(formatRecoveryCode('ab12cd34ef56'), 'AB12-CD34-EF56');
  assert.equal(normalizeRecoveryCode(' ab12-cd34 ef56 '), 'AB12CD34EF56');
});
