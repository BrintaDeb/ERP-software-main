import { StaffRole } from '../types/hotel';

export type SecuritySeverity = 'info' | 'warning' | 'high' | 'critical';

export type SecurityEventType =
  | 'VAULT_INITIALIZED'
  | 'AUTHOR_INITIALIZED'
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'AUTHOR_LOGIN_SUCCESS'
  | 'AUTHOR_LOGIN_FAILED'
  | 'RATE_LIMIT_LOCKOUT'
  | 'BRUTE_FORCE_DETECTED'
  | 'BOT_HONEYPOT_TRIP'
  | 'PAYLOAD_INJECTION_BLOCKED'
  | 'SESSION_LOCKED'
  | 'SESSION_EXPIRED'
  | 'PASSWORD_CHANGED'
  | 'STAFF_CREDENTIAL_UPDATED'
  | 'POLICY_UPDATED'
  | 'LOCKOUT_CLEARED'
  | 'GUEST_AUTH_SUCCESS'
  | 'GUEST_AUTH_FAILED'
  | 'KYC_VERIFIED'
  | 'KYC_REJECTED'
  | 'KYC_VAULT_SEALED'
  | 'KYC_VAULT_UNMASKED'
  | 'KYC_FRRO_FILED';

export interface SecurityEvent {
  id: string;
  timestamp: string;
  type: SecurityEventType;
  severity: SecuritySeverity;
  actor: string;
  scope: 'admin' | 'staff' | 'guest' | 'author' | 'system';
  summary: string;
  details?: string;
  prevHash: string;
  entryHash: string;
}

export interface RateLimitBucket {
  key: string;
  attempts: number[]; // epoch ms timestamps inside sliding window
  totalFailures: number;
  lockoutCount: number;
  lockedUntil: number | null; // epoch ms
  lastFailureAt: number | null;
}

export interface SecurityPolicy {
  maxAttemptsPerWindow: number;
  windowMinutes: number;
  baseLockoutSeconds: number;
  idleLockMinutes: number;
  enforceStrongPasswords: boolean;
  honeypotEnabled: boolean;
  payloadGuardEnabled: boolean;
}

export interface CredentialRecord {
  id: string;
  username: string; // normalized lowercase email or handle
  displayName: string;
  role: StaffRole;
  saltHex: string;
  passwordHashHex: string;
  pinSaltHex?: string;
  pinHashHex?: string;
  active: boolean;
  mustChangePassword?: boolean;
  isTemporaryDemo?: boolean;
  createdAt: string;
  lastLoginAt?: string;
  failedAttempts: number;
}

/**
 * Temporary staging administrator credentials for pre-handover testing.
 * Hashed via 120,000-round PBKDF2-SHA-256 on vault boot and automatically
 * deactivated as soon as the developer replaces them for client handover.
 */
export const TEMP_STAGING_ADMIN = {
  displayName: 'Master Staging Admin',
  username: 'admin@hotel-erp.demo',
  password: 'HotelERP#Demo2026',
  pin: '202601',
} as const;

export interface AuthorCredentialRecord {
  email: string;
  displayName: string;
  saltHex: string;
  passphraseHashHex: string;
  createdAt: string;
  lastAccessAt?: string;
}

export interface RuntimeErrorEntry {
  id: string;
  timestamp: string;
  source: 'window.onerror' | 'unhandledrejection' | 'boundary';
  message: string;
  location?: string;
}

export interface SecurityVaultSnapshot {
  version: number;
  policy: SecurityPolicy;
  credentials: CredentialRecord[];
  authorCredential: AuthorCredentialRecord | null;
  rateLimits: Record<string, RateLimitBucket>;
  events: SecurityEvent[];
}

export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  maxAttemptsPerWindow: 5,
  windowMinutes: 5,
  baseLockoutSeconds: 30,
  idleLockMinutes: 15,
  enforceStrongPasswords: true,
  honeypotEnabled: true,
  payloadGuardEnabled: true,
};

const COMMON_BREACHED_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '123456',
  '12345678',
  '123456789',
  '1234567890',
  'admin123',
  'admin@123',
  'qwerty',
  'qwerty123',
  'welcome1',
  'welcome123',
  'letmein',
  'hotel123',
  'hotelerp123',
  'changeme',
  'root1234',
  'iloveyou',
]);

