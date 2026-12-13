import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCounterDelta, getBillingSpringConfig } from './billingMotion';
import { formatINR } from './hotelLogic';

test('computeCounterDelta detects upward additions, downward settlements, and zero-change no-ops', () => {
  const added = computeCounterDelta(1200, 1850, formatINR);
  assert.equal(added.delta, 650);
  assert.equal(added.direction, 'up');
  assert.equal(added.formattedDelta, '+₹650');

  const settled = computeCounterDelta(8615, 4615, formatINR);
  assert.equal(settled.delta, -4000);
  assert.equal(settled.direction, 'down');
  assert.equal(settled.formattedDelta, '-₹4,000');

  const unchanged = computeCounterDelta(2500, 2500, formatINR);
  assert.equal(unchanged.delta, 0);
  assert.equal(unchanged.direction, 'none');
  assert.equal(unchanged.formattedDelta, null);
});

test('getBillingSpringConfig scales spring damping and stiffness cleanly across billing magnitudes', () => {
  const small = getBillingSpringConfig(450);
  const medium = getBillingSpringConfig(4500);
  const large = getBillingSpringConfig(25000);

  assert.ok(small.stiffness > medium.stiffness);
  assert.ok(medium.stiffness > large.stiffness);
  assert.ok(small.mass < large.mass);
});
