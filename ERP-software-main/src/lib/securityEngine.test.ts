import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSecurityPosture,
  createChainedSecurityEvent,
  createEmptySecurityVault,
  createTemporaryDemoCredential,
  DEFAULT_SECURITY_POLICY,
  detectBruteForcePattern,
  detectSuspiciousPayload,
  evaluateRateLimit,
  generateSaltHex,
  hashSecretPBKDF2,
  pbkdf2Sha256HexFallback,
  recordRateLimitFailure,
  sha256Hex,
  sha256HexFallback,
  TEMP_STAGING_ADMIN,
  timingSafeEqualHex,
  validatePasswordStrength,
  verifyAuditChain,
  verifySecretPBKDF2,
} from './securityEngine';

test('PBKDF2-SHA-256 hashing & verification uses unique salt and constant-time check', async () => {
  const saltA = generateSaltHex(16);
  const saltB = generateSaltHex(16);
  assert.notEqual(saltA, saltB);
  assert.equal(saltA.length, 32);

  const hashA = await hashSecretPBKDF2('Auresta#2026!', saltA, 15000);
  const hashB = await hashSecretPBKDF2('Auresta#2026!', saltB, 15000);
  assert.notEqual(hashA, hashB);

  assert.equal(await verifySecretPBKDF2('Auresta#2026!', saltA, hashA, 15000), true);
  assert.equal(await verifySecretPBKDF2('WrongPass#99', saltA, hashA, 15000), false);
  assert.equal(timingSafeEqualHex(hashA, hashA), true);
  assert.equal(timingSafeEqualHex(hashA, hashB), false);
});

test('validatePasswordStrength rejects breached and weak passwords, accepts strong ones', () => {
  const breached = validatePasswordStrength('admin123', true);
  assert.equal(breached.valid, false);
  assert.equal(breached.score, 0);

  const weak = validatePasswordStrength('short1', true);
  assert.equal(weak.valid, false);
  assert.ok(weak.issues.length >= 2);

  const strong = validatePasswordStrength('Auresta#2026!', true);
  assert.equal(strong.valid, true);
  assert.equal(strong.score, 4);
  assert.equal(strong.label, 'Enterprise');
});

test('detectSuspiciousPayload catches XSS, SQLi, NoSQL injection, and path traversal', () => {
  assert.equal(detectSuspiciousPayload("admin' OR '1'='1").suspicious, true);
  assert.equal(detectSuspiciousPayload('<script>alert(1)</script>').suspicious, true);
  assert.equal(detectSuspiciousPayload('{"$ne": null}').suspicious, true);
  assert.equal(detectSuspiciousPayload('../../etc/passwd').suspicious, true);

  assert.equal(detectSuspiciousPayload('gm@hotelauresta.com').suspicious, false);
  assert.equal(detectSuspiciousPayload('AUR-2026-101').suspicious, false);
});

test('Sliding-window rate limiter locks out with exponential backoff and recovers after expiry', () => {
  const policy = { ...DEFAULT_SECURITY_POLICY, maxAttemptsPerWindow: 3, baseLockoutSeconds: 30 };
  const t0 = 1_700_000_000_000;

  let res = recordRateLimitFailure(undefined, 'login:test', policy, t0);
  assert.equal(res.justLockedOut, false);
  assert.equal(evaluateRateLimit(res.bucket, policy, t0 + 1000).remainingAttempts, 2);

  res = recordRateLimitFailure(res.bucket, 'login:test', policy, t0 + 2000);
  assert.equal(res.justLockedOut, false);
  assert.equal(evaluateRateLimit(res.bucket, policy, t0 + 2500).remainingAttempts, 1);

  // 3rd failure triggers 30s lockout
  res = recordRateLimitFailure(res.bucket, 'login:test', policy, t0 + 3000);
  assert.equal(res.justLockedOut, true);
  assert.equal(res.lockoutSeconds, 30);

  const blocked = evaluateRateLimit(res.bucket, policy, t0 + 5000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 27);

  // After lockout expires, attempts allowed again; next lockout escalates 4x (120s)
  const afterExpiry = t0 + 35_000;
  assert.equal(evaluateRateLimit(res.bucket, policy, afterExpiry).allowed, true);

  res = recordRateLimitFailure(res.bucket, 'login:test', policy, afterExpiry + 100);
  res = recordRateLimitFailure(res.bucket, 'login:test', policy, afterExpiry + 200);
  res = recordRateLimitFailure(res.bucket, 'login:test', policy, afterExpiry + 300);
  assert.equal(res.justLockedOut, true);
  assert.equal(res.lockoutSeconds, 120);
});