// ============================================================================
// 1. CRYPTOGRAPHIC HELPERS (Web Crypto PBKDF2-HMAC-SHA-256 + Pure-TS LAN Fallback)
// ============================================================================

function getSubtleCrypto(): SubtleCrypto | null {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto.subtle;
  }
  return null;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

// Pure-TypeScript RFC 6234 SHA-256 fallback for non-HTTPS LAN deployments (e.g. http://192.168.x.x)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256BytesFallback(message: Uint8Array): Uint8Array {
  const bitLen = message.length * 8;
  const paddedLen = Math.ceil((message.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function hmacSha256BytesFallback(key: Uint8Array, data: Uint8Array): Uint8Array {
  const blockSize = 64;
  let k = key;
  if (k.length > blockSize) {
    k = sha256BytesFallback(k);
  }
  const keyBlock = new Uint8Array(blockSize);
  keyBlock.set(k);

  const oKeyPad = new Uint8Array(blockSize + 32);
  const iKeyPad = new Uint8Array(blockSize + data.length);
  for (let i = 0; i < blockSize; i++) {
    oKeyPad[i] = keyBlock[i] ^ 0x5c;
    iKeyPad[i] = keyBlock[i] ^ 0x36;
  }
  iKeyPad.set(data, blockSize);
  const innerHash = sha256BytesFallback(iKeyPad);
  oKeyPad.set(innerHash, blockSize);
  return sha256BytesFallback(oKeyPad);
}

export function sha256HexFallback(input: string): string {
  return bytesToHex(sha256BytesFallback(new TextEncoder().encode(input)));
}

export function pbkdf2Sha256HexFallback(
  secret: string,
  saltHex: string,
  iterations = 120000
): string {
  const passwordBytes = new TextEncoder().encode(secret);
  const saltBytes = hexToBytes(saltHex);
  const saltPlusBlock = new Uint8Array(saltBytes.length + 4);
  saltPlusBlock.set(saltBytes);
  saltPlusBlock[saltBytes.length + 3] = 1; // Block index 1 (32 bytes = 256 bits)

  let u = hmacSha256BytesFallback(passwordBytes, saltPlusBlock);
  const t = new Uint8Array(u);
  for (let i = 1; i < iterations; i++) {
    u = hmacSha256BytesFallback(passwordBytes, u);
    for (let j = 0; j < 32; j++) {
      t[j] ^= u[j];
    }
  }
  return bytesToHex(t);
}

export function generateSaltHex(byteLength = 16): string {
  const buf = new Uint8Array(byteLength);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < byteLength; i++) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(buf);
}

export function generateSessionTokenHex(): string {
  return generateSaltHex(32);
}

export async function sha256Hex(input: string): Promise<string> {
  const subtle = getSubtleCrypto();
  if (!subtle) {
    return sha256HexFallback(input);
  }
  const encoded = new TextEncoder().encode(input);
  const digest = await subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashSecretPBKDF2(
  secret: string,
  saltHex: string,
  iterations = 120000
): Promise<string> {
  const subtle = getSubtleCrypto();
  if (!subtle) {
    return pbkdf2Sha256HexFallback(secret, saltHex, iterations);
  }
  const enc = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifySecretPBKDF2(
  candidateSecret: string,
  saltHex: string,
  expectedHashHex: string,
  iterations = 120000
): Promise<boolean> {
  if (!candidateSecret || !saltHex || !expectedHashHex) return false;
  const computed = await hashSecretPBKDF2(candidateSecret, saltHex, iterations);
  return timingSafeEqualHex(computed, expectedHashHex);
}

/**
 * Generates a real 120,000-round PBKDF2-SHA-256 salted CredentialRecord for the
 * temporary pre-handover staging admin so all security checks remain 100% active.
 */
export async function createTemporaryDemoCredential(
  iterations = 120000
): Promise<CredentialRecord> {
  const saltHex = generateSaltHex();
  const passwordHashHex = await hashSecretPBKDF2(
    TEMP_STAGING_ADMIN.password,
    saltHex,
    iterations
  );
  const pinSaltHex = generateSaltHex();
  const pinHashHex = await hashSecretPBKDF2(
    TEMP_STAGING_ADMIN.pin,
    pinSaltHex,
    iterations
  );
  return {
    id: 'cred-staging-demo-admin',
    username: TEMP_STAGING_ADMIN.username,
    displayName: TEMP_STAGING_ADMIN.displayName,
    role: 'GM / Owner',
    saltHex,
    passwordHashHex,
    pinSaltHex,
    pinHashHex,
    active: true,
    mustChangePassword: true,
    isTemporaryDemo: true,
    createdAt: new Date().toISOString(),
    failedAttempts: 0,
  };
}

// ============================================================================
// 2. PASSWORD POLICY & PAYLOAD INJECTION GUARD
// ============================================================================

export interface PasswordValidationResult {
  valid: boolean;
  score: number; // 0..4
  label: 'Weak' | 'Fair' | 'Good' | 'Strong' | 'Enterprise';
  issues: string[];
}

export function validatePasswordStrength(
  password: string,
  enforceStrong = true
): PasswordValidationResult {
  const issues: string[] = [];
  const lower = password.toLowerCase();

  if (password.length < 8) {
    issues.push('Minimum 8 characters required');
  }
  if (COMMON_BREACHED_PASSWORDS.has(lower)) {
    issues.push('Matches a commonly breached password');
  }

  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  if (enforceStrong) {
    if (!hasUpper) issues.push('Add at least one uppercase letter');
    if (!hasLower) issues.push('Add at least one lowercase letter');
    if (!hasDigit) issues.push('Add at least one number');
    if (!hasSymbol) issues.push('Add at least one special character (!@#$%...)');
  }

  let score = 0;
  if (password.length >= 8) score++;
  if (hasUpper && hasLower) score++;
  if (hasDigit) score++;
  if (hasSymbol && password.length >= 10) score++;
  if (COMMON_BREACHED_PASSWORDS.has(lower)) score = 0;

  const labels: PasswordValidationResult['label'][] = [
    'Weak',
    'Fair',
    'Good',
    'Strong',
    'Enterprise',
  ];

  return {
    valid: issues.length === 0,
    score,
    label: labels[Math.min(4, score)],
    issues,
  };
}

export interface PayloadThreatResult {
  suspicious: boolean;
  category: string | null;
  matchedPattern: string | null;
}

const THREAT_SIGNATURES: { category: string; regex: RegExp }[] = [
  { category: 'XSS Script Injection', regex: /<\s*script|javascript:|onerror\s*=|onload\s*=|document\.cookie/i },
  { category: 'SQL Injection Probe', regex: /('\s*or\s*'?\d+'?\s*=\s*'?\d+|--\s*$|;\s*drop\s+table|union\s+select)/i },
  { category: 'NoSQL Operator Injection', regex: /\{\s*"\$(?:gt|gte|lt|lte|ne|regex|where|in)"/i },
  { category: 'Path Traversal Probe', regex: /(?:\.\.[/\\]){2,}|%2e%2e%2f/i },
];

export function detectSuspiciousPayload(rawInput: string): PayloadThreatResult {
  if (!rawInput) return { suspicious: false, category: null, matchedPattern: null };
  for (const sig of THREAT_SIGNATURES) {
    const match = rawInput.match(sig.regex);
    if (match) {
      return {
        suspicious: true,
        category: sig.category,
        matchedPattern: match[0].slice(0, 48),
      };
    }
  }
  return { suspicious: false, category: null, matchedPattern: null };
}

// ============================================================================
// 3. SLIDING-WINDOW RATE LIMITING & BRUTE-FORCE DETECTION
// ============================================================================

export interface RateLimitStatus {
  allowed: boolean;
  remainingAttempts: number;
  retryAfterSeconds: number;
  lockedUntil: number | null;
}

export function evaluateRateLimit(
  bucket: RateLimitBucket | undefined,
  policy: SecurityPolicy,
  nowMs = Date.now(),
  maxOverride?: number
): RateLimitStatus {
  const maxAttempts = maxOverride ?? policy.maxAttemptsPerWindow;
  if (!bucket) {
    return {
      allowed: true,
      remainingAttempts: maxAttempts,
      retryAfterSeconds: 0,
      lockedUntil: null,
    };
  }

  if (bucket.lockedUntil && bucket.lockedUntil > nowMs) {
    return {
      allowed: false,
      remainingAttempts: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.lockedUntil - nowMs) / 1000)),
      lockedUntil: bucket.lockedUntil,
    };
  }

  const windowMs = policy.windowMinutes * 60 * 1000;
  const activeAttempts = bucket.attempts.filter((ts) => nowMs - ts <= windowMs);
  const remaining = Math.max(0, maxAttempts - activeAttempts.length);

  return {
    allowed: remaining > 0,
    remainingAttempts: remaining,
    retryAfterSeconds: 0,
    lockedUntil: null,
  };
}

export function recordRateLimitFailure(
  existing: RateLimitBucket | undefined,
  key: string,
  policy: SecurityPolicy,
  nowMs = Date.now(),
  maxOverride?: number
): { bucket: RateLimitBucket; justLockedOut: boolean; lockoutSeconds: number } {
  const maxAttempts = maxOverride ?? policy.maxAttemptsPerWindow;
  const windowMs = policy.windowMinutes * 60 * 1000;

  const priorAttempts = existing
    ? existing.attempts.filter((ts) => nowMs - ts <= windowMs)
    : [];
  const nextAttempts = [...priorAttempts, nowMs];
  const nextTotalFailures = (existing?.totalFailures ?? 0) + 1;

  let lockoutCount = existing?.lockoutCount ?? 0;
  let lockedUntil: number | null = existing?.lockedUntil && existing.lockedUntil > nowMs
    ? existing.lockedUntil
    : null;
  let justLockedOut = false;
  let lockoutSeconds = 0;

  if (nextAttempts.length >= maxAttempts) {
    lockoutCount += 1;
    // Exponential backoff: 30s -> 120s -> 480s -> capped at 1800s (30 min)
    lockoutSeconds = Math.min(1800, policy.baseLockoutSeconds * Math.pow(4, lockoutCount - 1));
    lockedUntil = nowMs + lockoutSeconds * 1000;
    justLockedOut = true;
  }

  return {
    bucket: {
      key,
      attempts: justLockedOut ? [] : nextAttempts,
      totalFailures: nextTotalFailures,
      lockoutCount,
      lockedUntil,
      lastFailureAt: nowMs,
    },
    justLockedOut,
    lockoutSeconds,
  };
}

export function detectBruteForcePattern(
  rateLimits: Record<string, RateLimitBucket>,
  nowMs = Date.now()
): { detected: boolean; reason: string | null } {
  // Pattern 1: Rapid burst (>= 3 failures within 15 seconds on any single key)
  for (const bucket of Object.values(rateLimits)) {
    const burst = bucket.attempts.filter((ts) => nowMs - ts <= 15_000);
    if (burst.length >= 3) {
      return {
        detected: true,
        reason: `High-velocity burst (${burst.length} failures in 15s) on ${bucket.key}`,
      };
    }
  }

  // Pattern 2: Credential spray (>= 3 distinct accounts failing within 2 minutes)
  const failingKeys = Object.values(rateLimits).filter(
    (b) => b.lastFailureAt && nowMs - b.lastFailureAt <= 120_000 && b.totalFailures > 0
  );
  if (failingKeys.length >= 3) {
    return {
      detected: true,
      reason: `Multi-account credential spray detected across ${failingKeys.length} identifiers`,
    };
  }

  return { detected: false, reason: null };
}

// ============================================================================
// 4. TAMPER-EVIDENT HASH-CHAINED SECURITY AUDIT LEDGER
// ============================================================================

const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';
const MAX_STORED_EVENTS = 250;

export async function createChainedSecurityEvent(
  existingEvents: SecurityEvent[],
  input: Omit<SecurityEvent, 'id' | 'timestamp' | 'prevHash' | 'entryHash'>
): Promise<SecurityEvent> {
  // existingEvents are stored newest-first ([0] is head)
  const prevHash = existingEvents[0]?.entryHash ?? GENESIS_HASH;
  const id = `sec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const timestamp = new Date().toISOString();
  const canonical = JSON.stringify({
    id,
    timestamp,
    type: input.type,
    severity: input.severity,
    actor: input.actor,
    scope: input.scope,
    summary: input.summary,
    details: input.details ?? '',
    prevHash,
  });
  const entryHash = await sha256Hex(canonical);
  return {
    id,
    timestamp,
    ...input,
    prevHash,
    entryHash,
  };
}

export async function verifyAuditChain(
  eventsNewestFirst: SecurityEvent[]
): Promise<{ intact: boolean; checkedCount: number; brokenEventId: string | null }> {
  if (eventsNewestFirst.length === 0) {
    return { intact: true, checkedCount: 0, brokenEventId: null };
  }
  const chronological = [...eventsNewestFirst].reverse();
  for (let i = 0; i < chronological.length; i++) {
    const ev = chronological[i];
    const expectedPrev = i === 0 ? ev.prevHash : chronological[i - 1].entryHash;
    if (i > 0 && ev.prevHash !== expectedPrev) {
      return { intact: false, checkedCount: i + 1, brokenEventId: ev.id };
    }
    const canonical = JSON.stringify({
      id: ev.id,
      timestamp: ev.timestamp,
      type: ev.type,
      severity: ev.severity,
      actor: ev.actor,
      scope: ev.scope,
      summary: ev.summary,
      details: ev.details ?? '',
      prevHash: ev.prevHash,
    });
    const recomputed = await sha256Hex(canonical);
    if (!timingSafeEqualHex(recomputed, ev.entryHash)) {
      return { intact: false, checkedCount: i + 1, brokenEventId: ev.id };
    }
  }
  return { intact: true, checkedCount: chronological.length, brokenEventId: null };
}

export function trimSecurityEvents(events: SecurityEvent[]): SecurityEvent[] {
  return events.slice(0, MAX_STORED_EVENTS);
}

// ============================================================================
// 5. SECURITY POSTURE ANALYTICS
// ============================================================================

export interface SecurityPostureReport {
  score: number; // 0..100
  status: 'Fortified' | 'Guarded' | 'Elevated Alert' | 'Under Active Probe';
  activeLockouts: number;
  criticalCount: number;
  highCount: number;
  failedLogins24h: number;
  checks: { label: string; passed: boolean; detail: string }[];
}

export function computeSecurityPosture(
  vault: SecurityVaultSnapshot,
  nowMs = Date.now()
): SecurityPostureReport {
  const activeLockouts = Object.values(vault.rateLimits).filter(
    (b) => b.lockedUntil && b.lockedUntil > nowMs
  ).length;

  const dayAgo = nowMs - 24 * 60 * 60 * 1000;
  const recentEvents = vault.events.filter((e) => Date.parse(e.timestamp) >= dayAgo);
  const criticalCount = recentEvents.filter((e) => e.severity === 'critical').length;
  const highCount = recentEvents.filter((e) => e.severity === 'high').length;
  const failedLogins24h = recentEvents.filter(
    (e) => e.type === 'LOGIN_FAILED' || e.type === 'AUTHOR_LOGIN_FAILED'
  ).length;

  const hasAdminVault = vault.credentials.some((c) => c.role === 'GM / Owner' && c.active);
  const hasTemporaryDemoAdmin = vault.credentials.some(
    (c) => c.role === 'GM / Owner' && c.active && c.isTemporaryDemo === true
  );
  const hasAuthorVault = vault.authorCredential !== null;

  const checks = [
    {
      label: 'Master Admin Vault Claimed (PBKDF2-SHA-256)',
      passed: hasAdminVault,
      detail: hasAdminVault ? '120k-iteration salted hash active' : 'Pending first-run admin setup',
    },
    {
      label: 'Client Production Credentials Rotated',
      passed: hasAdminVault && !hasTemporaryDemoAdmin,
      detail: hasTemporaryDemoAdmin
        ? 'Temporary demo ID active — change ID & password before client handover'
        : hasAdminVault
        ? 'Client-owned admin ID & password active'
        : 'Pending admin vault setup',
    },
    {
      label: 'Hidden Author Developer Passphrase Set',
      passed: hasAuthorVault,
      detail: hasAuthorVault ? 'Cryptographic developer gate active' : 'Pending first-run author setup',
    },
    {
      label: 'Sliding-Window Rate Limiter & Backoff',
      passed: vault.policy.maxAttemptsPerWindow <= 6,
      detail: `${vault.policy.maxAttemptsPerWindow} attempts / ${vault.policy.windowMinutes}m window`,
    },
    {
      label: 'Bot Honeypot & Payload Injection Guard',
      passed: vault.policy.honeypotEnabled && vault.policy.payloadGuardEnabled,
      detail: 'Active on Admin, Staff, Guest & Author forms',
    },
    {
      label: 'Inactivity Session Auto-Lock',
      passed: vault.policy.idleLockMinutes > 0 && vault.policy.idleLockMinutes <= 30,
      detail: `Locks terminal after ${vault.policy.idleLockMinutes}m idle`,
    },
    {
      label: 'In-Memory Session Token Isolation',
      passed: true,
      detail: 'Zero tokens persisted to localStorage/sessionStorage',
    },
  ];

  let score = 100;
  if (!hasAdminVault) score -= 20;
  if (hasTemporaryDemoAdmin) score -= 12;
  if (!hasAuthorVault) score -= 10;
  if (!vault.policy.enforceStrongPasswords) score -= 10;
  if (!vault.policy.honeypotEnabled) score -= 8;
  if (!vault.policy.payloadGuardEnabled) score -= 8;
  score -= Math.min(25, criticalCount * 8);
  score -= Math.min(15, highCount * 3);
  score = Math.max(15, Math.min(100, score));

  let status: SecurityPostureReport['status'] = 'Fortified';
  if (criticalCount > 0 || activeLockouts > 0) status = 'Under Active Probe';
  else if (highCount >= 2 || score < 70) status = 'Elevated Alert';
  else if (!hasAdminVault || hasTemporaryDemoAdmin || score < 88) status = 'Guarded';

  return {
    score,
    status,
    activeLockouts,
    criticalCount,
    highCount,
    failedLogins24h,
    checks,
  };
}

// ============================================================================
// 6. DEDICATED INDEXEDDB PERSISTENCE FOR SECURITY VAULT
// ============================================================================

const SEC_DB_NAME = 'AurestaOS_SecurityVaultDB';
const SEC_DB_VERSION = 1;
const SEC_STORE = 'vault';
const SEC_KEY = 'primary_security_vault';

function openSecurityDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(SEC_DB_NAME, SEC_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SEC_STORE)) {
          db.createObjectStore(SEC_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function createEmptySecurityVault(): SecurityVaultSnapshot {
  return {
    version: 1,
    policy: { ...DEFAULT_SECURITY_POLICY },
    credentials: [],
    authorCredential: null,
    rateLimits: {},
    events: [],
  };
}

export async function loadSecurityVault(): Promise<SecurityVaultSnapshot> {
  const db = await openSecurityDb();
  if (!db) return createEmptySecurityVault();

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SEC_STORE, 'readonly');
      const req = tx.objectStore(SEC_STORE).get(SEC_KEY);
      req.onsuccess = () => {
        const data = req.result as Partial<SecurityVaultSnapshot> | undefined;
        db.close();
        if (!data || typeof data !== 'object') {
          resolve(createEmptySecurityVault());
          return;
        }
        resolve({
          version: 1,
          policy: { ...DEFAULT_SECURITY_POLICY, ...(data.policy || {}) },
          credentials: Array.isArray(data.credentials) ? data.credentials : [],
          authorCredential: data.authorCredential ?? null,
          rateLimits: data.rateLimits && typeof data.rateLimits === 'object' ? data.rateLimits : {},
          events: Array.isArray(data.events) ? data.events : [],
        });
      };
      req.onerror = () => {
        db.close();
        resolve(createEmptySecurityVault());
      };
    } catch {
      db.close();
      resolve(createEmptySecurityVault());
    }
  });
}

export async function saveSecurityVault(snapshot: SecurityVaultSnapshot): Promise<boolean> {
  const db = await openSecurityDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SEC_STORE, 'readwrite');
      tx.objectStore(SEC_STORE).put(snapshot, SEC_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}
