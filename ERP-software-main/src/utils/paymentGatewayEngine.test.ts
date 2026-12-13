import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGatewayCheckoutSummary,
  buildGatewayUpiIntent,
  buildGatewayWebhookPayload,
} from './paymentGatewayEngine';

test('buildGatewayUpiIntent constructs valid INR UPI URI with formatted amount', () => {
  const uri = buildGatewayUpiIntent({
    vpa: 'grandheritage@icici',
    payeeName: 'Grand Heritage Hotel',
    amountInr: 17999,
    orderId: 'ord_101',
    note: 'Growth Plan',
  });
  assert.equal(uri.startsWith('upi://pay?'), true);
  assert.equal(uri.includes('pa=grandheritage%40icici'), true);
  assert.equal(uri.includes('am=17999.00'), true);
  assert.equal(uri.includes('cu=INR'), true);
});

test('buildGatewayCheckoutSummary computes 18% GST and webhook endpoint cleanly', () => {
  const summary = buildGatewayCheckoutSummary({
    orderId: 'ord_rzp_99',
    gateway: 'Razorpay',
    amountInr: 10000,
    applyGst18: true,
  });
  assert.equal(summary.baseAmountInr, 10000);
  assert.equal(summary.gst18Inr, 1800);
  assert.equal(summary.totalPayableInr, 11800);
  assert.equal(summary.webhookEndpoint, '/api/payments/webhook/razorpay');
});

test('buildGatewayWebhookPayload emits structured JSON event envelope', () => {
  const raw = buildGatewayWebhookPayload({
    gateway: 'Cashfree',
    orderId: 'ord_cf_1',
    paymentId: 'cf_pay_9',
    amountInr: 4500,
  });
  const parsed = JSON.parse(raw) as { gateway: string; event: string; amountInr: number };
  assert.equal(parsed.gateway, 'Cashfree');
  assert.equal(parsed.event, 'payment.captured');
  assert.equal(parsed.amountInr, 4500);
});
