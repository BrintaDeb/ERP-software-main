import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePasswordPolicy,
  formatOtpCountdown,
  maskPhoneNumber,
  normalizePhoneE164,
} from './smsOtpEngine';

test('normalizePhoneE164 normalizes Indian 10-digit, 91-prefixed, and E.164 numbers while rejecting invalid input', () => {
  assert.equal(normalizePhoneE164('98301 23456'), '+919830123456');
  assert.equal(normalizePhoneE164('919830123456'), '+919830123456');
  assert.equal(normalizePhoneE164('+14155552671'), '+14155552671');
  assert.equal(normalizePhoneE164('12345'), null);
  assert.equal(normalizePhoneE164('0000000000'), null);
});

test('maskPhoneNumber masks middle digits and preserves country code + last 4 digits', () => {
  assert.equal(maskPhoneNumber('+919830123456'), '+91 ••••••3456');
  assert.equal(maskPhoneNumber('123'), '••••••');
});

test('evaluatePasswordPolicy enforces 10+ chars with mixed case, digit, and symbol', () => {
  const weak = evaluatePasswordPolicy('short1!');
  assert.equal(weak.valid, false);
  assert.ok(weak.error);

  const strong = evaluatePasswordPolicy('HotelAdmin#2026');
  assert.equal(strong.valid, true);
  assert.equal(strong.score, 5);
  assert.equal(strong.error, null);
});

test('formatOtpCountdown formats seconds cleanly as MM:SS', () => {
  assert.equal(formatOtpCountdown(300), '05:00');
  assert.equal(formatOtpCountdown(65), '01:05');
  assert.equal(formatOtpCountdown(-10), '00:00');
});