test('detectBruteForcePattern flags rapid bursts and multi-account credential spray', () => {
  const now = 1_700_000_500_000;
  const burstBuckets = {
    'login:gm@hotel.com': {
      key: 'login:gm@hotel.com',
      attempts: [now - 5000, now - 3000, now - 1000],
      totalFailures: 3,
      lockoutCount: 0,
      lockedUntil: null,
      lastFailureAt: now - 1000,
    },
  };
  assert.equal(detectBruteForcePattern(burstBuckets, now).detected, true);

  const sprayBuckets = {
    'login:a@hotel.com': {
      key: 'login:a@hotel.com',
      attempts: [now - 30_000],
      totalFailures: 1,
      lockoutCount: 0,
      lockedUntil: null,
      lastFailureAt: now - 30_000,
    },
    'login:b@hotel.com': {
      key: 'login:b@hotel.com',
      attempts: [now - 20_000],
      totalFailures: 1,
      lockoutCount: 0,
      lockedUntil: null,
      lastFailureAt: now - 20_000,
    },
    'login:c@hotel.com': {
      key: 'login:c@hotel.com',
      attempts: [now - 10_000],
      totalFailures: 1,
      lockoutCount: 0,
      lockedUntil: null,
      lastFailureAt: now - 10_000,
    },
  };
  assert.equal(detectBruteForcePattern(sprayBuckets, now).detected, true);
});

test('SHA-256 hash-chained audit ledger verifies intact chain and catches tampering', async () => {
  const ev1 = await createChainedSecurityEvent([], {
    type: 'VAULT_INITIALIZED',
    severity: 'info',
    actor: 'gm@auresta.com',
    scope: 'admin',
    summary: 'Master vault claimed',
  });
  const ev2 = await createChainedSecurityEvent([ev1], {
    type: 'LOGIN_FAILED',
    severity: 'warning',
    actor: 'unknown',
    scope: 'staff',
    summary: 'Invalid password attempt',
  });
  const ev3 = await createChainedSecurityEvent([ev2, ev1], {
    type: 'RATE_LIMIT_LOCKOUT',
    severity: 'high',
    actor: 'unknown',
    scope: 'staff',
    summary: 'Locked out for 30s',
  });

  const intact = await verifyAuditChain([ev3, ev2, ev1]);
  assert.equal(intact.intact, true);
  assert.equal(intact.checkedCount, 3);
  assert.equal(intact.brokenEventId, null);

  // Tamper with middle event summary — verifier must detect broken hash
  const tamperedEv2 = { ...ev2, summary: 'Harmless event (tampered)' };
  const broken = await verifyAuditChain([ev3, tamperedEv2, ev1]);
  assert.equal(broken.intact, false);
  assert.equal(broken.brokenEventId, ev2.id);
});

test('computeSecurityPosture reflects uninitialized vs fortified vs active lockout state', () => {
  const empty = createEmptySecurityVault();
  const baseReport = computeSecurityPosture(empty);
  assert.equal(baseReport.status, 'Guarded');
  assert.ok(baseReport.score <= 70);

  const now = Date.now();
  const locked = {
    ...empty,
    rateLimits: {
      'login:attacker': {
        key: 'login:attacker',
        attempts: [],
        totalFailures: 5,
        lockoutCount: 1,
        lockedUntil: now + 60_000,
        lastFailureAt: now,
      },
    },
  };
  const probeReport = computeSecurityPosture(locked, now);
  assert.equal(probeReport.status, 'Under Active Probe');
  assert.equal(probeReport.activeLockouts, 1);
});

test('createTemporaryDemoCredential uses PBKDF2 hashing and flags pre-handover rotation in posture', async () => {
  const tempCred = await createTemporaryDemoCredential(15000);
  assert.equal(tempCred.username, TEMP_STAGING_ADMIN.username);
  assert.equal(tempCred.isTemporaryDemo, true);
  assert.equal(tempCred.mustChangePassword, true);

  assert.equal(
    await verifySecretPBKDF2(TEMP_STAGING_ADMIN.password, tempCred.saltHex, tempCred.passwordHashHex, 15000),
    true
  );
  assert.equal(
    await verifySecretPBKDF2(TEMP_STAGING_ADMIN.pin, tempCred.pinSaltHex!, tempCred.pinHashHex!, 15000),
    true
  );

  const vaultWithTemp = { ...createEmptySecurityVault(), credentials: [tempCred] };
  const tempPosture = computeSecurityPosture(vaultWithTemp);
  const handoverCheck = tempPosture.checks.find((c) => c.label === 'Client Production Credentials Rotated');
  assert.equal(handoverCheck?.passed, false);
  assert.equal(tempPosture.status, 'Guarded');

  // After rotation to client credentials, handover check passes
  const rotatedVault = {
    ...createEmptySecurityVault(),
    credentials: [{ ...tempCred, isTemporaryDemo: false, mustChangePassword: false }],
  };
  const rotatedPosture = computeSecurityPosture(rotatedVault);
  const rotatedCheck = rotatedPosture.checks.find((c) => c.label === 'Client Production Credentials Rotated');
  assert.equal(rotatedCheck?.passed, true);
});

test('Pure-TS SHA-256 and PBKDF2-HMAC-SHA-256 LAN fallbacks match Web Crypto bit-for-bit', async () => {
  const samples = [
    '',
    'Hotel Auresta',
    'A'.repeat(200),
    'Agartala ₹9,500 · Royal Maharaja Suite 👑',
  ];
  for (const s of samples) {
    assert.equal(sha256HexFallback(s), await sha256Hex(s));
  }

  const saltHex = '0123456789abcdef0123456789abcdef';
  const webCryptoHash = await hashSecretPBKDF2('Auresta#Demo2026', saltHex, 500);
  const fallbackHash = pbkdf2Sha256HexFallback('Auresta#Demo2026', saltHex, 500);
  assert.equal(fallbackHash, webCryptoHash);
  assert.equal(fallbackHash.length, 64);
});
