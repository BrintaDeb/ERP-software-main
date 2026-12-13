export interface PasswordPolicyResult {
  valid: boolean;
  score: number; // 0..5
  checks: {
    length: boolean;
    upper: boolean;
    lower: boolean;
    digit: boolean;
    symbol: boolean;
  };
  error: string | null;
}

/**
 * Normalizes a 10-digit Indian mobile number or international E.164 number.
 * Returns normalized E.164 string (e.g. "+919830123456") or null if invalid.
 */
export function normalizePhoneE164(raw: string): string | null {
  const cleaned = (raw || '').replace(/[\s\-()]/g, '').trim();
  if (!cleaned) return null;

  // 10-digit Indian mobile starting with 6-9
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  // 12-digit with 91 prefix without '+'
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  // Strict E.164 international format (+ followed by 10 to 15 digits)
  if (/^\+[1-9]\d{9,14}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

/**
 * Masks an E.164 phone number for audit logs and UI confirmation (+91 •••••• 3456).
 */
export function maskPhoneNumber(e164: string): string {
  const safe = (e164 || '').trim();
  if (safe.length < 6) return '••••••';
  const cc = safe.startsWith('+') && safe.length > 10 ? safe.slice(0, safe.length - 10) : '';
  const tail = safe.slice(-4);
  return `${cc ? `${cc} ` : ''}••••••${tail}`;
}

/**
 * Evaluates enterprise master/hotel admin password strength consistently on client and server.
 */
export function evaluatePasswordPolicy(password: string): PasswordPolicyResult {
  const pwd = typeof password === 'string' ? password : '';
  const checks = {
    length: pwd.length >= 10 && pwd.length <= 128,
    upper: /[A-Z]/.test(pwd),
    lower: /[a-z]/.test(pwd),
    digit: /[0-9]/.test(pwd),
    symbol: /[^A-Za-z0-9]/.test(pwd),
  };

  const score = Object.values(checks).filter(Boolean).length;
  let error: string | null = null;
  if (!checks.length) error = 'Password must be between 10 and 128 characters.';
  else if (!checks.upper) error = 'Include at least one uppercase letter (A-Z).';
  else if (!checks.lower) error = 'Include at least one lowercase letter (a-z).';
  else if (!checks.digit) error = 'Include at least one digit (0-9).';
  else if (!checks.symbol) error = 'Include at least one symbol (e.g. !@#$%).';

  return {
    valid: score === 5,
    score,
    checks,
    error,
  };
}

/**
 * Formats remaining OTP validity seconds as MM:SS.
 */
export function formatOtpCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
