/**
 * Pure Live Payment Gateway Checkout & Webhook Payload Engine (#3).
 * Generates UPI payment URIs, GST-inclusive checkout orders, and structured
 * gateway webhook envelopes for Razorpay, Cashfree, and Stripe.
 */

export type SupportedGateway = 'Razorpay' | 'Cashfree' | 'Stripe';

export interface GatewayCheckoutSummary {
  orderId: string;
  gateway: SupportedGateway;
  baseAmountInr: number;
  gst18Inr: number;
  totalPayableInr: number;
  upiIntentUri: string;
  idempotencyKey: string;
  webhookEndpoint: string;
}

export function buildGatewayUpiIntent(params: {
  vpa: string;
  payeeName: string;
  amountInr: number;
  orderId: string;
  note: string;
}): string {
  const cleanVpa = params.vpa.trim() || 'hotelos@icici';
  const amount = Math.max(1, Number(params.amountInr) || 0).toFixed(2);
  const qs = new URLSearchParams({
    pa: cleanVpa,
    pn: params.payeeName.trim().slice(0, 40) || 'HotelOS ERP',
    am: amount,
    cu: 'INR',
    tr: params.orderId,
    tn: params.note.trim().slice(0, 60) || params.orderId,
  });
  return `upi://pay?${qs.toString()}`;
}

export function buildGatewayCheckoutSummary(params: {
  orderId: string;
  gateway: SupportedGateway;
  amountInr: number;
  applyGst18?: boolean;
  upiVpa?: string;
  payeeName?: string;
  note?: string;
}): GatewayCheckoutSummary {
  const baseAmountInr = Math.max(1, Math.round(params.amountInr));
  const gst18Inr = params.applyGst18 ? Math.round(baseAmountInr * 0.18) : 0;
  const totalPayableInr = baseAmountInr + gst18Inr;
  const upiIntentUri = buildGatewayUpiIntent({
    vpa: params.upiVpa || 'hotelos@icici',
    payeeName: params.payeeName || 'HotelOS Enterprise',
    amountInr: totalPayableInr,
    orderId: params.orderId,
    note: params.note || params.orderId,
  });
  return {
    orderId: params.orderId,
    gateway: params.gateway,
    baseAmountInr,
    gst18Inr,
    totalPayableInr,
    upiIntentUri,
    idempotencyKey: `idem_${params.gateway.toLowerCase()}_${params.orderId}`,
    webhookEndpoint: `/api/payments/webhook/${params.gateway.toLowerCase()}`,
  };
}

export function buildGatewayWebhookPayload(params: {
  gateway: SupportedGateway;
  orderId: string;
  paymentId: string;
  amountInr: number;
  event?: 'payment.captured' | 'payment.failed';
}): string {
  return JSON.stringify({
    gateway: params.gateway,
    event: params.event || 'payment.captured',
    orderId: params.orderId,
    paymentId: params.paymentId,
    amountInr: Math.max(1, Math.round(params.amountInr)),
    currency: 'INR',
    capturedAt: new Date().toISOString(),
  });
}
