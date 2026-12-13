import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Request, Response, NextFunction } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import {
  buildOtpAuthUri,
  encodeBase32,
  evaluateExponentialLockout,
  evaluateFortressPassword,
  ExponentialLockoutState,
  formatRecoveryCode,
  normalizeRecoveryCode,
  recordExponentialAuthFailure,
  verifyTotpCode,
} from './src/utils/fortressSecurityEngine';
import {
  createDefaultDashboardConfig,
  HotelDashboardConfig,
  sanitizeDashboardConfig,
} from './src/utils/dashboardCustomizationEngine';
import {
  buildEntitlementMapFromSelection,
  computeTierPricingBreakdown,
  ErpSubscriptionTierId,
  formatTierDisplayName,
  getTierSpec,
  normalizeSubscriptionTier,
  SubscriptionBillingCycle,
  validateServiceSelectionForTier,
} from './src/utils/erpSubscriptionTiers';
import {
  assertPcDeploymentDeliveryAllowed,
  buildLowEndPcDeliveryManifest,
  buildLowEndPcElectronLiteMainJs,
  buildLowEndPcElectronPackageJson,
  buildLowEndPcLinuxAppSh,
  buildLowEndPcPortablePackagerPs1,
  buildLowEndPcWindowsAppBat,
  LowEndPcBuildInput,
  normalizeLowRamProfile,
  normalizePcAppOrigin,
  PcAppArtifactKind,
  PcDeploymentGrantSummary,
  sanitizeHotelSlug,
} from './src/utils/lowEndPcAppEngine';
import type { LanSyncPacket } from './src/utils/lanSyncEngine';
import {
  buildGatewayCheckoutSummary,
  buildGatewayWebhookPayload,
} from './src/utils/paymentGatewayEngine';
import {
  buildEscPosReceiptBytes,
  buildRfidKeyCardPayload,
  formatEscPosHexPreview,
  isSafeLocalPrinterHost,
} from './src/utils/hardwareBridgeEngine';
import {
  buildChainCentralPulse,
  NightAuditScheduleConfig,
  normalizeScheduleTime24h,
} from './src/utils/multiPropAuditScheduler';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// ---------------------------------------------------------------------------
// Server-side Gemini Client (strictly server-only; never exposed to browser)
// ---------------------------------------------------------------------------
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// ---------------------------------------------------------------------------
// Per-Route Sliding-Window Rate Limiter (with Map-size DoS protection)
// ---------------------------------------------------------------------------
const rateWindowMap = new Map<string, number[]>();
const MAX_RATE_BUCKETS = 5000;
function rateLimit(maxPerMinute: number, bucketPrefix = 'api') {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'local';
    const routeKey = `${bucketPrefix}:${req.path}:${ip}`;
    const now = Date.now();
    if (rateWindowMap.size > MAX_RATE_BUCKETS) {
      for (const [k, list] of rateWindowMap.entries()) {
        if (list.every((ts) => now - ts >= 60_000)) rateWindowMap.delete(k);
      }
    }
    const recent = (rateWindowMap.get(routeKey) || []).filter((ts) => now - ts < 60_000);
    if (recent.length >= maxPerMinute) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait a moment before sending another request.',
      });
      return;
    }
    recent.push(now);
    rateWindowMap.set(routeKey, recent);
    next();
  };
}

function safeStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function safeNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(raw)) {
    return {
      status: 403,
      message: 'Gemini API key was rejected. Check your key in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(raw)) {
    return {
      status: 429,
      message: 'Gemini quota limit reached. Try again shortly or upgrade your key in Settings > Secrets.',
    };
  }
  return {
    status: 502,
    message: 'AI service could not complete this request right now. Please try again.',
  };
}

// ---------------------------------------------------------------------------
// In-Memory OTA Webhook Event Ring Buffer (max 25 entries)
// ---------------------------------------------------------------------------
interface OtaWebhookRecord {
  id: string;
  receivedAt: string;
  channelCode: string;
  bookingRef: string;
  guestName: string;
  roomCategory: string;
  nights: number;
  amount: number;
  signatureVerified: boolean;
}
const otaWebhookLog: OtaWebhookRecord[] = [];

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Hardened HTTP Security Headers & Anti-Caching on APIs (iframe-compatible)
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), payment=()');
    if (IS_PROD) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      // Same-origin CSRF guard on mutating API routes (except HMAC-signed external OTA webhooks)
      const method = req.method.toUpperCase();
      if (
        (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') &&
        req.path !== '/api/webhooks/ota'
      ) {
        const originHeader = req.headers.origin;
        if (typeof originHeader === 'string' && originHeader.trim().length > 0) {
          try {
            const originHost = new URL(originHeader).host.toLowerCase();
            const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
              .split(',')[0]
              .trim()
              .toLowerCase();
            const appUrlHost = (() => {
              try {
                return process.env.APP_URL ? new URL(process.env.APP_URL).host.toLowerCase() : '';
              } catch {
                return '';
              }
            })();
            const allowed =
              originHost === reqHost ||
              (appUrlHost && originHost === appUrlHost) ||
              (!IS_PROD && (originHost.startsWith('localhost:') || originHost.startsWith('127.0.0.1:')));
            if (!allowed) {
              res.status(403).json({ error: 'Cross-origin mutation blocked by server security policy.' });
              return;
            }
          } catch {
            res.status(403).json({ error: 'Malformed request Origin header.' });
            return;
          }
        }
      }
    }
    next();
  });

  // 1. Health check
  app.get('/api/health', (_req, res) => {
    const key = (process.env.GEMINI_API_KEY || '').trim();
    res.json({
      ok: true,
      service: 'hotel-erp-server',
      aiConfigured: Boolean(key && key !== 'MY_GEMINI_API_KEY'),
      timestamp: new Date().toISOString(),
    });
  });

  // 2. Gemini AI Executive Briefing & Anomaly Audit (Authenticated Hotel or Developer)
  app.post('/api/ai/executive-briefing', rateLimit(20, 'ai'), (req, res, next) => requireHotelOrDevAuth(req, res, next), async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to activate AI briefings.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const hotelName = safeStr(body.hotelName, 120, 'Hotel Property');
    const businessDate = safeStr(body.businessDate, 20, new Date().toISOString().slice(0, 10));
    const occupancyPct = safeNum(body.occupancyPct, 0, 100, 0);
    const adr = safeNum(body.adr, 0, 1_000_000, 0);
    const revpar = safeNum(body.revpar, 0, 1_000_000, 0);
    const todayRevenue = safeNum(body.todayRevenue, 0, 100_000_000, 0);
    const openKots = safeNum(body.openKots, 0, 500, 0);
    const dirtyRooms = safeNum(body.dirtyRooms, 0, 1000, 0);
    const lowStockCount = safeNum(body.lowStockCount, 0, 1000, 0);
    const pendingBalances = safeNum(body.pendingBalances, 0, 100_000_000, 0);
    const anomalies = Array.isArray(body.anomalies)
      ? body.anomalies.slice(0, 10).map((a) => safeStr(a, 180))
      : [];

    const prompt = [
      `Prepare a concise General Manager Daily Executive Briefing for "${hotelName}" for business date ${businessDate}.`,
      `Live ERP Snapshot:`,
      `- Occupancy: ${occupancyPct}% | ADR: INR ${adr} | RevPAR: INR ${revpar}`,
      `- Today Revenue: INR ${todayRevenue} | Pending Folio Balances: INR ${pendingBalances}`,
      `- Dirty Rooms: ${dirtyRooms} | Open Kitchen KOTs: ${openKots} | Low Stock SKUs: ${lowStockCount}`,
      `- Detected Operational Flags: ${anomalies.length > 0 ? anomalies.join('; ') : 'None'}`,
      `Provide sharp, hospitality-specific INR revenue recommendations and operational priorities.`,
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a senior Indian hotel General Manager and Revenue Director. Return crisp, actionable hospitality intelligence in JSON matching the exact schema. Never invent external numbers.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING, description: 'One-line executive headline.' },
              executiveSummary: {
                type: Type.STRING,
                description: '2-3 sentence summary of today performance and cashflow health.',
              },
              revenueOpportunities: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2-3 specific ADR, F&B upsell, or banquet yield actions.',
              },
              anomalyAlerts: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '1-3 operational or discount/billing risk checks.',
              },
              recommendedActions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 immediate shift actions for Front Desk, Kitchen, and Housekeeping.',
              },
            },
            required: [
              'headline',
              'executiveSummary',
              'revenueOpportunities',
              'anomalyAlerts',
              'recommendedActions',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim());
      res.json({ briefing: parsed, generatedAt: new Date().toISOString() });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 3. Gemini AI Guest Review Responder (Authenticated Hotel or Developer)
  app.post('/api/ai/review-reply', rateLimit(25, 'ai'), (req, res, next) => requireHotelOrDevAuth(req, res, next), async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const hotelName = safeStr(body.hotelName, 120, 'Our Hotel');
    const primaryOutletName = safeStr(body.primaryOutletName, 80, 'our restaurant');
    const guestName = safeStr(body.guestName, 80, 'Valued Guest');
    const platform = safeStr(body.platform, 40, 'Google Reviews');
    const rating = safeNum(body.rating, 1, 5, 5);
    const language = safeStr(body.language, 30, 'English');
    const tone = safeStr(body.tone, 40, 'Warm & Executive');
    const reviewText = safeStr(body.reviewText, 1200, '');

    if (reviewText.length < 5) {
      res.status(400).json({ error: 'Please enter a guest review (at least 5 characters).' });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Guest: ${guestName}\nPlatform: ${platform}\nRating: ${rating}/5\nReview: "${reviewText}"\n\nWrite a ${tone} hotel management reply in ${language} (80-130 words) signed on behalf of General Management at ${hotelName}. Reference ${primaryOutletName} only if dining was mentioned.`,
        config: {
          systemInstruction:
            'You are a luxury hospitality Guest Relations Director. Write authentic, gracious, non-robotic review replies without placeholders or brackets.',
        },
      });

      res.json({ reply: (response.text || '').trim(), generatedAt: new Date().toISOString() });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 4. Gemini AI Multilingual Concierge (Staff Copilot & Guest Room QR Portal)
  app.post('/api/ai/concierge', rateLimit(30), async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const hotelName = safeStr(body.hotelName, 120, 'Hotel');
    const roomNumber = safeStr(body.roomNumber, 16, 'Lobby');
    const language = safeStr(body.language, 30, 'English');
    const message = safeStr(body.message, 800, '');
    const propertyContext = safeStr(body.propertyContext, 1500, '');

    if (message.length < 2) {
      res.status(400).json({ error: 'Please enter a question or request.' });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Property Context:\n${propertyContext}\n\nRoom / Desk: ${roomNumber}\nPreferred Language: ${language}\nGuest / Staff Request: ${message}`,
        config: {
          systemInstruction: `You are the 24/7 AI Concierge for ${hotelName}. Answer clearly and concisely in ${language} (under 110 words). Use only the provided property context for timings, outlets, and prices; if something is not listed, politely offer to connect Front Desk.`,
        },
      });

      res.json({ reply: (response.text || '').trim(), generatedAt: new Date().toISOString() });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 5. OTA Channel Webhook Receiver (Validates payload + optional HMAC secret)
  app.post('/api/webhooks/ota', rateLimit(40), (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const channelCode = safeStr(body.channelCode, 20).toUpperCase();
    const bookingRef = safeStr(body.bookingRef, 40);
    const guestName = safeStr(body.guestName, 100);
    const roomCategory = safeStr(body.roomCategory, 60, 'Deluxe King');
    const nights = Math.round(safeNum(body.nights, 1, 60, 1));
    const amount = Math.round(safeNum(body.amount, 0, 10_000_000, 0));

    if (!channelCode || !bookingRef || !guestName) {
      res.status(400).json({
        error: 'channelCode, bookingRef, and guestName are required OTA webhook fields.',
      });
      return;
    }

    const secret = (process.env.OTA_WEBHOOK_SECRET || '').trim();
    const providedSig = String(req.headers['x-ota-signature'] || '').trim();
    let signatureVerified = false;
    if (secret) {
      const expected = crypto
        .createHmac('sha256', secret)
        .update(JSON.stringify(body))
        .digest('hex');
      if (
        !providedSig ||
        providedSig.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expected))
      ) {
        res.status(401).json({ error: 'Invalid OTA webhook HMAC signature.' });
        return;
      }
      signatureVerified = true;
    }

    const record: OtaWebhookRecord = {
      id: `ota-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      receivedAt: new Date().toISOString(),
      channelCode,
      bookingRef,
      guestName,
      roomCategory,
      nights,
      amount,
      signatureVerified,
    };
    otaWebhookLog.unshift(record);
    if (otaWebhookLog.length > 25) otaWebhookLog.pop();

    res.status(201).json({ accepted: true, event: record });
  });

  app.get('/api/webhooks/ota/logs', (req, res, next) => requireHotelOrDevAuth(req, res, next), (_req, res) => {
    res.json({ events: otaWebhookLog });
  });

  // -------------------------------------------------------------------------
  // 6. FORTRESS DEVELOPER MODE VAULT (scrypt N=32768 + RFC 6238 TOTP 2FA +
  //    Single-Use Recovery Codes + UA-Bound Sessions + Exponential Lockout)
  // -------------------------------------------------------------------------
  const DEV_SESSION_SECRET =
    (process.env.DEVELOPER_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
  const HOTEL_SESSION_SECRET =
    (process.env.HOTEL_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
  const AUDIT_SIGNING_SECRET =
    (process.env.AUDIT_SIGNING_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
  const PAYMENT_NONCE_SECRET = crypto.randomBytes(32).toString('hex');

  const DEV_SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes hard ceiling
  const DEV_IDLE_TTL_MS = 15 * 60 * 1000; // 15 minutes sliding idle timeout
  const DEV_MAX_FAILED_ATTEMPTS = 5;
  const DEV_LOCKOUT_BASE_MS = 5 * 60 * 1000; // 5m -> 15m -> 60m -> 4h exponential backoff
  const HOTEL_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours hard shift ceiling
  const HOTEL_IDLE_TTL_MS = 45 * 60 * 1000; // 45 minutes sliding idle timeout

  interface ClaimedCredential {
    saltHex: string;
    hashHex: string;
    claimedAt: string;
  }
  interface DevSessionRecord {
    tokenId: string;
    generation: number;
    expiresAt: number;
    idleExpiresAt: number;
    issuedAt: number;
    ip: string;
    uaHash: string;
    verified2fa: boolean;
  }
  interface DevTotpConfig {
    enabled: boolean;
    secretBase32: string;
    pendingSecretBase32: string | null;
    lastAcceptedStep: number | null;
    enrolledAt: string | null;
  }
  interface DevRecoveryCodeHash {
    id: string;
    saltHex: string;
    hashHex: string;
    used: boolean;
    usedAt?: string;
  }
  interface Pending2faChallenge {
    challengeId: string;
    ip: string;
    uaHash: string;
    expiresAt: number;
    attempts: number;
    maxAttempts: number;
  }
  interface DevSecurityLogEntry {
    id: string;
    timestamp: string;
    severity: 'info' | 'warning' | 'critical';
    category: 'AUTH' | '2FA' | 'LOCKOUT' | 'SESSION' | 'CREDENTIAL' | 'HOTEL_ISOLATION';
    summary: string;
    ip: string;
  }
  interface HotelSessionRecord {
    tokenId: string;
    hotelId: string;
    generation: number;
    username: string;
    issuedAt: number;
    expiresAt: number;
    idleExpiresAt: number;
    ip: string;
    uaHash: string;
  }
  interface ApiAuthContext {
    role: 'developer' | 'hotel';
    hotelId: string | null;
    username: string;
  }
  interface DevManagedTenant {
    id: string;
    licenseKey: string;
    businessName: string;
    ownerName: string;
    ownerEmail: string;
    city: string;
    propertyKind: 'Hotel Only' | 'Banquet Only' | 'Hotel + Banquet';
    roomKeys: number;
    banquetHalls: number;
    tier: 'Starter' | 'Growth' | 'Enterprise' | 'Chain';
    billingCycle: 'Monthly' | 'Annual';
    status: 'Active' | 'Trial' | 'Past Due' | 'Suspended';
    renewalDate: string;
    createdAt: string;
    usage: {
      activeStaff: number;
      monthlyActiveUsers: number;
      dbReads: number;
      dbWrites: number;
      storageMb: number;
      bandwidthGb: number;
      aiCalls: number;
    };
    modules: {
      pms: boolean;
      pos: boolean;
      banquet: boolean;
      channels: boolean;
      inventory: boolean;
      finance: boolean;
      aiCopilot: boolean;
    };
  }

  let claimedDevCredential: ClaimedCredential | null = null;
  let devSessionGeneration = 1;
  const activeDevSessions = new Map<string, DevSessionRecord>();
  const devFailedAttempts = new Map<string, ExponentialLockoutState>();
  const pendingDev2faChallenges = new Map<string, Pending2faChallenge>();
  const devTotpState: DevTotpConfig = {
    enabled: false,
    secretBase32: '',
    pendingSecretBase32: null,
    lastAcceptedStep: null,
    enrolledAt: null,
  };
  let devRecoveryCodeHashes: DevRecoveryCodeHash[] = [];
  const devSecurityLog: DevSecurityLogEntry[] = [];

  const hotelSessionGenerations = new Map<string, number>();
  const activeHotelSessions = new Map<string, HotelSessionRecord>();
  const hotelFailedAttempts = new Map<string, ExponentialLockoutState>();

  function recordDevSecurityEvent(
    severity: DevSecurityLogEntry['severity'],
    category: DevSecurityLogEntry['category'],
    summary: string,
    ip: string
  ) {
    devSecurityLog.unshift({
      id: `dsec-${Date.now()}-${crypto.randomInt(100, 999)}`,
      timestamp: new Date().toISOString(),
      severity,
      category,
      summary,
      ip: ip.slice(0, 64),
    });
    if (devSecurityLog.length > 60) devSecurityLog.pop();
  }

  function hashUserAgent(req: Request): string {
    const ua = String(req.headers['user-agent'] || 'unknown-client').slice(0, 240);
    return crypto.createHash('sha256').update(ua).digest('hex').slice(0, 24);
  }

  function generateRecoveryCodesSet(): { plainCodes: string[]; hashes: DevRecoveryCodeHash[] } {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const plainCodes: string[] = [];
    const hashes: DevRecoveryCodeHash[] = [];
    for (let i = 0; i < 8; i++) {
      let raw = '';
      for (let j = 0; j < 12; j++) {
        raw += alphabet[crypto.randomInt(0, alphabet.length)];
      }
      const formatted = formatRecoveryCode(raw);
      plainCodes.push(formatted);
      const saltHex = crypto.randomBytes(16).toString('hex');
      const hashHex = crypto.createHash('sha256').update(`${saltHex}:${raw}`).digest('hex');
      hashes.push({ id: `rc-${i + 1}`, saltHex, hashHex, used: false });
    }
    return { plainCodes, hashes };
  }

  function consumeRecoveryCode(candidate: string): boolean {
    const clean = normalizeRecoveryCode(candidate);
    if (clean.length !== 12) return false;
    for (const rec of devRecoveryCodeHashes) {
      if (rec.used) continue;
      const derived = crypto.createHash('sha256').update(`${rec.saltHex}:${clean}`).digest('hex');
      const a = Buffer.from(derived, 'hex');
      const b = Buffer.from(rec.hashHex, 'hex');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        rec.used = true;
        rec.usedAt = new Date().toISOString();
        return true;
      }
    }
    return false;
  }

  const managedSaasTenants: DevManagedTenant[] = [
    {
      id: 'saas-t-101',
      licenseKey: 'ERP-LIC-2026-101',
      businessName: 'Grand Heritage Hotel & Convention',
      ownerName: 'Debshreyam Roy',
      ownerEmail: 'gm@grandheritage.in',
      city: 'Agartala',
      propertyKind: 'Hotel + Banquet',
      roomKeys: 42,
      banquetHalls: 2,
      tier: 'Growth',
      billingCycle: 'Annual',
      status: 'Active',
      renewalDate: '2027-12-31',
      createdAt: '2026-01-12',
      usage: {
        activeStaff: 24,
        monthlyActiveUsers: 1120,
        dbReads: 3_420_000,
        dbWrites: 890_000,
        storageMb: 9420,
        bandwidthGb: 38.4,
        aiCalls: 640,
      },
      modules: { pms: true, pos: true, banquet: true, channels: true, inventory: true, finance: true, aiCopilot: true },
    },
    {
      id: 'saas-t-102',
      licenseKey: 'ERP-LIC-2026-102',
      businessName: 'The Crown Palace Resort & Lawns',
      ownerName: 'Siddharth Baruah',
      ownerEmail: 'ops@crownpalaceresort.in',
      city: 'Guwahati',
      propertyKind: 'Hotel + Banquet',
      roomKeys: 84,
      banquetHalls: 4,
      tier: 'Enterprise',
      billingCycle: 'Monthly',
      status: 'Active',
      renewalDate: '2027-06-30',
      createdAt: '2026-02-04',
      usage: {
        activeStaff: 52,
        monthlyActiveUsers: 3250,
        dbReads: 10_850_000,
        dbWrites: 3_150_000,
        storageMb: 34200,
        bandwidthGb: 124.2,
        aiCalls: 2890,
      },
      modules: { pms: true, pos: true, banquet: true, channels: true, inventory: true, finance: true, aiCopilot: true },
    },
    {
      id: 'saas-t-103',
      licenseKey: 'ERP-LIC-2026-103',
      businessName: 'Rajmahal Grand Wedding Banquets',
      ownerName: 'Priyanka Chatterjee',
      ownerEmail: 'bookings@rajmahalbanquets.in',
      city: 'Kolkata',
      propertyKind: 'Banquet Only',
      roomKeys: 0,
      banquetHalls: 3,
      tier: 'Growth',
      billingCycle: 'Monthly',
      status: 'Active',
      renewalDate: '2027-04-15',
      createdAt: '2026-03-19',
      usage: {
        activeStaff: 16,
        monthlyActiveUsers: 760,
        dbReads: 1_940_000,
        dbWrites: 510_000,
        storageMb: 17400, // Slightly over 15 GB Growth quota to showcase metered overage
        bandwidthGb: 29.8,
        aiCalls: 420,
      },
      modules: { pms: false, pos: true, banquet: true, channels: false, inventory: true, finance: true, aiCopilot: true },
    },
    {
      id: 'saas-t-104',
      licenseKey: 'ERP-LIC-2026-104',
      businessName: 'Pinewood Boutique Suites',
      ownerName: 'M. Lyngdoh',
      ownerEmail: 'frontdesk@pinewoodshillong.in',
      city: 'Shillong',
      propertyKind: 'Hotel Only',
      roomKeys: 22,
      banquetHalls: 0,
      tier: 'Starter',
      billingCycle: 'Monthly',
      status: 'Past Due',
      renewalDate: '2026-12-01',
      createdAt: '2026-05-02',
      usage: {
        activeStaff: 11,
        monthlyActiveUsers: 410,
        dbReads: 1_280_000,
        dbWrites: 360_000,
        storageMb: 3820,
        bandwidthGb: 14.5,
        aiCalls: 190,
      },
      modules: { pms: true, pos: true, banquet: false, channels: true, inventory: false, finance: true, aiCopilot: false },
    },
    {
      id: 'saas-t-105',
      licenseKey: 'ERP-LIC-2026-105',
      businessName: 'Eastern Horizon Hospitality Group (4 Branches)',
      ownerName: 'Aniruddha Sen',
      ownerEmail: 'cfo@easternhorizongroup.in',
      city: 'Siliguri',
      propertyKind: 'Hotel + Banquet',
      roomKeys: 196,
      banquetHalls: 9,
      tier: 'Chain',
      billingCycle: 'Annual',
      status: 'Active',
      renewalDate: '2028-01-31',
      createdAt: '2026-06-15',
      usage: {
        activeStaff: 118,
        monthlyActiveUsers: 9840,
        dbReads: 31_400_000,
        dbWrites: 9_820_000,
        storageMb: 112400,
        bandwidthGb: 392.6,
        aiCalls: 8450,
      },
      modules: { pms: true, pos: true, banquet: true, channels: true, inventory: true, finance: true, aiCopilot: true },
    },
  ];

  function getEnvDevPassword(): string {
    return (process.env.DEVELOPER_MASTER_PASSWORD || '').trim();
  }

  function hashDevPassword(password: string, saltHex: string): string {
    return crypto.scryptSync(password, saltHex, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
  }

  function verifyDevPasswordStrength(password: string, tier: 'developer' | 'hotel' = 'developer'): string | null {
    const check = evaluateFortressPassword(password, tier);
    return check.error;
  }

  function timingSafeCompareStrings(a: string, b: string): boolean {
    const hashA = crypto.createHash('sha256').update(a).digest();
    const hashB = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(hashA, hashB);
  }

  function verifyDeveloperMasterPassword(candidate: string): boolean {
    const envPass = getEnvDevPassword();
    if (envPass) {
      // Configured environment secret ALWAYS overrides any claimed fallback hash
      return timingSafeCompareStrings(candidate, envPass);
    }
    if (!claimedDevCredential) return false;
    const derived = hashDevPassword(candidate, claimedDevCredential.saltHex);
    const a = Buffer.from(derived, 'hex');
    const b = Buffer.from(claimedDevCredential.hashHex, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function signDevToken(tokenId: string, generation: number, expiresAt: number): string {
    const payload = `dev.${generation}.${tokenId}.${expiresAt}`;
    const sig = crypto.createHmac('sha256', DEV_SESSION_SECRET).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  function issueDevSession(req: Request, verified2fa: boolean): { token: string; expiresAt: number } {
    const now = Date.now();
    const tokenId = crypto.randomBytes(24).toString('hex');
    const expiresAt = now + DEV_SESSION_TTL_MS;
    activeDevSessions.set(tokenId, {
      tokenId,
      generation: devSessionGeneration,
      issuedAt: now,
      expiresAt,
      idleExpiresAt: now + DEV_IDLE_TTL_MS,
      ip: getClientIpKey(req),
      uaHash: hashUserAgent(req),
      verified2fa,
    });
    return { token: signDevToken(tokenId, devSessionGeneration, expiresAt), expiresAt };
  }

  function verifyDevBearerToken(
    authHeader: string | undefined,
    req?: Request
  ): DevSessionRecord | null {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const rawToken = authHeader.slice(7).trim();
    const parts = rawToken.split('.');
    if (parts.length !== 5 || parts[0] !== 'dev') return null;
    const [, genStr, tokenId, expStr, providedSig] = parts;
    const generation = Number(genStr);
    const expiresAt = Number(expStr);
    const now = Date.now();
    if (
      !tokenId ||
      !Number.isFinite(generation) ||
      generation !== devSessionGeneration ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= now
    ) {
      activeDevSessions.delete(tokenId);
      return null;
    }
    const expectedSig = crypto
      .createHmac('sha256', DEV_SESSION_SECRET)
      .update(`dev.${generation}.${tokenId}.${expiresAt}`)
      .digest('hex');
    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig))
    ) {
      return null;
    }
    const session = activeDevSessions.get(tokenId);
    if (
      !session ||
      session.generation !== devSessionGeneration ||
      session.expiresAt <= now ||
      session.idleExpiresAt <= now
    ) {
      activeDevSessions.delete(tokenId);
      return null;
    }
    // Bind session to client User-Agent fingerprint to block stolen-token replay across devices
    if (req && session.uaHash !== hashUserAgent(req)) {
      recordDevSecurityEvent('critical', 'SESSION', 'Blocked Developer Bearer token replay from mismatched device fingerprint', getClientIpKey(req));
      return null;
    }
    session.idleExpiresAt = Math.min(session.expiresAt, now + DEV_IDLE_TTL_MS);
    return session;
  }

  function getHotelSessionGeneration(hotelId: string): number {
    return hotelSessionGenerations.get(hotelId) || 1;
  }

  function revokeAllHotelSessions(hotelId: string): number {
    const nextGen = getHotelSessionGeneration(hotelId) + 1;
    hotelSessionGenerations.set(hotelId, nextGen);
    let cleared = 0;
    for (const [k, s] of activeHotelSessions.entries()) {
      if (s.hotelId === hotelId) {
        activeHotelSessions.delete(k);
        cleared += 1;
      }
    }
    return cleared;
  }

  function signHotelToken(
    hotelId: string,
    generation: number,
    tokenId: string,
    expiresAt: number
  ): string {
    const payload = `htl.${hotelId}.${generation}.${tokenId}.${expiresAt}`;
    const sig = crypto.createHmac('sha256', HOTEL_SESSION_SECRET).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  function issueHotelSession(
    req: Request,
    hotelId: string,
    username: string
  ): { hotelToken: string; expiresAt: number } {
    const now = Date.now();
    const generation = getHotelSessionGeneration(hotelId);
    const tokenId = crypto.randomBytes(24).toString('hex');
    const expiresAt = now + HOTEL_SESSION_TTL_MS;
    activeHotelSessions.set(tokenId, {
      tokenId,
      hotelId,
      generation,
      username,
      issuedAt: now,
      expiresAt,
      idleExpiresAt: now + HOTEL_IDLE_TTL_MS,
      ip: getClientIpKey(req),
      uaHash: hashUserAgent(req),
    });
    return {
      hotelToken: signHotelToken(hotelId, generation, tokenId, expiresAt),
      expiresAt,
    };
  }

  function verifyHotelBearerToken(
    authHeader: string | undefined,
    req?: Request
  ): HotelSessionRecord | null {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const rawToken = authHeader.slice(7).trim();
    const parts = rawToken.split('.');
    if (parts.length !== 6 || parts[0] !== 'htl') return null;
    const [, hotelId, genStr, tokenId, expStr, providedSig] = parts;
    const generation = Number(genStr);
    const expiresAt = Number(expStr);
    const now = Date.now();
    if (
      !hotelId ||
      !tokenId ||
      !Number.isFinite(generation) ||
      generation !== getHotelSessionGeneration(hotelId) ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= now
    ) {
      activeHotelSessions.delete(tokenId);
      return null;
    }
    const expectedSig = crypto
      .createHmac('sha256', HOTEL_SESSION_SECRET)
      .update(`htl.${hotelId}.${generation}.${tokenId}.${expiresAt}`)
      .digest('hex');
    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig))
    ) {
      return null;
    }
    const session = activeHotelSessions.get(tokenId);
    if (
      !session ||
      session.hotelId !== hotelId ||
      session.generation !== getHotelSessionGeneration(hotelId) ||
      session.expiresAt <= now ||
      session.idleExpiresAt <= now
    ) {
      activeHotelSessions.delete(tokenId);
      return null;
    }
    if (req && session.uaHash !== hashUserAgent(req)) {
      return null;
    }
    session.idleExpiresAt = Math.min(session.expiresAt, now + HOTEL_IDLE_TTL_MS);
    return session;
  }

  function requireDeveloperAuth(req: Request, res: Response, next: NextFunction): void {
    const session = verifyDevBearerToken(req.headers.authorization, req);
    if (!session) {
      res.status(401).json({
        error: 'Developer Vault authentication required. Unlock with Master Password and 2FA.',
      });
      return;
    }
    (req as Request & { devSession?: DevSessionRecord }).devSession = session;
    next();
  }

  function requireHotelOrDevAuth(req: Request, res: Response, next: NextFunction): void {
    const devSession = verifyDevBearerToken(req.headers.authorization, req);
    if (devSession) {
      (req as Request & { authContext?: ApiAuthContext }).authContext = {
        role: 'developer',
        hotelId: null,
        username: 'developer-vault',
      };
      next();
      return;
    }
    const hotelSession = verifyHotelBearerToken(req.headers.authorization, req);
    if (hotelSession) {
      (req as Request & { authContext?: ApiAuthContext }).authContext = {
        role: 'hotel',
        hotelId: hotelSession.hotelId,
        username: hotelSession.username,
      };
      next();
      return;
    }
    res.status(401).json({
      error: 'Authentication required. Please sign in to your Hotel ERP or Developer Vault.',
    });
  }

  function getAuthContext(req: Request): ApiAuthContext | null {
    return (req as Request & { authContext?: ApiAuthContext }).authContext || null;
  }

  function getClientIpKey(req: Request): string {
    return req.ip || req.socket.remoteAddress || 'local';
  }

  // Developer Vault Zero-Trust Auto-Login is strictly disabled everywhere (Fortress Policy).

  // Server-side salted scrypt credential store for each Hotel/Banquet tenant (never serialized to client)
  interface StoredHotelCredential {
    adminUsername: string;
    saltHex: string;
    hashHex: string;
    passwordUpdatedAt: string;
    otpVerifiedPhoneMasked: string;
  }
  const hotelAdminCredentials = new Map<string, StoredHotelCredential>();

  interface SmsOtpChallenge {
    challengeId: string;
    purpose: 'developer_password' | 'hotel_password';
    tenantId: string | null;
    targetLabel: string;
    phoneE164: string;
    phoneMasked: string;
    saltHex: string;
    otpHashHex: string;
    createdAt: number;
    expiresAt: number;
    attempts: number;
    maxAttempts: number;
    used: boolean;
    deliveryMode: 'twilio' | 'msg91' | 'sandbox-preview';
  }
  interface OtpAuditRecord {
    id: string;
    timestamp: string;
    purpose: 'developer_password' | 'hotel_password';
    targetLabel: string;
    phoneMasked: string;
    deliveryMode: 'twilio' | 'msg91' | 'sandbox-preview';
  }
  const activeOtpChallenges = new Map<string, SmsOtpChallenge>();
  const otpCooldownByPhone = new Map<string, number>();
  const otpPasswordAuditLog: OtpAuditRecord[] = [];
  let devOwnerVerifiedPhone = '';

  function normalizePhoneServer(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const cleaned = raw.replace(/[\s\-()]/g, '').trim();
    if (/^[6-9]\d{9}$/.test(cleaned)) return `+91${cleaned}`;
    if (/^91[6-9]\d{9}$/.test(cleaned)) return `+${cleaned}`;
    if (/^\+[1-9]\d{9,14}$/.test(cleaned)) return cleaned;
    return null;
  }

  function maskPhoneServer(e164: string): string {
    const cc = e164.startsWith('+') && e164.length > 10 ? e164.slice(0, e164.length - 10) : '';
    return `${cc ? `${cc} ` : ''}••••••${e164.slice(-4)}`;
  }

  function getConfiguredSmsProvider(): 'twilio' | 'msg91' | null {
    const twSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
    const twTok = (process.env.TWILIO_AUTH_TOKEN || '').trim();
    const twFrom = (process.env.TWILIO_FROM_NUMBER || '').trim();
    if (twSid && twTok && twFrom) return 'twilio';
    const mKey = (process.env.MSG91_AUTH_KEY || '').trim();
    const mTpl = (process.env.MSG91_TEMPLATE_ID || '').trim();
    if (mKey && mTpl) return 'msg91';
    return null;
  }

  async function dispatchSmsOtp(
    phoneE164: string,
    otp: string,
    targetLabel: string
  ): Promise<{ mode: 'twilio' | 'msg91' | 'sandbox-preview' }> {
    const provider = getConfiguredSmsProvider();
    if (provider === 'twilio') {
      const sid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
      const token = (process.env.TWILIO_AUTH_TOKEN || '').trim();
      const from = (process.env.TWILIO_FROM_NUMBER || '').trim();
      const bodyParams = new URLSearchParams({
        To: phoneE164,
        From: from,
        Body: `Your HotelOS OTP to change password for ${targetLabel} is ${otp}. Valid for 5 minutes. Do not share this code.`,
      });
      const resp = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: bodyParams.toString(),
        }
      );
      if (!resp.ok) {
        throw new Error('Twilio SMS gateway rejected OTP delivery. Check Twilio credentials in Settings > Secrets.');
      }
      return { mode: 'twilio' };
    }

    if (provider === 'msg91') {
      const authKey = (process.env.MSG91_AUTH_KEY || '').trim();
      const templateId = (process.env.MSG91_TEMPLATE_ID || '').trim();
      const mobileDigits = phoneE164.replace(/^\+/, '');
      const resp = await fetch('https://control.msg91.com/api/v5/otp', {
        method: 'POST',
        headers: {
          authkey: authKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          template_id: templateId,
          mobile: mobileDigits,
          otp,
        }),
      });
      if (!resp.ok) {
        throw new Error('MSG91 SMS gateway rejected OTP delivery. Check MSG91 keys in Settings > Secrets.');
      }
      return { mode: 'msg91' };
    }

    if (IS_PROD) {
      throw new Error(
        'Live SMS gateway is not configured. Add TWILIO_* or MSG91_* keys in Settings > Secrets to send production OTP SMS.'
      );
    }
    return { mode: 'sandbox-preview' };
  }

  const PC_DELIVERY_SECRET =
    (process.env.PC_DELIVERY_SECRET || '').trim() || HOTEL_SESSION_SECRET;
  const hotelPcDeploymentGrants = new Map<string, PcDeploymentGrantSummary>();

  function getOrCreatePcGrant(hotelId: string): PcDeploymentGrantSummary {
    const existing = hotelPcDeploymentGrants.get(hotelId);
    if (existing) return existing;
    const fresh: PcDeploymentGrantSummary = {
      hotelId,
      granted: false, // Strictly locked until Developer explicitly grants access to the hotel
      grantedAt: null,
      revokedAt: null,
      grantedBy: null,
      deliveryCode: null,
      maxPcTerminals: 2,
      lowRamProfile: 'ultra_light_2gb',
      downloadCount: 0,
      lastDeliveredAt: null,
      notes: '',
    };
    hotelPcDeploymentGrants.set(hotelId, fresh);
    return fresh;
  }

  function generatePcDeliveryCode(hotelId: string, licenseKey: string): string {
    const nonce = crypto.randomBytes(6).toString('hex');
    const hmacShort = crypto
      .createHmac('sha256', PC_DELIVERY_SECRET)
      .update(`${hotelId}:${licenseKey}:${nonce}`)
      .digest('hex')
      .slice(0, 8)
      .toUpperCase();
    const licTag = licenseKey.replace(/[^a-zA-Z0-9]/g, '').slice(-3).toUpperCase() || 'ERP';
    return `PC-${licTag}-${hmacShort}`;
  }

  function serializePcGrantSafe(
    grant: PcDeploymentGrantSummary,
    includeCode: boolean
  ): PcDeploymentGrantSummary {
    return {
      ...grant,
      deliveryCode: includeCode && grant.granted ? grant.deliveryCode : null,
    };
  }

  function serializeTenantSafe(t: DevManagedTenant) {
    const cred = hotelAdminCredentials.get(t.id);
    const ent = hotelEntitlementsStore.get(t.id);
    const pcGrant = getOrCreatePcGrant(t.id);
    let unlockedFeatureCount = 1;
    let monthlyAddonInr = 0;
    if (ent) {
      unlockedFeatureCount = 0;
      for (const k of ALL_FEATURE_KEYS) {
        const isOpen = k === 'rooms' || Boolean(ent.entitlements[k]);
        if (isOpen) {
          unlockedFeatureCount += 1;
          if (k !== 'rooms') {
            monthlyAddonInr += ent.customMonthlyPrices[k] ?? SERVER_FEATURE_PRICES[k].monthly;
          }
        }
      }
    }
    return {
      ...t,
      assignedErpModelId: ent?.erpModelId || 'front_office_base',
      assignedErpModelLabel: ent?.erpModelLabel || 'Front Office PMS Base',
      unlockedFeatureCount,
      totalFeatureCount: ALL_FEATURE_KEYS.length,
      monthlyAddonInr,
      pcDeploymentGranted: pcGrant.granted,
      pcDeploymentTerminals: pcGrant.maxPcTerminals,
      pcDeploymentProfile: pcGrant.lowRamProfile,
      pcDeploymentDownloads: pcGrant.downloadCount,
      adminCredential: {
        adminUsername: cred?.adminUsername || t.ownerEmail,
        passwordUpdatedAt: cred?.passwordUpdatedAt || null,
        otpVerifiedPhoneMasked: cred?.otpVerifiedPhoneMasked || null,
        hasPasswordAssigned: Boolean(cred),
      },
    };
  }

  app.get('/api/dev/status', (req, res) => {
    const ip = getClientIpKey(req);
    const now = Date.now();
    const lockEval = evaluateExponentialLockout(devFailedAttempts.get(ip), DEV_MAX_FAILED_ATTEMPTS, now);
    const session = verifyDevBearerToken(req.headers.authorization, req);
    const configuredViaEnv = Boolean(getEnvDevPassword());
    const smsProvider = getConfiguredSmsProvider();

    res.json({
      configuredViaEnv,
      claimed: configuredViaEnv || Boolean(claimedDevCredential),
      authenticated: Boolean(session),
      expiresAt: session?.expiresAt ?? null,
      lockoutRemainingMs: lockEval.remainingMs,
      failedAttempts: devFailedAttempts.get(ip)?.failedAttempts ?? 0,
      maxFailedAttempts: DEV_MAX_FAILED_ATTEMPTS,
      twoFactorEnabled: devTotpState.enabled,
      recoveryCodesRemaining: devRecoveryCodeHashes.filter((c) => !c.used).length,
      autoLoginAllowed: false,
      smsProvider: smsProvider || 'sandbox-preview',
      ownerPhoneMasked: devOwnerVerifiedPhone ? maskPhoneServer(devOwnerVerifiedPhone) : null,
      securityLevel: devTotpState.enabled ? 'FORTRESS_2FA' : 'HARDENED_SCRYPT',
    });
  });

  // 6a-2. Passwordless Developer Auto-Login is PERMANENTLY BLOCKED in Zero-Trust Mode
  app.post('/api/dev/auto-login', rateLimit(10, 'dev-auth'), (req, res) => {
    recordDevSecurityEvent(
      'warning',
      'AUTH',
      'Blocked unauthenticated /api/dev/auto-login attempt under Zero-Trust policy',
      getClientIpKey(req)
    );
    res.status(403).json({
      error: 'Zero-Trust Vault Policy: Passwordless Developer Auto-Login is permanently disabled. Authenticate with Master Password and 2FA.',
    });
  });

  // 6a-3. Auto-Login Policy Endpoint (hard-locked to false for Developer Vault protection)
  app.post('/api/dev/auto-login-policy', rateLimit(15, 'dev-auth'), requireDeveloperAuth, (_req, res) => {
    res.status(403).json({
      error: 'Developer Vault passwordless auto-login cannot be enabled under Fortress Security Policy.',
      autoLoginAllowed: false,
    });
  });

  // 6a-4. Request SMS OTP to reset Developer Mode password OR any Hotel/Banquet admin password
  app.post('/api/dev/otp/request', rateLimit(12), requireDeveloperAuth, async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const purpose =
      body.purpose === 'developer_password' || body.purpose === 'hotel_password'
        ? body.purpose
        : null;
    if (!purpose) {
      res.status(400).json({ error: 'purpose must be developer_password or hotel_password.' });
      return;
    }

    const phoneE164 = normalizePhoneServer(body.phone);
    if (!phoneE164) {
      res.status(400).json({
        error: 'Enter a valid 10-digit Indian mobile number (e.g. 9830123456) or E.164 number (+91...).',
      });
      return;
    }

    let targetLabel = 'Developer Mode Master Vault';
    let tenantId: string | null = null;
    if (purpose === 'hotel_password') {
      const reqTenantId = safeStr(body.tenantId, 80);
      const found = managedSaasTenants.find((t) => t.id === reqTenantId);
      if (!found) {
        res.status(404).json({ error: 'Select a valid Hotel or Banquet property to reset its password.' });
        return;
      }
      tenantId = found.id;
      targetLabel = `${found.businessName} (${found.licenseKey})`;
    }

    const now = Date.now();
    const lastSent = otpCooldownByPhone.get(`${purpose}:${phoneE164}`) || 0;
    if (now - lastSent < 20_000) {
      const waitSec = Math.ceil((20_000 - (now - lastSent)) / 1000);
      res.status(429).json({ error: `Please wait ${waitSec}s before requesting another SMS OTP.` });
      return;
    }

    const otp = String(crypto.randomInt(100_000, 1_000_000));
    const saltHex = crypto.randomBytes(16).toString('hex');
    const otpHashHex = hashDevPassword(otp, saltHex);
    const challengeId = `otp-${crypto.randomBytes(12).toString('hex')}`;
    const phoneMasked = maskPhoneServer(phoneE164);

    try {
      const delivery = await dispatchSmsOtp(phoneE164, otp, targetLabel);
      otpCooldownByPhone.set(`${purpose}:${phoneE164}`, now);
      activeOtpChallenges.set(challengeId, {
        challengeId,
        purpose,
        tenantId,
        targetLabel,
        phoneE164,
        phoneMasked,
        saltHex,
        otpHashHex,
        createdAt: now,
        expiresAt: now + 5 * 60 * 1000,
        attempts: 0,
        maxAttempts: 5,
        used: false,
        deliveryMode: delivery.mode,
      });

      res.status(201).json({
        challengeId,
        purpose,
        targetLabel,
        phoneMasked,
        expiresInSeconds: 300,
        deliveryMode: delivery.mode,
        // Preview OTP is ONLY returned in non-production sandbox mode when no Twilio/MSG91 keys are configured yet
        ...(delivery.mode === 'sandbox-preview' && !IS_PROD ? { previewOtp: otp } : {}),
      });
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'SMS OTP dispatch failed.',
      });
    }
  });

  // 6a-5. Verify SMS OTP & Atomically Update Developer Mode or Hotel/Banquet Password
  app.post('/api/dev/otp/verify-and-reset', rateLimit(15), requireDeveloperAuth, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const challengeId = safeStr(body.challengeId, 80);
    const otpCandidate = safeStr(body.otp, 12).replace(/\D/g, '');
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const adminUsername = safeStr(body.adminUsername, 120);

    const challenge = activeOtpChallenges.get(challengeId);
    if (!challenge) {
      res.status(404).json({ error: 'OTP session not found or expired. Please request a new SMS OTP.' });
      return;
    }
    if (challenge.used) {
      res.status(409).json({ error: 'This SMS OTP has already been used. Request a fresh OTP.' });
      return;
    }
    if (Date.now() > challenge.expiresAt) {
      activeOtpChallenges.delete(challengeId);
      res.status(410).json({ error: 'SMS OTP expired (5-minute limit). Request a new OTP.' });
      return;
    }
    if (challenge.attempts >= challenge.maxAttempts) {
      activeOtpChallenges.delete(challengeId);
      res.status(429).json({ error: 'Too many invalid OTP attempts. Request a new SMS OTP.' });
      return;
    }

    if (otpCandidate.length !== 6) {
      challenge.attempts += 1;
      res.status(400).json({ error: 'Enter the 6-digit SMS OTP code.' });
      return;
    }

    const derivedOtp = hashDevPassword(otpCandidate, challenge.saltHex);
    const a = Buffer.from(derivedOtp, 'hex');
    const b = Buffer.from(challenge.otpHashHex, 'hex');
    const otpValid = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!otpValid) {
      challenge.attempts += 1;
      const left = Math.max(0, challenge.maxAttempts - challenge.attempts);
      res.status(401).json({
        error:
          left > 0
            ? `Incorrect SMS OTP (${left} attempts remaining).`
            : 'Invalid SMS OTP. Maximum attempts reached — request a new OTP.',
      });
      return;
    }

    const strengthErr = verifyDevPasswordStrength(newPassword);
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }

    // Consume OTP challenge atomically before mutating credentials
    challenge.used = true;
    activeOtpChallenges.delete(challengeId);
    const updatedAt = new Date().toISOString();

    if (challenge.purpose === 'developer_password') {
      if (getEnvDevPassword()) {
        res.status(409).json({
          error:
            'OTP verified, but DEVELOPER_MASTER_PASSWORD is pinned in Settings > Secrets. Update it there to change the env secret.',
        });
        return;
      }
      const pwdSalt = crypto.randomBytes(16).toString('hex');
      claimedDevCredential = {
        saltHex: pwdSalt,
        hashHex: hashDevPassword(newPassword, pwdSalt),
        claimedAt: updatedAt,
      };
      devOwnerVerifiedPhone = challenge.phoneE164;
    } else if (challenge.purpose === 'hotel_password' && challenge.tenantId) {
      const targetTenant = managedSaasTenants.find((t) => t.id === challenge.tenantId);
      if (!targetTenant) {
        res.status(404).json({ error: 'Target hotel/banquet property no longer exists.' });
        return;
      }
      const pwdSalt = crypto.randomBytes(16).toString('hex');
      hotelAdminCredentials.set(targetTenant.id, {
        adminUsername: adminUsername || targetTenant.ownerEmail,
        saltHex: pwdSalt,
        hashHex: hashDevPassword(newPassword, pwdSalt),
        passwordUpdatedAt: updatedAt,
        otpVerifiedPhoneMasked: challenge.phoneMasked,
      });
    }

    const auditEntry: OtpAuditRecord = {
      id: `audit-${Date.now()}-${crypto.randomInt(100, 999)}`,
      timestamp: updatedAt,
      purpose: challenge.purpose,
      targetLabel: challenge.targetLabel,
      phoneMasked: challenge.phoneMasked,
      deliveryMode: challenge.deliveryMode,
    };
    otpPasswordAuditLog.unshift(auditEntry);
    if (otpPasswordAuditLog.length > 30) otpPasswordAuditLog.pop();

    res.json({
      ok: true,
      purpose: challenge.purpose,
      targetLabel: challenge.targetLabel,
      updatedAt,
      phoneMasked: challenge.phoneMasked,
      tenant:
        challenge.tenantId
          ? serializeTenantSafe(managedSaasTenants.find((t) => t.id === challenge.tenantId)!)
          : undefined,
      auditEntry,
    });
  });

  app.get('/api/dev/otp/audit', requireDeveloperAuth, (_req, res) => {
    res.json({ logs: otpPasswordAuditLog });
  });

  // 6b. One-Time First-Run Master Password Claim + Automatic RFC 6238 TOTP 2FA & Recovery Codes
  app.post('/api/dev/setup', rateLimit(8, 'dev-setup'), (req, res) => {
    const ip = getClientIpKey(req);
    if (getEnvDevPassword()) {
      res.status(409).json({
        error:
          'Developer master password is already configured via server environment secret (DEVELOPER_MASTER_PASSWORD).',
      });
      return;
    }
    if (claimedDevCredential) {
      res.status(409).json({
        error: 'Developer vault has already been claimed. Sign in with your master password.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const password = typeof body.password === 'string' ? body.password : '';
    const enableTwoFactor = body.enableTwoFactor !== false;
    const strengthErr = verifyDevPasswordStrength(password, 'developer');
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }

    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashDevPassword(password, saltHex);
    claimedDevCredential = {
      saltHex,
      hashHex,
      claimedAt: new Date().toISOString(),
    };

    // Provision RFC 6238 TOTP Authenticator Secret & 8 Single-Use Emergency Recovery Codes
    const secretBase32 = encodeBase32(crypto.randomBytes(20));
    const { plainCodes, hashes } = generateRecoveryCodesSet();
    devTotpState.secretBase32 = secretBase32;
    devTotpState.pendingSecretBase32 = null;
    devTotpState.enabled = enableTwoFactor;
    devTotpState.lastAcceptedStep = null;
    devTotpState.enrolledAt = new Date().toISOString();
    devRecoveryCodeHashes = hashes;

    const { token, expiresAt } = issueDevSession(req, true);
    recordDevSecurityEvent(
      'info',
      'AUTH',
      `Developer Vault claimed with scrypt(N=32768) & ${enableTwoFactor ? 'RFC 6238 TOTP 2FA + 8 Recovery Codes' : '12+ char passphrase'}`,
      ip
    );

    res.status(201).json({
      claimed: true,
      token,
      expiresAt,
      configuredViaEnv: false,
      twoFactorEnabled: devTotpState.enabled,
      totpSetup: {
        secretBase32,
        otpAuthUri: buildOtpAuthUri({
          issuer: 'HotelOS Developer Vault',
          accountName: 'owner@hotelos.vault',
          base32Secret: secretBase32,
        }),
        recoveryCodes: plainCodes,
      },
    });
  });

  // 6c. Server-Verified Master Password Login (Step 1 of 2FA + Exponential IP Lockout)
  app.post('/api/dev/login', rateLimit(10, 'dev-login'), (req, res) => {
    const ip = getClientIpKey(req);
    const now = Date.now();
    const lockEval = evaluateExponentialLockout(devFailedAttempts.get(ip), DEV_MAX_FAILED_ATTEMPTS, now);

    if (lockEval.locked) {
      recordDevSecurityEvent(
        'critical',
        'LOCKOUT',
        `Rejected login attempt during active exponential lockout (${Math.ceil(lockEval.remainingMs / 1000)}s left)`,
        ip
      );
      res.status(429).json({
        error: 'Developer Vault is temporarily locked due to repeated failed attempts.',
        lockoutRemainingMs: lockEval.remainingMs,
      });
      return;
    }

    if (!getEnvDevPassword() && !claimedDevCredential) {
      res.status(409).json({
        error: 'Developer Vault is not initialized yet. Claim your master password first.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password || !verifyDeveloperMasterPassword(password)) {
      const failResult = recordExponentialAuthFailure(
        devFailedAttempts.get(ip),
        DEV_MAX_FAILED_ATTEMPTS,
        DEV_LOCKOUT_BASE_MS,
        now
      );
      devFailedAttempts.set(ip, failResult.nextState);
      const left = Math.max(0, DEV_MAX_FAILED_ATTEMPTS - failResult.nextState.failedAttempts);
      recordDevSecurityEvent(
        failResult.justLocked ? 'critical' : 'warning',
        failResult.justLocked ? 'LOCKOUT' : 'AUTH',
        failResult.justLocked
          ? `Developer Vault brute-force lockout triggered (Tier ${failResult.nextState.lockoutTier}, ${Math.round(failResult.lockoutDurationMs / 60000)}m)`
          : `Failed Developer master password attempt (${left} tries left)`,
        ip
      );
      res.status(401).json({
        error: failResult.justLocked
          ? `Invalid credentials. Vault locked for ${Math.round(failResult.lockoutDurationMs / 60000)} minutes.`
          : `Invalid master password (${left} attempts remaining before exponential lockout).`,
        lockoutRemainingMs: failResult.justLocked ? failResult.lockoutDurationMs : 0,
      });
      return;
    }

    // Password passed -> If TOTP 2FA is active, issue a short-lived 2FA challenge (NO Bearer session yet!)
    if (devTotpState.enabled && devTotpState.secretBase32) {
      const challengeId = `d2fa-${crypto.randomBytes(20).toString('hex')}`;
      const challengeExpiresAt = now + 2 * 60 * 1000; // 2-minute 2FA window
      pendingDev2faChallenges.set(challengeId, {
        challengeId,
        ip,
        uaHash: hashUserAgent(req),
        expiresAt: challengeExpiresAt,
        attempts: 0,
        maxAttempts: 5,
      });
      const challengeSig = crypto
        .createHmac('sha256', DEV_SESSION_SECRET)
        .update(`2fa.${challengeId}.${challengeExpiresAt}`)
        .digest('hex');

      res.json({
        authenticated: false,
        requires2fa: true,
        challengeToken: `${challengeId}.${challengeExpiresAt}.${challengeSig}`,
        challengeExpiresAt,
      });
      return;
    }

    devFailedAttempts.delete(ip);
    const { token, expiresAt } = issueDevSession(req, false);
    recordDevSecurityEvent('info', 'AUTH', 'Developer Vault unlocked with Master Password', ip);

    res.json({
      authenticated: true,
      requires2fa: false,
      token,
      expiresAt,
      configuredViaEnv: Boolean(getEnvDevPassword()),
    });
  });

  // 6c-2. Step 2: Verify RFC 6238 TOTP Code OR Single-Use Emergency Recovery Code
  app.post('/api/dev/verify-2fa', rateLimit(12, 'dev-2fa'), (req, res) => {
    const ip = getClientIpKey(req);
    const now = Date.now();
    const lockEval = evaluateExponentialLockout(devFailedAttempts.get(ip), DEV_MAX_FAILED_ATTEMPTS, now);
    if (lockEval.locked) {
      res.status(429).json({
        error: 'Developer Vault is locked due to repeated failures.',
        lockoutRemainingMs: lockEval.remainingMs,
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const challengeToken = safeStr(body.challengeToken, 200);
    const totpCode = safeStr(body.totpCode, 16);
    const recoveryCode = safeStr(body.recoveryCode, 32);

    const parts = challengeToken.split('.');
    if (parts.length !== 3) {
      res.status(401).json({ error: 'Invalid or expired 2FA session. Start login again.' });
      return;
    }
    const [challengeId, expStr, providedSig] = parts;
    const exp = Number(expStr);
    const expectedSig = crypto
      .createHmac('sha256', DEV_SESSION_SECRET)
      .update(`2fa.${challengeId}.${exp}`)
      .digest('hex');
    if (
      !Number.isFinite(exp) ||
      exp <= now ||
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig))
    ) {
      pendingDev2faChallenges.delete(challengeId);
      res.status(401).json({ error: '2FA challenge expired. Re-enter your master password.' });
      return;
    }

    const challenge = pendingDev2faChallenges.get(challengeId);
    if (!challenge || challenge.expiresAt <= now || challenge.uaHash !== hashUserAgent(req)) {
      pendingDev2faChallenges.delete(challengeId);
      res.status(401).json({ error: '2FA challenge invalid or bound to another device.' });
      return;
    }

    let verified = false;
    let methodLabel = 'TOTP Authenticator';

    if (recoveryCode.trim().length > 0) {
      verified = consumeRecoveryCode(recoveryCode);
      methodLabel = 'Single-Use Recovery Code';
    } else if (totpCode.trim().length > 0) {
      const check = verifyTotpCode(devTotpState.secretBase32, totpCode, {
        nowMs: now,
        lastAcceptedStep: devTotpState.lastAcceptedStep,
      });
      if (check.replayBlocked) {
        res.status(409).json({
          error: 'This 6-digit authenticator code was already used. Wait for the next 30-second code.',
        });
        return;
      }
      if (check.valid && check.matchedStep !== null) {
        devTotpState.lastAcceptedStep = check.matchedStep;
        verified = true;
      }
    }

    if (!verified) {
      challenge.attempts += 1;
      const failResult = recordExponentialAuthFailure(
        devFailedAttempts.get(ip),
        DEV_MAX_FAILED_ATTEMPTS,
        DEV_LOCKOUT_BASE_MS,
        now
      );
      devFailedAttempts.set(ip, failResult.nextState);
      if (challenge.attempts >= challenge.maxAttempts || failResult.justLocked) {
        pendingDev2faChallenges.delete(challengeId);
      }
      recordDevSecurityEvent('warning', '2FA', `Failed Developer Vault ${methodLabel} check`, ip);
      res.status(401).json({
        error: failResult.justLocked
          ? `Too many invalid 2FA attempts — vault locked for ${Math.round(failResult.lockoutDurationMs / 60000)} minutes.`
          : `Invalid ${methodLabel} (${Math.max(0, challenge.maxAttempts - challenge.attempts)} tries remaining).`,
        lockoutRemainingMs: failResult.justLocked ? failResult.lockoutDurationMs : 0,
      });
      return;
    }

    pendingDev2faChallenges.delete(challengeId);
    devFailedAttempts.delete(ip);
    const { token, expiresAt } = issueDevSession(req, true);
    recordDevSecurityEvent('info', '2FA', `Developer Vault unlocked via Master Password + ${methodLabel}`, ip);

    res.json({
      authenticated: true,
      token,
      expiresAt,
      method: methodLabel,
      recoveryCodesRemaining: devRecoveryCodeHashes.filter((c) => !c.used).length,
      configuredViaEnv: Boolean(getEnvDevPassword()),
    });
  });

  // 6c-3. Developer Vault 2FA Management (Enroll / Rotate TOTP & Recovery Codes)
  app.post('/api/dev/2fa/enroll', rateLimit(8, 'dev-2fa-mgr'), requireDeveloperAuth, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    if (!verifyDeveloperMasterPassword(currentPassword)) {
      res.status(401).json({ error: 'Current Master Password is required to enroll or rotate 2FA.' });
      return;
    }
    const secretBase32 = encodeBase32(crypto.randomBytes(20));
    devTotpState.pendingSecretBase32 = secretBase32;
    res.json({
      secretBase32,
      otpAuthUri: buildOtpAuthUri({
        issuer: 'HotelOS Developer Vault',
        accountName: 'owner@hotelos.vault',
        base32Secret: secretBase32,
      }),
    });
  });

  app.post('/api/dev/2fa/confirm', rateLimit(10, 'dev-2fa-mgr'), requireDeveloperAuth, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const code = safeStr(body.code, 16);
    const pendingSecret = devTotpState.pendingSecretBase32;
    if (!pendingSecret) {
      res.status(400).json({ error: 'No pending 2FA enrollment found. Generate a new authenticator key first.' });
      return;
    }
    const check = verifyTotpCode(pendingSecret, code);
    if (!check.valid || check.matchedStep === null) {
      res.status(401).json({ error: 'Invalid 6-digit authenticator code. Verify your device clock and try again.' });
      return;
    }
    const { plainCodes, hashes } = generateRecoveryCodesSet();
    devTotpState.secretBase32 = pendingSecret;
    devTotpState.pendingSecretBase32 = null;
    devTotpState.enabled = true;
    devTotpState.lastAcceptedStep = check.matchedStep;
    devTotpState.enrolledAt = new Date().toISOString();
    devRecoveryCodeHashes = hashes;
    recordDevSecurityEvent('info', '2FA', 'RFC 6238 TOTP 2FA confirmed & 8 fresh recovery codes issued', getClientIpKey(req));
    res.json({
      ok: true,
      twoFactorEnabled: true,
      recoveryCodes: plainCodes,
    });
  });

  app.post('/api/dev/2fa/regenerate-recovery', rateLimit(6, 'dev-2fa-mgr'), requireDeveloperAuth, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    if (!verifyDeveloperMasterPassword(currentPassword)) {
      res.status(401).json({ error: 'Current Master Password is required to regenerate recovery codes.' });
      return;
    }
    const { plainCodes, hashes } = generateRecoveryCodesSet();
    devRecoveryCodeHashes = hashes;
    recordDevSecurityEvent('warning', '2FA', 'All prior Developer recovery codes revoked and 8 fresh codes generated', getClientIpKey(req));
    res.json({ ok: true, recoveryCodes: plainCodes });
  });

  // 6c-4. Panic Kill-Switch: Instantly Revoke ALL Developer Vault Sessions
  app.post('/api/dev/revoke-all', rateLimit(10, 'dev-revoke'), requireDeveloperAuth, (req, res) => {
    const revokedCount = activeDevSessions.size;
    devSessionGeneration += 1;
    activeDevSessions.clear();
    pendingDev2faChallenges.clear();
    recordDevSecurityEvent(
      'critical',
      'SESSION',
      `Panic Kill-Switch triggered — ${revokedCount} Developer session(s) immediately invalidated (gen ${devSessionGeneration})`,
      getClientIpKey(req)
    );
    res.json({ ok: true, revokedCount, sessionGeneration: devSessionGeneration });
  });

  // 6c-5. Developer Vault Live Security Command Telemetry
  app.get('/api/dev/security/audit', requireDeveloperAuth, (_req, res) => {
    const now = Date.now();
    let lockedIpCount = 0;
    for (const st of devFailedAttempts.values()) {
      if (st.lockedUntilMs > now) lockedIpCount += 1;
    }
    let activeHotelCount = 0;
    for (const hs of activeHotelSessions.values()) {
      if (hs.expiresAt > now && hs.idleExpiresAt > now) activeHotelCount += 1;
    }
    res.json({
      twoFactorEnabled: devTotpState.enabled,
      twoFactorEnrolledAt: devTotpState.enrolledAt,
      recoveryCodesRemaining: devRecoveryCodeHashes.filter((c) => !c.used).length,
      activeDevSessionsCount: activeDevSessions.size,
      activeHotelSessionsCount: activeHotelCount,
      lockedIpCount,
      sessionGeneration: devSessionGeneration,
      scryptCostN: 32768,
      securityLog: devSecurityLog,
    });
  });

  // 6d. Logout & Immediate Server Token Revocation
  app.post('/api/dev/logout', (req, res) => {
    const session = verifyDevBearerToken(req.headers.authorization, req);
    if (session) {
      activeDevSessions.delete(session.tokenId);
      recordDevSecurityEvent('info', 'SESSION', 'Developer Vault session locked and token revoked', getClientIpKey(req));
    }
    res.json({ ok: true });
  });

  // 6e. Rotate Claimed Password (requires active Developer Bearer session + current password; invalidates all other sessions)
  app.post('/api/dev/change-password', rateLimit(8, 'dev-rotate'), requireDeveloperAuth, (req, res) => {
    if (getEnvDevPassword()) {
      res.status(409).json({
        error:
          'Master password is controlled by DEVELOPER_MASTER_PASSWORD in Settings > Secrets. Update it there to rotate.',
      });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!verifyDeveloperMasterPassword(currentPassword)) {
      res.status(401).json({ error: 'Current master password is incorrect.' });
      return;
    }
    const strengthErr = verifyDevPasswordStrength(newPassword, 'developer');
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }

    const saltHex = crypto.randomBytes(16).toString('hex');
    claimedDevCredential = {
      saltHex,
      hashHex: hashDevPassword(newPassword, saltHex),
      claimedAt: new Date().toISOString(),
    };
    // Rotate session generation to kick any stale sessions and issue a fresh token for the active caller
    devSessionGeneration += 1;
    activeDevSessions.clear();
    const { token, expiresAt } = issueDevSession(req, true);
    recordDevSecurityEvent('warning', 'CREDENTIAL', 'Developer Master Password rotated & all prior sessions invalidated', getClientIpKey(req));
    res.json({ ok: true, rotatedAt: claimedDevCredential.claimedAt, token, expiresAt });
  });

  // 6f. Protected Hotel & Banquet SaaS Tenant & Usage Registry CRUD
  const ALLOWED_KINDS = new Set(['Hotel Only', 'Banquet Only', 'Hotel + Banquet']);
  const ALLOWED_TIERS = new Set(['Starter', 'Growth', 'Enterprise', 'Chain']);
  const ALLOWED_STATUS = new Set(['Active', 'Trial', 'Past Due', 'Suspended']);
  const ALLOWED_CYCLES = new Set(['Monthly', 'Annual']);

  app.get('/api/dev/tenants', requireDeveloperAuth, (_req, res) => {
    res.json({ tenants: managedSaasTenants.map(serializeTenantSafe) });
  });

  app.post('/api/dev/tenants', rateLimit(30), requireDeveloperAuth, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const businessName = safeStr(body.businessName, 120);
    const ownerName = safeStr(body.ownerName, 80, 'Property Owner');
    const ownerEmail = safeStr(body.ownerEmail, 120, 'owner@hotel.in');
    const city = safeStr(body.city, 60, 'Kolkata');
    const propertyKind = ALLOWED_KINDS.has(String(body.propertyKind))
      ? (body.propertyKind as DevManagedTenant['propertyKind'])
      : 'Hotel + Banquet';
    const tier = ALLOWED_TIERS.has(String(body.tier))
      ? (body.tier as DevManagedTenant['tier'])
      : 'Growth';
    const billingCycle = ALLOWED_CYCLES.has(String(body.billingCycle))
      ? (body.billingCycle as DevManagedTenant['billingCycle'])
      : 'Monthly';
    const roomKeys = propertyKind === 'Banquet Only' ? 0 : Math.round(safeNum(body.roomKeys, 0, 1000, 30));
    const banquetHalls = propertyKind === 'Hotel Only' ? 0 : Math.round(safeNum(body.banquetHalls, 0, 40, 2));

    if (businessName.length < 2) {
      res.status(400).json({ error: 'Please enter a hotel or banquet buyer business name.' });
      return;
    }

    const seq = 100 + managedSaasTenants.length + 1;
    const today = new Date();
    const renewal = new Date(today);
    renewal.setFullYear(renewal.getFullYear() + 1);

    const newTenant: DevManagedTenant = {
      id: `saas-t-${Date.now()}`,
      licenseKey: `ERP-LIC-${today.getFullYear()}-${seq}`,
      businessName,
      ownerName,
      ownerEmail,
      city,
      propertyKind,
      roomKeys,
      banquetHalls,
      tier,
      billingCycle,
      status: 'Active',
      renewalDate: renewal.toISOString().slice(0, 10),
      createdAt: today.toISOString().slice(0, 10),
      usage: {
        activeStaff: Math.max(6, Math.round(roomKeys * 0.4 + banquetHalls * 3)),
        monthlyActiveUsers: Math.max(120, roomKeys * 18 + banquetHalls * 110),
        dbReads: Math.max(250_000, roomKeys * 65_000 + banquetHalls * 180_000),
        dbWrites: Math.max(80_000, roomKeys * 18_000 + banquetHalls * 45_000),
        storageMb: Math.max(650, roomKeys * 110 + banquetHalls * 450),
        bandwidthGb: Number(Math.max(4.5, roomKeys * 0.7 + banquetHalls * 3.2).toFixed(1)),
        aiCalls: Math.max(80, roomKeys * 10 + banquetHalls * 40),
      },
      modules: {
        pms: true,
        pos: true,
        banquet: propertyKind !== 'Hotel Only',
        channels: propertyKind !== 'Banquet Only',
        inventory: tier !== 'Starter',
        finance: true,
        aiCopilot: tier === 'Enterprise' || tier === 'Chain',
      },
    };

    // Assign requested ERP Model preset strictly (Front Office PMS always unlocked)
    const reqModelId = safeStr(body.erpModelId, 40, 'front_office_base');
    const assignedEnt = applyErpModelPresetToRecord(getOrCreateEntitlements(newTenant.id), reqModelId);
    newTenant.modules.pms = true;
    newTenant.modules.pos = Boolean(assignedEnt.entitlements.pos);
    newTenant.modules.banquet = Boolean(assignedEnt.entitlements.banquet);
    newTenant.modules.channels = Boolean(assignedEnt.entitlements.channels);
    newTenant.modules.inventory = Boolean(assignedEnt.entitlements.inventory);
    newTenant.modules.finance = Boolean(assignedEnt.entitlements.finance);
    newTenant.modules.aiCopilot = Boolean(assignedEnt.entitlements.ai_copilot);

    // Optional direct login ID & password assignment at hotel creation time (salted scrypt N=32768 hash)
    const initialPassword = typeof body.initialPassword === 'string' ? body.initialPassword : '';
    const assignedUsername = safeStr(body.adminUsername, 120, ownerEmail);
    if (initialPassword.trim().length > 0) {
      const hotelPwdErr = verifyDevPasswordStrength(initialPassword, 'hotel');
      if (hotelPwdErr) {
        res.status(400).json({ error: hotelPwdErr });
        return;
      }
      const pwdSalt = crypto.randomBytes(16).toString('hex');
      hotelAdminCredentials.set(newTenant.id, {
        adminUsername: assignedUsername,
        saltHex: pwdSalt,
        hashHex: hashDevPassword(initialPassword, pwdSalt),
        passwordUpdatedAt: new Date().toISOString(),
        otpVerifiedPhoneMasked: 'Developer Assigned',
      });
      recordDevSecurityEvent(
        'info',
        'CREDENTIAL',
        `Assigned scrypt hotel credential for ${businessName} (${newTenant.licenseKey})`,
        getClientIpKey(req)
      );
    }

    managedSaasTenants.unshift(newTenant);
    res.status(201).json({
      tenant: serializeTenantSafe(newTenant),
      entitlements: computeServerEntitlementSummary(newTenant.id),
    });
  });

  // 6f-2. Direct Developer Assignment of Hotel Login ID, Password & Assigned ERP Model
  app.post('/api/dev/tenants/:id/credentials', rateLimit(30), requireDeveloperAuth, (req, res) => {
    const id = safeStr(req.params.id, 80);
    const target = managedSaasTenants.find((t) => t.id === id);
    if (!target) {
      res.status(404).json({ error: 'Hotel property not found.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const adminUsername = safeStr(
      body.adminUsername,
      120,
      hotelAdminCredentials.get(target.id)?.adminUsername || target.ownerEmail
    );
    const password = typeof body.password === 'string' ? body.password : '';
    const erpModelId = safeStr(body.erpModelId, 40);

    if (password.length > 0) {
      const hotelPwdErr = verifyDevPasswordStrength(password, 'hotel');
      if (hotelPwdErr) {
        res.status(400).json({ error: hotelPwdErr });
        return;
      }
    }

    const existingCred = hotelAdminCredentials.get(target.id);
    if (password.length > 0) {
      const pwdSalt = crypto.randomBytes(16).toString('hex');
      hotelAdminCredentials.set(target.id, {
        adminUsername,
        saltHex: pwdSalt,
        hashHex: hashDevPassword(password, pwdSalt),
        passwordUpdatedAt: new Date().toISOString(),
        otpVerifiedPhoneMasked: 'Developer Assigned',
      });
      // Immediately revoke all prior sessions for this hotel when password changes
      const revoked = revokeAllHotelSessions(target.id);
      recordDevSecurityEvent(
        'warning',
        'CREDENTIAL',
        `Developer rotated password for ${target.businessName} & revoked ${revoked} active session(s)`,
        getClientIpKey(req)
      );
    } else if (existingCred && adminUsername) {
      existingCred.adminUsername = adminUsername;
      hotelAdminCredentials.set(target.id, existingCred);
    }

    if (erpModelId) {
      const rec = getOrCreateEntitlements(target.id);
      applyErpModelPresetToRecord(rec, erpModelId);
      target.modules.pms = true;
      target.modules.pos = Boolean(rec.entitlements.pos);
      target.modules.banquet = Boolean(rec.entitlements.banquet);
      target.modules.channels = Boolean(rec.entitlements.channels);
      target.modules.inventory = Boolean(rec.entitlements.inventory);
      target.modules.finance = Boolean(rec.entitlements.finance);
      target.modules.aiCopilot = Boolean(rec.entitlements.ai_copilot);
    }

    res.json({
      ok: true,
      tenant: serializeTenantSafe(target),
      entitlements: computeServerEntitlementSummary(target.id),
    });
  });

  // 6f-3. Developer Kill-Switch: Force-Revoke All Active Sessions for a Specific Hotel Property
  app.post('/api/dev/tenants/:id/revoke-sessions', rateLimit(20, 'dev-revoke'), requireDeveloperAuth, (req, res) => {
    const id = safeStr(req.params.id, 80);
    const target = managedSaasTenants.find((t) => t.id === id);
    if (!target) {
      res.status(404).json({ error: 'Hotel property not found.' });
      return;
    }
    const revokedCount = revokeAllHotelSessions(target.id);
    recordDevSecurityEvent(
      'critical',
      'SESSION',
      `Developer force-revoked ${revokedCount} active session(s) for ${target.businessName}`,
      getClientIpKey(req)
    );
    res.json({
      ok: true,
      hotelId: target.id,
      businessName: target.businessName,
      revokedCount,
      sessionGeneration: getHotelSessionGeneration(target.id),
    });
  });

  app.patch('/api/dev/tenants/:id', rateLimit(40), requireDeveloperAuth, (req, res) => {
    const id = safeStr(req.params.id, 80);
    const target = managedSaasTenants.find((t) => t.id === id);
    if (!target) {
      res.status(404).json({ error: 'Buyer tenant not found.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    if (body.tier && ALLOWED_TIERS.has(String(body.tier))) {
      target.tier = body.tier as DevManagedTenant['tier'];
    }
    if (body.status && ALLOWED_STATUS.has(String(body.status))) {
      target.status = body.status as DevManagedTenant['status'];
    }
    if (body.billingCycle && ALLOWED_CYCLES.has(String(body.billingCycle))) {
      target.billingCycle = body.billingCycle as DevManagedTenant['billingCycle'];
    }
    if (typeof body.renewalDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.renewalDate)) {
      target.renewalDate = body.renewalDate;
    }
    if (body.modules && typeof body.modules === 'object') {
      const m = body.modules as Record<string, unknown>;
      for (const key of ['pms', 'pos', 'banquet', 'channels', 'inventory', 'finance', 'aiCopilot'] as const) {
        if (typeof m[key] === 'boolean') {
          target.modules[key] = m[key];
        }
      }
    }
    if (body.usage && typeof body.usage === 'object') {
      const u = body.usage as Record<string, unknown>;
      if (u.monthlyActiveUsers !== undefined) {
        target.usage.monthlyActiveUsers = Math.round(safeNum(u.monthlyActiveUsers, 0, 5_000_000, target.usage.monthlyActiveUsers));
      }
      if (u.dbReads !== undefined) {
        target.usage.dbReads = Math.round(safeNum(u.dbReads, 0, 500_000_000, target.usage.dbReads));
      }
      if (u.dbWrites !== undefined) {
        target.usage.dbWrites = Math.round(safeNum(u.dbWrites, 0, 200_000_000, target.usage.dbWrites));
      }
      if (u.storageMb !== undefined) {
        target.usage.storageMb = Math.round(safeNum(u.storageMb, 0, 2_000_000, target.usage.storageMb));
      }
      if (u.bandwidthGb !== undefined) {
        target.usage.bandwidthGb = Number(safeNum(u.bandwidthGb, 0, 100_000, target.usage.bandwidthGb).toFixed(1));
      }
      if (u.aiCalls !== undefined) {
        target.usage.aiCalls = Math.round(safeNum(u.aiCalls, 0, 1_000_000, target.usage.aiCalls));
      }
    }

    res.json({ tenant: serializeTenantSafe(target) });
  });

  app.delete('/api/dev/tenants/:id', rateLimit(20), requireDeveloperAuth, (req, res) => {
    const id = safeStr(req.params.id, 80);
    const idx = managedSaasTenants.findIndex((t) => t.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Buyer tenant not found.' });
      return;
    }
    const [removed] = managedSaasTenants.splice(idx, 1);
    hotelPcDeploymentGrants.delete(removed.id);
    hotelEntitlementsStore.delete(removed.id);
    res.json({ deleted: true, id: removed.id });
  });

  // ---------------------------------------------------------------------------
  // 7. Hotel ID Auto-Login & Server-Verified Multi-Hotel Authentication
  //    Bridges Developer Mode hotel accounts (including SMS-OTP-reset passwords)
  //    with the main Hotel ERP Sign-In & Auto-Login flow.
  // ---------------------------------------------------------------------------
  let hotelAutoLoginEnabled = true;

  function maskAdminIdentifier(email: string): string {
    const at = email.indexOf('@');
    if (at <= 1) return '***';
    const local = email.slice(0, at);
    const domain = email.slice(at);
    return `${local.slice(0, 2)}***${domain}`;
  }

  function serializeHotelDirectoryEntry(t: DevManagedTenant, includeFullEmail = false) {
    const cred = hotelAdminCredentials.get(t.id);
    const ent = hotelEntitlementsStore.get(t.id);
    const rawUsername = cred?.adminUsername || t.ownerEmail;
    return {
      id: t.id,
      licenseKey: t.licenseKey,
      businessName: t.businessName,
      city: t.city,
      propertyKind: t.propertyKind,
      roomKeys: t.roomKeys,
      banquetHalls: t.banquetHalls,
      tier: t.tier,
      status: t.status,
      adminUsername: includeFullEmail ? rawUsername : maskAdminIdentifier(rawUsername),
      autoLoginAllowed: hotelAutoLoginEnabled && t.status !== 'Suspended',
      erpModelId: ent?.erpModelId || 'custom',
      erpModelLabel: ent?.erpModelLabel || 'Custom Assigned Model',
      hasPasswordAssigned: Boolean(cred),
    };
  }

  app.get('/api/hotel/directory', (req, res) => {
    const devSession = verifyDevBearerToken(req.headers.authorization, req);
    if (devSession) {
      res.json({
        scope: 'developer',
        autoLoginEnabled: hotelAutoLoginEnabled,
        hotels: managedSaasTenants.map((t) => serializeHotelDirectoryEntry(t, true)),
      });
      return;
    }

    // If caller holds a valid Hotel Bearer token, lock directory strictly to their authenticated property
    const hotelSession = verifyHotelBearerToken(req.headers.authorization, req);
    if (hotelSession) {
      const boundTenant = managedSaasTenants.find((t) => t.id === hotelSession.hotelId);
      res.json({
        scope: 'single_property',
        autoLoginEnabled: hotelAutoLoginEnabled,
        hotels: boundTenant ? [serializeHotelDirectoryEntry(boundTenant, true)] : [],
      });
      return;
    }

    // Strict Single-Property Tenant Isolation for pre-auth login screen (masked email, single property only)
    const requested = safeStr(req.query.hotelId, 120).toLowerCase();
    const activeHotels = managedSaasTenants.filter((t) => t.status !== 'Suspended');
    const matched = requested
      ? managedSaasTenants.find(
          (t) =>
            t.id.toLowerCase() === requested ||
            t.licenseKey.toLowerCase() === requested
        )
      : undefined;
    const singleProperty = matched || activeHotels[0] || managedSaasTenants[0] || null;

    res.json({
      scope: 'single_property',
      autoLoginEnabled: hotelAutoLoginEnabled,
      hotels: singleProperty ? [serializeHotelDirectoryEntry(singleProperty, false)] : [],
    });
  });

  app.post('/api/hotel/auto-login-policy', rateLimit(20, 'hotel-policy'), requireHotelOrDevAuth, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.enabled !== 'boolean') {
      res.status(400).json({ error: 'enabled (boolean) is required.' });
      return;
    }
    hotelAutoLoginEnabled = body.enabled;
    res.json({ ok: true, autoLoginEnabled: hotelAutoLoginEnabled });
  });

  app.post('/api/hotel/auto-login', rateLimit(40, 'hotel-autologin'), (req, res) => {
    if (!hotelAutoLoginEnabled) {
      res.status(403).json({
        error: 'Hotel ID auto-login is currently disabled. Sign in with password or PIN.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const requested = safeStr(body.hotelId, 120).toLowerCase();

    const activeHotels = managedSaasTenants.filter((t) => t.status !== 'Suspended');
    const target =
      (requested
        ? activeHotels.find(
            (t) =>
              t.id.toLowerCase() === requested ||
              t.licenseKey.toLowerCase() === requested ||
              (hotelAdminCredentials.get(t.id)?.adminUsername || t.ownerEmail).toLowerCase() ===
                requested
          )
        : undefined) || activeHotels[0];

    if (!target) {
      res.status(404).json({ error: 'No active hotel account is available for auto-login.' });
      return;
    }

    const entry = serializeHotelDirectoryEntry(target, true);
    const { hotelToken, expiresAt } = issueHotelSession(req, target.id, entry.adminUsername);
    res.json({
      authenticated: true,
      autoLogin: true,
      hotelToken,
      expiresAt,
      hotel: entry,
      ownerName: target.ownerName,
      modules: target.modules,
      entitlements: computeServerEntitlementSummary(target.id),
      issuedAt: Date.now(),
    });
  });

  const DUMMY_HOTEL_SALT = '0123456789abcdef0123456789abcdef';
  const DUMMY_HOTEL_HASH = hashDevPassword('FortressDummyConstantTime#2026', DUMMY_HOTEL_SALT);

  app.post('/api/hotel/login', rateLimit(20, 'hotel-login'), (req, res) => {
    const ip = getClientIpKey(req);
    const now = Date.now();
    const lockEval = evaluateExponentialLockout(hotelFailedAttempts.get(ip), DEV_MAX_FAILED_ATTEMPTS, now);
    if (lockEval.locked) {
      res.status(429).json({
        error: `Too many failed hotel sign-in attempts. Locked for ${Math.ceil(lockEval.remainingMs / 60000)} minute(s).`,
        lockoutRemainingMs: lockEval.remainingMs,
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const hotelId = safeStr(body.hotelId, 120).toLowerCase();
    const username = safeStr(body.username, 120).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!password) {
      res.status(400).json({ error: 'Password is required.' });
      return;
    }

    const target = managedSaasTenants.find((t) => {
      const cred = hotelAdminCredentials.get(t.id);
      const adminEmail = (cred?.adminUsername || t.ownerEmail).toLowerCase();
      if (hotelId && (t.id.toLowerCase() === hotelId || t.licenseKey.toLowerCase() === hotelId)) {
        return true;
      }
      if (
        username &&
        (adminEmail === username ||
          t.licenseKey.toLowerCase() === username ||
          t.id.toLowerCase() === username)
      ) {
        return true;
      }
      return false;
    });

    const storedCred = target ? hotelAdminCredentials.get(target.id) : undefined;
    // Constant-time scrypt execution even when hotelId/credential is missing to block account enumeration
    const saltToUse = storedCred ? storedCred.saltHex : DUMMY_HOTEL_SALT;
    const expectedHash = storedCred ? storedCred.hashHex : DUMMY_HOTEL_HASH;
    const candidateHex = hashDevPassword(password, saltToUse);
    const a = Buffer.from(candidateHex, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    const passwordValid =
      Boolean(target) &&
      Boolean(storedCred) &&
      target!.status !== 'Suspended' &&
      a.length === b.length &&
      crypto.timingSafeEqual(a, b);

    if (!passwordValid) {
      const failResult = recordExponentialAuthFailure(
        hotelFailedAttempts.get(ip),
        DEV_MAX_FAILED_ATTEMPTS,
        DEV_LOCKOUT_BASE_MS,
        now
      );
      hotelFailedAttempts.set(ip, failResult.nextState);
      if (failResult.justLocked) {
        recordDevSecurityEvent(
          'warning',
          'LOCKOUT',
          `Hotel login IP locked for ${Math.round(failResult.lockoutDurationMs / 60000)}m after repeated failures`,
          ip
        );
      }
      res.status(401).json({
        error: failResult.justLocked
          ? `Too many failed attempts — sign-in locked for ${Math.round(failResult.lockoutDurationMs / 60000)} minutes.`
          : 'Invalid Hotel ID or password.',
        lockoutRemainingMs: failResult.justLocked ? failResult.lockoutDurationMs : 0,
      });
      return;
    }

    hotelFailedAttempts.delete(ip);
    const entry = serializeHotelDirectoryEntry(target!, true);
    const { hotelToken, expiresAt } = issueHotelSession(req, target!.id, entry.adminUsername);

    res.json({
      authenticated: true,
      hotelToken,
      expiresAt,
      hotel: entry,
      ownerName: target!.ownerName,
      modules: target!.modules,
      entitlements: computeServerEntitlementSummary(target!.id),
      issuedAt: Date.now(),
    });
  });

  app.post('/api/hotel/logout', (req, res) => {
    const hotelSession = verifyHotelBearerToken(req.headers.authorization, req);
    if (hotelSession) {
      activeHotelSessions.delete(hotelSession.tokenId);
    }
    res.json({ ok: true });
  });

  app.post('/api/hotel/revoke-all-sessions', rateLimit(10, 'hotel-revoke'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const targetHotelId =
      auth.role === 'hotel'
        ? auth.hotelId!
        : safeStr((req.body as Record<string, unknown>)?.hotelId, 80);
    if (!targetHotelId) {
      res.status(400).json({ error: 'hotelId is required.' });
      return;
    }
    const revokedCount = revokeAllHotelSessions(targetHotelId);
    res.json({ ok: true, hotelId: targetHotelId, revokedCount });
  });

  // 7e. Per-Hotel Customizable Dashboard Layout (Strict Single-Hotel Isolation)
  const hotelDashboardLayouts = new Map<string, HotelDashboardConfig>();

  app.get('/api/hotel/dashboard-layout', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const requestedHotelId =
      auth.role === 'hotel'
        ? auth.hotelId!
        : safeStr(req.query.hotelId, 80, 'saas-t-101');
    const tenant = managedSaasTenants.find((t) => t.id === requestedHotelId);
    const saved = hotelDashboardLayouts.get(requestedHotelId);
    const layout = saved
      ? sanitizeDashboardConfig(saved, tenant?.propertyKind)
      : createDefaultDashboardConfig(tenant?.propertyKind);
    res.json({
      hotelId: requestedHotelId,
      customized: Boolean(saved),
      layout,
    });
  });

  app.put('/api/hotel/dashboard-layout', rateLimit(40, 'hotel-dashboard'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const targetHotelId =
      auth.role === 'hotel'
        ? auth.hotelId!
        : safeStr(body.hotelId, 80, 'saas-t-101');
    const tenant = managedSaasTenants.find((t) => t.id === targetHotelId);
    const sanitized = sanitizeDashboardConfig(body.layout ?? body, tenant?.propertyKind);
    hotelDashboardLayouts.set(targetHotelId, sanitized);
    res.json({
      ok: true,
      hotelId: targetHotelId,
      layout: sanitized,
    });
  });

  // ---------------------------------------------------------------------------
  // 8. Per-Client Feature Lock/Unlock Entitlement Matrix & Developer ERP Models
  //    Front Office PMS (`rooms`) is ALWAYS unlocked unconditionally.
  //    Every other module/feature is strictly controlled by Developer assignment.
  // ---------------------------------------------------------------------------
  const SERVER_FEATURE_PRICES: Record<string, { monthly: number; oneTime: number; label: string }> = {
    rooms: { monthly: 0, oneTime: 0, label: 'Front Office PMS & Room Tape Chart (Always Included)' },
    housekeeping: { monthly: 999, oneTime: 9999, label: 'Housekeeping & MEP Maintenance' },
    channels: { monthly: 1999, oneTime: 19999, label: 'Channel Manager & Dynamic OTA Yield' },
    pos: { monthly: 1999, oneTime: 19999, label: 'Restaurant POS, Menu Manager & Live KDS' },
    concierge: { monthly: 1299, oneTime: 12999, label: 'In-Room QR Concierge & Room Service' },
    banquet: { monthly: 2499, oneTime: 24999, label: 'Banquet, Wedding & BEO Event Engine' },
    crm: { monthly: 1499, oneTime: 14999, label: 'Guest CRM, Corporate B2B & AR Aging' },
    finance: { monthly: 1999, oneTime: 19999, label: 'Night Audit, GST e-Invoice & TallyPrime' },
    inventory: { monthly: 1299, oneTime: 12999, label: 'Stores, Purchase Orders, GRN & Recipe BOM' },
    whatsapp: { monthly: 999, oneTime: 9999, label: 'WhatsApp Desk & Guest Alert Dispatch' },
    chain_crs: { monthly: 3499, oneTime: 34999, label: 'Multi-Property Chain Dashboard & CRS' },
    payment_gateway: { monthly: 1499, oneTime: 14999, label: 'Payment Gateway & Auto-Reconciliation' },
    staff_id_payroll: { monthly: 1499, oneTime: 14999, label: 'IDS Next Staff ID Scanner, Badges & Payroll' },
    loyalty_lifecycle: { monthly: 1299, oneTime: 12999, label: 'Guest Lifecycle Automation & Loyalty CRM' },
    hardware_bridge: { monthly: 1999, oneTime: 19999, label: 'Hardware Bridge (RFID Locks, EPABX & Barcode)' },
    ai_copilot: { monthly: 2499, oneTime: 24999, label: 'AI Executive Copilot & Review Responder' },
  };
  const ALL_FEATURE_KEYS = Object.keys(SERVER_FEATURE_PRICES);

  const SERVER_ERP_MODEL_PRESETS: Record<string, { label: string; features: string[] }> = {
    front_office_base: {
      label: 'Front Office PMS Base',
      features: ['rooms'],
    },
    hotel_core: {
      label: 'Hotel Core Operations',
      features: ['rooms', 'housekeeping', 'pos', 'finance', 'inventory'],
    },
    banquet_suite: {
      label: 'Banquet & Wedding Model',
      features: ['rooms', 'banquet', 'pos', 'payment_gateway', 'whatsapp'],
    },
    resort_pro: {
      label: 'Resort & OTA Pro Model',
      features: [
        'rooms',
        'housekeeping',
        'channels',
        'pos',
        'concierge',
        'crm',
        'finance',
        'inventory',
        'whatsapp',
        'loyalty_lifecycle',
      ],
    },
    enterprise_full: {
      label: 'Enterprise Chain Suite (All 16)',
      features: [...ALL_FEATURE_KEYS],
    },
  };

  interface HotelEntitlementRecord {
    erpModelId: string;
    erpModelLabel: string;
    subscriptionTierId: ErpSubscriptionTierId;
    billingCycle: SubscriptionBillingCycle;
    developerAssignedOnly: boolean;
    entitlements: Record<string, boolean>;
    customMonthlyPrices: Record<string, number>;
    autoRenew: boolean;
    graceDaysRemaining: number;
    enforceStrictLock: boolean;
    updatedAt: string;
  }

  function makeLockedEntitlementMap(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const k of ALL_FEATURE_KEYS) out[k] = k === 'rooms';
    return out;
  }

  function applyErpModelPresetToRecord(
    rec: HotelEntitlementRecord,
    modelId: string
  ): HotelEntitlementRecord {
    const preset = SERVER_ERP_MODEL_PRESETS[modelId];
    if (preset) {
      const nextMap = makeLockedEntitlementMap();
      for (const k of preset.features) {
        if (ALL_FEATURE_KEYS.includes(k)) nextMap[k] = true;
      }
      nextMap.rooms = true; // Front Office PMS always unlocked
      rec.entitlements = nextMap;
      rec.erpModelId = modelId;
      rec.erpModelLabel = preset.label;
    } else {
      rec.entitlements.rooms = true;
      rec.erpModelId = 'custom';
      rec.erpModelLabel = 'Custom Assigned Model';
    }
    rec.updatedAt = new Date().toISOString();
    return rec;
  }

  const hotelEntitlementsStore = new Map<string, HotelEntitlementRecord>();

  // Seed EVERY hotel with Front Office PMS unlocked + its assigned 3-tier subscription allowance.
  for (const tenant of managedSaasTenants) {
    const initialTierId = normalizeSubscriptionTier(tenant.tier);
    hotelEntitlementsStore.set(tenant.id, {
      erpModelId: 'front_office_base',
      erpModelLabel: `${formatTierDisplayName(initialTierId)} Plan · Front Office PMS`,
      subscriptionTierId: initialTierId,
      billingCycle: 'monthly',
      developerAssignedOnly: false,
      entitlements: makeLockedEntitlementMap(),
      customMonthlyPrices: {},
      autoRenew: tenant.status !== 'Past Due' && tenant.status !== 'Suspended',
      graceDaysRemaining: tenant.status === 'Past Due' ? 0 : 14,
      enforceStrictLock: true,
      updatedAt: new Date().toISOString(),
    });
  }

  function getOrCreateEntitlements(hotelId: string): HotelEntitlementRecord {
    const existing = hotelEntitlementsStore.get(hotelId);
    if (existing) {
      existing.entitlements.rooms = true; // Guarantee invariant
      return existing;
    }
    const fresh: HotelEntitlementRecord = {
      erpModelId: 'front_office_base',
      erpModelLabel: 'Starter Plan · Front Office PMS',
      subscriptionTierId: 'starter',
      billingCycle: 'monthly',
      developerAssignedOnly: false,
      entitlements: makeLockedEntitlementMap(),
      customMonthlyPrices: {},
      autoRenew: true,
      graceDaysRemaining: 7,
      enforceStrictLock: true,
      updatedAt: new Date().toISOString(),
    };
    hotelEntitlementsStore.set(hotelId, fresh);
    return fresh;
  }

  function computeServerEntitlementSummary(hotelId: string) {
    const tenant = managedSaasTenants.find((t) => t.id === hotelId || t.licenseKey === hotelId);
    const resolvedId = tenant?.id || hotelId || 'saas-t-101';
    const rec = getOrCreateEntitlements(resolvedId);
    rec.entitlements.rooms = true; // Always unlocked
    const tierSpec = getTierSpec(rec.subscriptionTierId);
    let unlockedCount = 0;
    let selectedSelectableCount = 0;
    for (const key of ALL_FEATURE_KEYS) {
      if (rec.entitlements[key]) {
        unlockedCount += 1;
        if (key !== 'rooms') selectedSelectableCount += 1;
      }
    }
    const maxSelectableServices = tierSpec.maxSelectableServices;
    const remainingServiceSlots = tierSpec.allServicesIncluded
      ? 0
      : Math.max(0, maxSelectableServices - selectedSelectableCount);
    return {
      hotelId: resolvedId,
      licenseKey: tenant?.licenseKey || 'ERP-LIC-LOCAL',
      businessName: tenant?.businessName || 'Active Hotel Property',
      subscriptionStatus: tenant?.status || 'Active',
      tier: formatTierDisplayName(rec.subscriptionTierId),
      subscriptionTierId: rec.subscriptionTierId,
      billingCycle: rec.billingCycle,
      maxSelectableServices,
      selectedSelectableCount,
      remainingServiceSlots,
      renewalDate: tenant?.renewalDate || '2027-01-01',
      erpModelId: rec.erpModelId,
      erpModelLabel: rec.erpModelLabel,
      developerAssignedOnly: rec.developerAssignedOnly,
      entitlements: rec.entitlements,
      customMonthlyPrices: rec.customMonthlyPrices,
      autoRenew: rec.autoRenew,
      graceDaysRemaining: rec.graceDaysRemaining,
      enforceStrictLock: rec.enforceStrictLock,
      unlockedCount,
      totalFeatures: ALL_FEATURE_KEYS.length,
      monthlyTotalInr: tierSpec.monthlyPriceInr,
      annualTotalInr: tierSpec.annualTotalInr,
      pcDeployment: serializePcGrantSafe(getOrCreatePcGrant(resolvedId), true),
      updatedAt: rec.updatedAt,
    };
  }

  app.get('/api/entitlements/:hotelId', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const requestedParam = safeStr(req.params.hotelId, 80, auth.hotelId || 'saas-t-101');
    const matchedTenant = managedSaasTenants.find(
      (t) => t.id === requestedParam || t.licenseKey === requestedParam
    );
    const resolvedId = matchedTenant?.id || requestedParam;

    if (auth.role === 'hotel' && resolvedId !== auth.hotelId) {
      recordDevSecurityEvent(
        'critical',
        'HOTEL_ISOLATION',
        `Blocked cross-hotel entitlement read: ${auth.hotelId} tried to access ${resolvedId}`,
        getClientIpKey(req)
      );
      res.status(403).json({
        error: 'Property isolation enforced: You can only access entitlements for your own hotel.',
      });
      return;
    }

    res.json(computeServerEntitlementSummary(resolvedId));
  });

  // 8b. Hotel Self-Service: Pick Services Allowed by Active 3-Tier Subscription Plan
  app.put('/api/subscription/select-services', rateLimit(40, 'sub-services'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const targetHotelId =
      auth.role === 'hotel'
        ? auth.hotelId!
        : safeStr(body.hotelId, 80, 'saas-t-101');
    const tenant = managedSaasTenants.find((t) => t.id === targetHotelId);
    if (!tenant) {
      res.status(404).json({ error: 'Hotel property not found.' });
      return;
    }
    if (tenant.status === 'Suspended' && auth.role !== 'developer') {
      res.status(403).json({ error: 'Subscription is currently suspended. Renew plan to modify active services.' });
      return;
    }
    const rec = getOrCreateEntitlements(tenant.id);
    const requestedServices = Array.isArray(body.selectedServices)
      ? body.selectedServices.map((s) => String(s))
      : [];

    const check = validateServiceSelectionForTier(rec.subscriptionTierId, requestedServices);
    if (!check.valid) {
      res.status(400).json({
        error: check.error || 'Selected services exceed your current subscription tier allowance.',
        maxSelectableServices: check.maxSelectableServices,
        recommendedTierId: check.recommendedTierId,
      });
      return;
    }

    const nextMap = buildEntitlementMapFromSelection(
      rec.subscriptionTierId,
      check.selectedSelectableKeys
    );
    rec.entitlements = { ...nextMap };
    const tierSpec = getTierSpec(rec.subscriptionTierId);
    const totalActive = Object.values(rec.entitlements).filter(Boolean).length;
    rec.erpModelId = tierSpec.allServicesIncluded ? 'enterprise_full' : 'custom';
    rec.erpModelLabel = `${tierSpec.name} Plan · ${totalActive} Active Services`;
    rec.updatedAt = new Date().toISOString();

    recordDevSecurityEvent(
      'info',
      'AUTH',
      `${tenant.businessName} updated ${tierSpec.name} services (${check.selectedSelectableCount}/${check.maxSelectableServices} slots)`,
      getClientIpKey(req)
    );

    res.json({
      ok: true,
      entitlements: computeServerEntitlementSummary(tenant.id),
    });
  });

  // 8c. Hotel Self-Service: Switch / Upgrade Across 3-Tier ERP Subscription Plans
  app.post('/api/subscription/change-tier', rateLimit(20, 'sub-tier'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const targetHotelId =
      auth.role === 'hotel'
        ? auth.hotelId!
        : safeStr(body.hotelId, 80, 'saas-t-101');
    const tenant = managedSaasTenants.find((t) => t.id === targetHotelId);
    if (!tenant) {
      res.status(404).json({ error: 'Hotel property not found.' });
      return;
    }

    const tierId = normalizeSubscriptionTier(String(body.tierId || 'starter'));
    const billingCycle: SubscriptionBillingCycle =
      body.billingCycle === 'annual' ? 'annual' : 'monthly';
    const rec = getOrCreateEntitlements(tenant.id);
    const tierSpec = getTierSpec(tierId);
    const pricing = computeTierPricingBreakdown(tierId, billingCycle);

    // Preserve currently active services (or apply explicitly requested ones) within new tier cap
    const currentlyPicked = ALL_FEATURE_KEYS.filter(
      (k) => k !== 'rooms' && Boolean(rec.entitlements[k])
    );
    const incomingRequested = Array.isArray(body.selectedServices)
      ? body.selectedServices.map((s) => String(s))
      : currentlyPicked;

    const validSet = new Set(ALL_FEATURE_KEYS.filter((k) => k !== 'rooms'));
    const trimmedSelected = incomingRequested
      .filter((k, idx, arr) => validSet.has(k) && arr.indexOf(k) === idx)
      .slice(0, tierSpec.maxSelectableServices);

    rec.subscriptionTierId = tierId;
    rec.billingCycle = billingCycle;
    rec.entitlements = {
      ...buildEntitlementMapFromSelection(tierId, trimmedSelected as never[]),
    };
    const totalActive = Object.values(rec.entitlements).filter(Boolean).length;
    rec.erpModelId = tierSpec.allServicesIncluded ? 'enterprise_full' : `tier_${tierId}`;
    rec.erpModelLabel = tierSpec.allServicesIncluded
      ? 'Enterprise Plan · All 16 Services'
      : `${tierSpec.name} Plan · ${totalActive} Active Services`;
    rec.updatedAt = new Date().toISOString();
    tenant.tier = formatTierDisplayName(tierId);
    if (tenant.status === 'Suspended' || tenant.status === 'Past Due') {
      tenant.status = 'Active';
    }

    const receiptRef = `SUB-${tierId.toUpperCase().slice(0, 3)}-${Date.now().toString(36).toUpperCase()}`;
    recordDevSecurityEvent(
      'info',
      'AUTH',
      `${tenant.businessName} activated ${tierSpec.name} (${billingCycle}) · ${receiptRef}`,
      getClientIpKey(req)
    );

    res.json({
      ok: true,
      receiptRef,
      billing: pricing,
      entitlements: computeServerEntitlementSummary(tenant.id),
    });
  });

  app.patch('/api/dev/tenants/:id/entitlements', rateLimit(60), requireDeveloperAuth, (req, res) => {
    const id = safeStr(req.params.id, 80);
    const tenant = managedSaasTenants.find((t) => t.id === id);
    if (!tenant) {
      res.status(404).json({ error: 'Hotel tenant not found.' });
      return;
    }
    const rec = getOrCreateEntitlements(tenant.id);
    const body = (req.body || {}) as Record<string, unknown>;

    if (typeof body.erpModelId === 'string' && SERVER_ERP_MODEL_PRESETS[body.erpModelId]) {
      applyErpModelPresetToRecord(rec, body.erpModelId);
    }

    if (body.action === 'lock_all') {
      rec.entitlements = makeLockedEntitlementMap(); // Keeps rooms: true always
      rec.erpModelId = 'front_office_base';
      rec.erpModelLabel = SERVER_ERP_MODEL_PRESETS.front_office_base.label;
    } else if (body.action === 'unlock_all') {
      for (const k of ALL_FEATURE_KEYS) rec.entitlements[k] = true;
      rec.erpModelId = 'enterprise_full';
      rec.erpModelLabel = SERVER_ERP_MODEL_PRESETS.enterprise_full.label;
    }

    if (body.entitlements && typeof body.entitlements === 'object') {
      const incoming = body.entitlements as Record<string, unknown>;
      let mutatedCustom = false;
      for (const k of ALL_FEATURE_KEYS) {
        if (k === 'rooms') {
          rec.entitlements.rooms = true;
          continue;
        }
        if (typeof incoming[k] === 'boolean') {
          rec.entitlements[k] = incoming[k];
          mutatedCustom = true;
        }
      }
      if (mutatedCustom && !body.erpModelId) {
        const openCount = ALL_FEATURE_KEYS.filter((k) => k === 'rooms' || Boolean(rec.entitlements[k])).length;
        if (openCount <= 1) {
          rec.erpModelId = 'front_office_base';
          rec.erpModelLabel = 'Front Office PMS Base';
        } else if (openCount >= ALL_FEATURE_KEYS.length) {
          rec.erpModelId = 'enterprise_chain';
          rec.erpModelLabel = 'Enterprise Chain Suite';
        } else {
          rec.erpModelId = 'custom';
          rec.erpModelLabel = 'Custom Assigned Model';
        }
      }
    }
    if (body.customMonthlyPrices && typeof body.customMonthlyPrices === 'object') {
      const prices = body.customMonthlyPrices as Record<string, unknown>;
      for (const k of ALL_FEATURE_KEYS) {
        if (k === 'rooms') continue;
        if (prices[k] !== undefined) {
          rec.customMonthlyPrices[k] = Math.round(safeNum(prices[k], 99, 250_000, SERVER_FEATURE_PRICES[k].monthly));
        }
      }
    }
    if (typeof body.autoRenew === 'boolean') rec.autoRenew = body.autoRenew;
    if (typeof body.enforceStrictLock === 'boolean') rec.enforceStrictLock = body.enforceStrictLock;
    if (typeof body.developerAssignedOnly === 'boolean') {
      rec.developerAssignedOnly = body.developerAssignedOnly;
    }

    // Guarantee Front Office PMS is always unlocked
    rec.entitlements.rooms = true;
    rec.updatedAt = new Date().toISOString();

    // Sync legacy coarse module flags on tenant object too
    tenant.modules.pms = true;
    tenant.modules.pos = Boolean(rec.entitlements.pos);
    tenant.modules.banquet = Boolean(rec.entitlements.banquet);
    tenant.modules.channels = Boolean(rec.entitlements.channels);
    tenant.modules.inventory = Boolean(rec.entitlements.inventory);
    tenant.modules.finance = Boolean(rec.entitlements.finance);
    tenant.modules.aiCopilot = Boolean(rec.entitlements.ai_copilot);

    res.json(computeServerEntitlementSummary(tenant.id));
  });

  // ---------------------------------------------------------------------------
  // 9. Payment Gateway & Auto-Reconciliation (Razorpay / Cashfree / Stripe)
  //    Supports Room Advances, Banquet Milestones, POS Bills & Module Unlocks.
  // ---------------------------------------------------------------------------
  interface ServerPaymentOrder {
    orderId: string;
    gateway: 'Razorpay' | 'Cashfree' | 'Stripe';
    mode: 'live' | 'sandbox';
    purpose: 'module_unlock' | 'room_advance' | 'banquet_milestone' | 'pos_bill' | 'saas_renewal' | 'subscription_tier';
    hotelId: string;
    featureKey?: string;
    planTierId?: ErpSubscriptionTierId;
    billingCycle?: 'monthly' | 'one_time' | 'annual';
    referenceLabel: string;
    customerName: string;
    customerPhone: string;
    amountInr: number;
    status: 'created' | 'paid' | 'refunded';
    paymentId?: string;
    verificationToken?: string;
    reconciledToFolio: boolean;
    paymentLinkUrl: string;
    createdAt: string;
    paidAt?: string;
    refundedAt?: string;
  }

  function signPaymentOrderNonce(order: Pick<ServerPaymentOrder, 'orderId' | 'hotelId' | 'amountInr' | 'purpose' | 'featureKey'>): string {
    return crypto
      .createHmac('sha256', PAYMENT_NONCE_SECRET)
      .update(`${order.orderId}|${order.hotelId}|${order.amountInr}|${order.purpose}|${order.featureKey || ''}`)
      .digest('hex');
  }

  function serializePaymentOrderSafe(order: ServerPaymentOrder, includeVerificationToken = false) {
    if (includeVerificationToken) return order;
    const { verificationToken: _hidden, ...rest } = order;
    return rest;
  }

  const paymentOrdersLedger: ServerPaymentOrder[] = [
    {
      orderId: 'ord_live_2026_901',
      gateway: 'Razorpay',
      mode: process.env.RAZORPAY_KEY_ID ? 'live' : 'sandbox',
      purpose: 'room_advance',
      hotelId: 'saas-t-101',
      referenceLabel: 'Room 201 · Dr. Anirban Debbarma',
      customerName: 'Dr. Anirban Debbarma',
      customerPhone: '+91 98301 55412',
      amountInr: 12000,
      status: 'paid',
      paymentId: 'pay_Rzp901AutoRec',
      reconciledToFolio: true,
      paymentLinkUrl: 'https://rzp.io/i/hotelos-901',
      createdAt: new Date(Date.now() - 3600_000 * 5).toISOString(),
      paidAt: new Date(Date.now() - 3600_000 * 4.8).toISOString(),
    },
    {
      orderId: 'ord_live_2026_902',
      gateway: 'Cashfree',
      mode: process.env.CASHFREE_APP_ID ? 'live' : 'sandbox',
      purpose: 'banquet_milestone',
      hotelId: 'saas-t-101',
      referenceLabel: 'Banquet Milestone 2 · Sen-Chatterjee Wedding',
      customerName: 'Pradeep Sen',
      customerPhone: '+91 98311 44019',
      amountInr: 150000,
      status: 'paid',
      paymentId: 'cf_pay_882104',
      reconciledToFolio: true,
      paymentLinkUrl: 'https://payments.cashfree.com/links/hotelos-902',
      createdAt: new Date(Date.now() - 3600_000 * 2).toISOString(),
      paidAt: new Date(Date.now() - 3600_000 * 1.9).toISOString(),
    },
  ];

  const ALLOWED_GATEWAYS = new Set(['Razorpay', 'Cashfree', 'Stripe']);
  const ALLOWED_PURPOSES = new Set([
    'module_unlock',
    'room_advance',
    'banquet_milestone',
    'pos_bill',
    'saas_renewal',
    'subscription_tier',
  ]);

  app.get('/api/payments/orders', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const requestedHotelId = safeStr(req.query.hotelId, 80);
    const effectiveHotelId = auth.role === 'hotel' ? auth.hotelId! : requestedHotelId;
    const items = effectiveHotelId
      ? paymentOrdersLedger.filter((o) => o.hotelId === effectiveHotelId)
      : paymentOrdersLedger;
    res.json({
      gatewaysConfigured: {
        razorpay: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        cashfree: Boolean(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY),
        stripe: Boolean(process.env.STRIPE_SECRET_KEY),
      },
      orders: items.map((o) => serializePaymentOrderSafe(o, false)),
    });
  });

  app.post('/api/payments/create-order', rateLimit(35, 'payments'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const gateway = ALLOWED_GATEWAYS.has(String(body.gateway))
      ? (body.gateway as ServerPaymentOrder['gateway'])
      : 'Razorpay';
    const purpose = ALLOWED_PURPOSES.has(String(body.purpose))
      ? (body.purpose as ServerPaymentOrder['purpose'])
      : 'room_advance';
    // Enforce server-bound hotelId for hotel sessions (prevents cross-hotel order injection)
    const hotelId =
      auth.role === 'hotel' ? auth.hotelId! : safeStr(body.hotelId, 80, 'saas-t-101');
    const featureKey = safeStr(body.featureKey, 60);
    const planTierId = body.planTierId
      ? normalizeSubscriptionTier(String(body.planTierId))
      : undefined;
    const billingCycle =
      body.billingCycle === 'one_time'
        ? 'one_time'
        : body.billingCycle === 'annual'
          ? 'annual'
          : 'monthly';
    const customerName = safeStr(body.customerName, 100, 'Hotel Client');
    const customerPhone = safeStr(body.customerPhone, 30, '+91 98300 00000');

    let amountInr = Math.round(safeNum(body.amountInr, 1, 50_000_000, 0));
    let referenceLabel = safeStr(body.referenceLabel, 140, 'Hotel ERP Settlement');

    // Authoritative server-side price lookup for module unlocks (prevents client price tampering)
    if (purpose === 'module_unlock') {
      const spec = SERVER_FEATURE_PRICES[featureKey];
      if (!spec) {
        res.status(400).json({ error: 'Select a valid ERP module to unlock.' });
        return;
      }
      const entRec = getOrCreateEntitlements(hotelId);
      amountInr =
        billingCycle === 'one_time'
          ? spec.oneTime
          : entRec.customMonthlyPrices[featureKey] ?? spec.monthly;
      referenceLabel = `Unlock ${spec.label} (${billingCycle === 'one_time' ? 'Perpetual' : 'Monthly'})`;
    } else if (purpose === 'subscription_tier' && planTierId) {
      const subCycle: SubscriptionBillingCycle = billingCycle === 'annual' ? 'annual' : 'monthly';
      const pricing = computeTierPricingBreakdown(planTierId, subCycle);
      amountInr = pricing.totalPayableInr;
      referenceLabel = `${formatTierDisplayName(planTierId)} Plan (${subCycle === 'annual' ? 'Annual' : 'Monthly'} incl. 18% GST)`;
    }

    if (amountInr <= 0) {
      res.status(400).json({ error: 'Enter a valid payment amount in INR.' });
      return;
    }

    const orderId = `ord_${gateway.toLowerCase().slice(0, 3)}_${Date.now()}_${crypto.randomInt(100, 999)}`;
    const liveConfigured =
      (gateway === 'Razorpay' && Boolean(process.env.RAZORPAY_KEY_ID)) ||
      (gateway === 'Cashfree' && Boolean(process.env.CASHFREE_APP_ID)) ||
      (gateway === 'Stripe' && Boolean(process.env.STRIPE_SECRET_KEY));

    const order: ServerPaymentOrder = {
      orderId,
      gateway,
      mode: liveConfigured ? 'live' : 'sandbox',
      purpose,
      hotelId,
      featureKey: purpose === 'module_unlock' ? featureKey : undefined,
      planTierId: purpose === 'subscription_tier' ? planTierId : undefined,
      billingCycle,
      referenceLabel,
      customerName,
      customerPhone,
      amountInr,
      status: 'created',
      reconciledToFolio: false,
      paymentLinkUrl: `https://pay.hotelos.app/${orderId}`,
      createdAt: new Date().toISOString(),
    };
    order.verificationToken = signPaymentOrderNonce(order);

    paymentOrdersLedger.unshift(order);
    if (paymentOrdersLedger.length > 60) paymentOrdersLedger.pop();

    const checkout = buildGatewayCheckoutSummary({
      orderId,
      gateway,
      amountInr,
      applyGst18: false,
      payeeName: managedSaasTenants.find((t) => t.id === hotelId)?.businessName || 'HotelOS Enterprise',
      note: referenceLabel,
    });

    res.status(201).json({ order: serializePaymentOrderSafe(order, true), checkout });
  });

  app.post('/api/payments/verify-reconcile', rateLimit(35, 'payments'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const orderId = safeStr(body.orderId, 80);
    const providedToken = safeStr(body.verificationToken, 128);
    const order = paymentOrdersLedger.find((o) => o.orderId === orderId);
    if (!order) {
      res.status(404).json({ error: 'Payment order not found.' });
      return;
    }
    if (auth.role === 'hotel' && order.hotelId !== auth.hotelId) {
      recordDevSecurityEvent(
        'critical',
        'HOTEL_ISOLATION',
        `Blocked cross-hotel payment verify attempt by ${auth.hotelId} on order ${orderId}`,
        getClientIpKey(req)
      );
      res.status(403).json({ error: 'Forbidden: Payment order belongs to another hotel property.' });
      return;
    }
    if (order.status === 'refunded') {
      res.status(409).json({ error: 'Cannot settle a refunded payment order.' });
      return;
    }

    // Cryptographic HMAC nonce check prevents forged or unauthorized order reconciliation
    const expectedNonce = signPaymentOrderNonce(order);
    if (
      auth.role !== 'developer' &&
      (!providedToken ||
        providedToken.length !== expectedNonce.length ||
        !crypto.timingSafeEqual(Buffer.from(providedToken), Buffer.from(expectedNonce)))
    ) {
      res.status(403).json({ error: 'Cryptographic payment verification token is missing or invalid.' });
      return;
    }

    order.status = 'paid';
    order.paymentId =
      safeStr(body.paymentId, 80) ||
      `pay_${order.gateway.toLowerCase().slice(0, 3)}_${crypto.randomBytes(6).toString('hex')}`;
    order.paidAt = new Date().toISOString();
    order.reconciledToFolio = true;

    let updatedEntitlements = null;
    if (order.purpose === 'module_unlock' && order.featureKey && SERVER_FEATURE_PRICES[order.featureKey]) {
      const rec = getOrCreateEntitlements(order.hotelId);
      rec.entitlements[order.featureKey] = true;
      rec.updatedAt = order.paidAt;
      updatedEntitlements = computeServerEntitlementSummary(order.hotelId);
    }

    res.json({
      ok: true,
      order: serializePaymentOrderSafe(order, false),
      entitlements: updatedEntitlements,
    });
  });

  app.post('/api/payments/refund', rateLimit(20, 'payments'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const orderId = safeStr(body.orderId, 80);
    const order = paymentOrdersLedger.find((o) => o.orderId === orderId);
    if (!order || order.status !== 'paid') {
      res.status(400).json({ error: 'Only paid orders can be refunded.' });
      return;
    }
    if (auth.role === 'hotel' && order.hotelId !== auth.hotelId) {
      res.status(403).json({ error: 'Forbidden: Cannot refund another hotel property order.' });
      return;
    }
    order.status = 'refunded';
    order.refundedAt = new Date().toISOString();
    res.json({ ok: true, order: serializePaymentOrderSafe(order, false) });
  });

  // 9b. Live Gateway Webhook Cryptographic HMAC Verification (#3)
  const SANDBOX_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');

  function getWebhookSecretForGateway(gateway: ServerPaymentOrder['gateway']): {
    secret: string;
    isSandbox: boolean;
  } {
    if (gateway === 'Razorpay' && process.env.RAZORPAY_WEBHOOK_SECRET?.trim()) {
      return { secret: process.env.RAZORPAY_WEBHOOK_SECRET.trim(), isSandbox: false };
    }
    if (gateway === 'Cashfree' && process.env.CASHFREE_WEBHOOK_SECRET?.trim()) {
      return { secret: process.env.CASHFREE_WEBHOOK_SECRET.trim(), isSandbox: false };
    }
    if (gateway === 'Stripe' && process.env.STRIPE_WEBHOOK_SECRET?.trim()) {
      return { secret: process.env.STRIPE_WEBHOOK_SECRET.trim(), isSandbox: false };
    }
    return { secret: SANDBOX_WEBHOOK_SECRET, isSandbox: true };
  }

  app.post('/api/payments/sandbox-sign', rateLimit(40, 'payments'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const orderId = safeStr(body.orderId, 80);
    const order = paymentOrdersLedger.find((o) => o.orderId === orderId);
    if (!order) {
      res.status(404).json({ error: 'Payment order not found.' });
      return;
    }
    if (auth.role === 'hotel' && order.hotelId !== auth.hotelId) {
      res.status(403).json({ error: 'Property isolation enforced.' });
      return;
    }
    const { secret, isSandbox } = getWebhookSecretForGateway(order.gateway);
    if (!isSandbox) {
      res.status(403).json({ error: 'Sandbox webhook signing disabled when live gateway secrets are configured.' });
      return;
    }
    const paymentId = `pay_${order.gateway.toLowerCase().slice(0, 3)}_${crypto.randomBytes(5).toString('hex')}`;
    const rawPayload = buildGatewayWebhookPayload({
      gateway: order.gateway,
      orderId: order.orderId,
      paymentId,
      amountInr: order.amountInr,
      event: 'payment.captured',
    });
    const signature = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
    const signatureHeader =
      order.gateway === 'Cashfree'
        ? 'x-webhook-signature'
        : order.gateway === 'Stripe'
          ? 'stripe-signature'
          : 'x-razorpay-signature';
    res.json({
      payload: rawPayload,
      rawPayload,
      signatureHeader,
      signature,
      gateway: order.gateway,
    });
  });

  app.post('/api/payments/webhook/:gateway', rateLimit(60, 'pay-webhook'), (req, res) => {
    const rawGw = safeStr(req.params.gateway, 24).toLowerCase();
    const gateway: ServerPaymentOrder['gateway'] =
      rawGw === 'cashfree' ? 'Cashfree' : rawGw === 'stripe' ? 'Stripe' : 'Razorpay';
    const sigHeader = String(
      req.headers['x-razorpay-signature'] ||
        req.headers['x-webhook-signature'] ||
        req.headers['stripe-signature'] ||
        req.headers['x-gateway-signature'] ||
        ''
    ).trim();

    const body = (req.body || {}) as Record<string, unknown>;
    const rawBody = (req as unknown as { rawBody?: string }).rawBody;
    const rawPayload =
      typeof body.rawPayload === 'string' && body.rawPayload.trim()
        ? body.rawPayload
        : typeof rawBody === 'string' && rawBody.length > 0
          ? rawBody
          : JSON.stringify(body);
    const { secret } = getWebhookSecretForGateway(gateway);
    const expectedSig = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');

    const a = Buffer.from(sigHeader, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (!sigHeader || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      recordDevSecurityEvent(
        'critical',
        'AUTH',
        `Rejected invalid ${gateway} payment webhook HMAC signature`,
        getClientIpKey(req)
      );
      res.status(401).json({ error: `Invalid ${gateway} webhook HMAC signature.` });
      return;
    }

    let eventObj: Record<string, unknown> = body;
    if (typeof body.rawPayload === 'string') {
      try {
        eventObj = JSON.parse(body.rawPayload) as Record<string, unknown>;
      } catch {
        res.status(400).json({ error: 'Malformed webhook rawPayload JSON.' });
        return;
      }
    }

    const orderId = safeStr(eventObj.orderId, 80);
    const order = paymentOrdersLedger.find((o) => o.orderId === orderId);
    if (!order) {
      res.status(404).json({ error: 'Payment order not found.' });
      return;
    }
    if (order.status === 'refunded') {
      res.status(409).json({ error: 'Order was already refunded.' });
      return;
    }

    order.status = 'paid';
    order.paymentId =
      safeStr(eventObj.paymentId, 80) ||
      `pay_${gateway.toLowerCase().slice(0, 3)}_${crypto.randomBytes(6).toString('hex')}`;
    order.paidAt = new Date().toISOString();
    order.reconciledToFolio = true;

    let entitlements = null;
    if (order.purpose === 'module_unlock' && order.featureKey && SERVER_FEATURE_PRICES[order.featureKey]) {
      const rec = getOrCreateEntitlements(order.hotelId);
      rec.entitlements[order.featureKey] = true;
      rec.updatedAt = order.paidAt;
      entitlements = computeServerEntitlementSummary(order.hotelId);
    } else if (order.purpose === 'subscription_tier' && order.planTierId) {
      const rec = getOrCreateEntitlements(order.hotelId);
      const subCycle: SubscriptionBillingCycle = order.billingCycle === 'annual' ? 'annual' : 'monthly';
      rec.subscriptionTierId = order.planTierId;
      rec.billingCycle = subCycle;
      rec.entitlements = { ...buildEntitlementMapFromSelection(order.planTierId, []) };
      rec.updatedAt = order.paidAt;
      entitlements = computeServerEntitlementSummary(order.hotelId);
    }

    res.json({
      ok: true,
      verifiedWebhook: true,
      order: serializePaymentOrderSafe(order, false),
      entitlements,
    });
  });

  // ---------------------------------------------------------------------------
  // 10. IDS Next-Style Staff Smart ID Cryptographic Badge Signing & Verification
  // ---------------------------------------------------------------------------
  const STAFF_BADGE_HMAC_SECRET =
    (process.env.STAFF_BADGE_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

  interface StaffVerificationAuditEntry {
    id: string;
    hotelId: string;
    staffId: string;
    staffName: string;
    role: string;
    badgeCode: string;
    govIdType: string;
    govIdMasked: string;
    govIdSha256Prefix: string;
    verifiedAt: string;
    method: 'badge_qr' | 'id_card_scan' | 'shift_punch';
    status: 'verified' | 'rejected';
  }

  const staffVerificationLogs: StaffVerificationAuditEntry[] = [];

  function signStaffBadgePayload(encodedPayload: string): string {
    return crypto
      .createHmac('sha256', STAFF_BADGE_HMAC_SECRET)
      .update(encodedPayload)
      .digest('hex')
      .slice(0, 32);
  }

  app.get('/api/staff-id/verifications', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const logs =
      auth.role === 'hotel'
        ? staffVerificationLogs.filter((entry) => entry.hotelId === auth.hotelId)
        : staffVerificationLogs;
    res.json({ logs });
  });

  app.post('/api/staff-id/issue-badge', rateLimit(40, 'staff-id'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const staffId = safeStr(body.staffId, 60);
    const staffName = safeStr(body.staffName, 100);
    const role = safeStr(body.role, 50, 'Front Office');
    const department = safeStr(body.department, 50, 'Operations');
    const hotelId =
      auth.role === 'hotel' ? auth.hotelId! : safeStr(body.hotelId, 80, 'saas-t-101');
    const govIdType = safeStr(body.govIdType, 40, 'Aadhaar');
    const govIdMasked = safeStr(body.govIdMasked, 40, 'XXXX-XXXX-0000');
    const govIdDigest = safeStr(body.govIdDigest, 80);

    if (!staffId || !staffName) {
      res.status(400).json({ error: 'staffId and staffName are required to issue a Smart ID badge.' });
      return;
    }

    const badgeCode = `IDS-${staffId.replace(/[^A-Za-z0-9]/g, '').slice(-5).toUpperCase()}-${crypto.randomInt(100, 999)}`;
    const issuedAt = new Date().toISOString();
    const payloadObj = {
      v: 1,
      sid: staffId,
      name: staffName,
      role,
      dept: department,
      hid: hotelId,
      bc: badgeCode,
      gid: `${govIdType}:${govIdMasked}`,
      iat: issuedAt,
    };
    const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
    const sig = signStaffBadgePayload(encoded);
    const signedToken = `IDS1.${encoded}.${sig}`;

    const entry: StaffVerificationAuditEntry = {
      id: `sv-${Date.now()}-${crypto.randomInt(100, 999)}`,
      hotelId,
      staffId,
      staffName,
      role,
      badgeCode,
      govIdType,
      govIdMasked,
      govIdSha256Prefix: (govIdDigest || crypto.createHash('sha256').update(`${govIdType}:${govIdMasked}:${staffId}`).digest('hex')).slice(0, 16),
      verifiedAt: issuedAt,
      method: 'id_card_scan',
      status: 'verified',
    };
    staffVerificationLogs.unshift(entry);
    if (staffVerificationLogs.length > 40) staffVerificationLogs.pop();

    res.status(201).json({
      ok: true,
      badgeCode,
      signedToken,
      issuedAt,
      auditEntry: entry,
    });
  });

  app.post('/api/staff-id/verify-badge', rateLimit(60, 'staff-id'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const token = safeStr(body.token, 1200);
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'IDS1') {
      res.status(401).json({ valid: false, error: 'Invalid Staff Smart ID QR token format.' });
      return;
    }

    const [, encoded, providedSig] = parts;
    const expectedSig = signStaffBadgePayload(encoded);
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ valid: false, error: 'Cryptographic badge signature verification failed.' });
      return;
    }

    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
        sid: string;
        name: string;
        role: string;
        dept: string;
        hid: string;
        bc: string;
        gid: string;
        iat: string;
      };
      if (auth.role === 'hotel' && payload.hid && payload.hid !== auth.hotelId) {
        res.status(403).json({
          valid: false,
          error: 'Cross-property badge rejected: This Staff ID belongs to another hotel.',
        });
        return;
      }
      const verifiedAt = new Date().toISOString();
      const [govIdType = 'ID', govIdMasked = 'XXXX'] = (payload.gid || '').split(':');
      const entry: StaffVerificationAuditEntry = {
        id: `sv-${Date.now()}-${crypto.randomInt(100, 999)}`,
        hotelId: payload.hid || auth.hotelId || 'saas-t-101',
        staffId: payload.sid,
        staffName: payload.name,
        role: payload.role,
        badgeCode: payload.bc,
        govIdType,
        govIdMasked,
        govIdSha256Prefix: expectedSig.slice(0, 16),
        verifiedAt,
        method: 'badge_qr',
        status: 'verified',
      };
      staffVerificationLogs.unshift(entry);
      if (staffVerificationLogs.length > 40) staffVerificationLogs.pop();

      res.json({
        valid: true,
        staff: payload,
        verifiedAt,
        auditEntry: entry,
      });
    } catch {
      res.status(400).json({ valid: false, error: 'Corrupted badge payload.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 11. Multi-Property Chain Central Reservation System (CRS)
  // ---------------------------------------------------------------------------
  interface ChainCrsBooking {
    id: string;
    crsRef: string;
    targetHotelId: string;
    targetHotelName: string;
    targetCity: string;
    bookingType: 'Room Stay' | 'Banquet Event';
    guestName: string;
    guestPhone: string;
    checkInDate: string;
    nightsOrGuests: number;
    estimatedAmountInr: number;
    status: 'Confirmed' | 'Hold';
    createdAt: string;
  }

  const chainCrsBookings: ChainCrsBooking[] = [
    {
      id: 'crs-1',
      crsRef: 'CRS-2026-4401',
      targetHotelId: 'saas-t-102',
      targetHotelName: 'The Crown Palace Resort & Lawns',
      targetCity: 'Guwahati',
      bookingType: 'Room Stay',
      guestName: 'Smt. Debjani Mukherjee',
      guestPhone: '+91 98304 11890',
      checkInDate: '2026-12-14',
      nightsOrGuests: 3,
      estimatedAmountInr: 28500,
      status: 'Confirmed',
      createdAt: new Date(Date.now() - 3600_000 * 6).toISOString(),
    },
    {
      id: 'crs-2',
      crsRef: 'CRS-2026-4402',
      targetHotelId: 'saas-t-103',
      targetHotelName: 'Rajmahal Grand Wedding Banquets',
      targetCity: 'Kolkata',
      bookingType: 'Banquet Event',
      guestName: 'Banerjee Corporate Conclave',
      guestPhone: '+91 98310 77231',
      checkInDate: '2026-12-20',
      nightsOrGuests: 240,
      estimatedAmountInr: 360000,
      status: 'Confirmed',
      createdAt: new Date(Date.now() - 3600_000 * 3).toISOString(),
    },
  ];

  app.get('/api/crs/bookings', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const canSeeAllBranches =
      auth.role === 'developer' ||
      Boolean(auth.hotelId && getOrCreateEntitlements(auth.hotelId).entitlements.chain_crs);
    const visibleTenants = canSeeAllBranches
      ? managedSaasTenants
      : managedSaasTenants.filter((t) => t.id === auth.hotelId);
    const visibleBookings = canSeeAllBranches
      ? chainCrsBookings
      : chainCrsBookings.filter((b) => b.targetHotelId === auth.hotelId);

    res.json({
      branches: visibleTenants.map((t) => ({
        id: t.id,
        licenseKey: t.licenseKey,
        businessName: t.businessName,
        city: t.city,
        propertyKind: t.propertyKind,
        roomKeys: t.roomKeys,
        banquetHalls: t.banquetHalls,
        status: t.status,
        tier: t.tier,
        occupancyPct: t.roomKeys > 0 ? Math.min(94, 58 + ((t.roomKeys * 7) % 34)) : 0,
        adrInr: t.roomKeys > 0 ? 4800 + ((t.roomKeys * 45) % 4500) : 0,
        monthlyRevenueInr:
          t.roomKeys * 85_000 + t.banquetHalls * 420_000,
      })),
      bookings: visibleBookings,
    });
  });

  app.post('/api/crs/bookings', rateLimit(30, 'crs'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const targetHotelId = safeStr(body.targetHotelId, 80);
    const canCrossBook =
      auth.role === 'developer' ||
      Boolean(auth.hotelId && getOrCreateEntitlements(auth.hotelId).entitlements.chain_crs);
    if (!canCrossBook && targetHotelId !== auth.hotelId) {
      res.status(403).json({
        error: 'Multi-Property CRS module is locked. You can only create bookings for your own hotel.',
      });
      return;
    }

    const target = managedSaasTenants.find((t) => t.id === targetHotelId);
    if (!target) {
      res.status(404).json({ error: 'Select a valid target branch property.' });
      return;
    }
    const guestName = safeStr(body.guestName, 100);
    const guestPhone = safeStr(body.guestPhone, 30);
    const checkInDate = safeStr(body.checkInDate, 20, new Date().toISOString().slice(0, 10));
    const bookingType = body.bookingType === 'Banquet Event' ? 'Banquet Event' : 'Room Stay';
    const nightsOrGuests = Math.round(safeNum(body.nightsOrGuests, 1, 2000, 2));
    const estimatedAmountInr = Math.round(safeNum(body.estimatedAmountInr, 500, 20_000_000, 15000));

    if (guestName.length < 2) {
      res.status(400).json({ error: 'Enter guest or corporate organizer name.' });
      return;
    }

    const booking: ChainCrsBooking = {
      id: `crs-${Date.now()}`,
      crsRef: `CRS-${new Date().getFullYear()}-${4400 + chainCrsBookings.length + 1}`,
      targetHotelId: target.id,
      targetHotelName: target.businessName,
      targetCity: target.city,
      bookingType,
      guestName,
      guestPhone: guestPhone || '+91 98300 00000',
      checkInDate,
      nightsOrGuests,
      estimatedAmountInr,
      status: 'Confirmed',
      createdAt: new Date().toISOString(),
    };
    chainCrsBookings.unshift(booking);
    res.status(201).json({ booking });
  });

  // ---------------------------------------------------------------------------
  // 12. Tamper-Proof Enterprise Audit Trail (Hash-Chained + Server HMAC Signed)
  // ---------------------------------------------------------------------------
  interface ServerAuditEntry {
    id: string;
    timestamp: string;
    hotelId: string;
    actorName: string;
    actorRole: string;
    staffBadgeId: string;
    category: 'Discount' | 'Void' | 'Refund' | 'Credential' | 'ModuleUnlock' | 'NightAudit';
    actionSummary: string;
    amountInr?: number;
    prevHash: string;
    entryHash: string;
    serverSignature: string;
  }

  function hashAuditRecord(e: Omit<ServerAuditEntry, 'entryHash' | 'serverSignature'>): string {
    const canonical = [
      e.id,
      e.timestamp,
      e.hotelId,
      e.actorName,
      e.staffBadgeId,
      e.category,
      e.actionSummary,
      String(e.amountInr ?? 0),
      e.prevHash,
    ].join('|');
    let h1 = 0xdeadbeef ^ canonical.length;
    let h2 = 0x41c6ce57 ^ canonical.length;
    let h3 = 0x9e3779b9;
    let h4 = 0x85ebca6b;
    for (let i = 0; i < canonical.length; i++) {
      const ch = canonical.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
      h3 = Math.imul(h3 ^ (ch + i), 2246822519);
      h4 = Math.imul(h4 ^ (ch * 7), 3266489917);
    }
    return [h1, h2, h3].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
  }

  function signAuditEntryServer(entryHash: string, prevHash: string, hotelId: string, timestamp: string): string {
    return crypto
      .createHmac('sha256', AUDIT_SIGNING_SECRET)
      .update(`${entryHash}|${prevHash}|${hotelId}|${timestamp}`)
      .digest('hex')
      .slice(0, 32);
  }

  const serverAuditTrail: ServerAuditEntry[] = [];
  function appendAuditRecord(
    input: Omit<ServerAuditEntry, 'id' | 'timestamp' | 'prevHash' | 'entryHash' | 'serverSignature'> & {
      timestamp?: string;
    }
  ): ServerAuditEntry {
    const lastForHotel = [...serverAuditTrail]
      .reverse()
      .find((entry) => entry.hotelId === input.hotelId);
    const prevHash = lastForHotel ? lastForHotel.entryHash : 'GENESIS-0000000000000000';
    const base: Omit<ServerAuditEntry, 'entryHash' | 'serverSignature'> = {
      id: `aud-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
      timestamp: input.timestamp || new Date().toISOString(),
      hotelId: input.hotelId,
      actorName: input.actorName,
      actorRole: input.actorRole,
      staffBadgeId: input.staffBadgeId,
      category: input.category,
      actionSummary: input.actionSummary,
      amountInr: input.amountInr,
      prevHash,
    };
    const entryHash = hashAuditRecord(base);
    const serverSignature = signAuditEntryServer(entryHash, prevHash, base.hotelId, base.timestamp);
    const record: ServerAuditEntry = { ...base, entryHash, serverSignature };
    serverAuditTrail.push(record);
    return record;
  }

  // Seed initial verifiable audit events for primary hotel
  appendAuditRecord({
    timestamp: '2026-12-12T06:00:00.000Z',
    hotelId: 'saas-t-101',
    actorName: 'Debshreyam Roy',
    actorRole: 'GM / Owner',
    staffBadgeId: 'STF-101',
    category: 'NightAudit',
    actionSummary: 'Automated Night Audit completed · Room tariffs & 12% GST posted to 6 occupied folios',
    amountInr: 42800,
  });
  appendAuditRecord({
    timestamp: '2026-12-12T08:45:00.000Z',
    hotelId: 'saas-t-101',
    actorName: 'Ananya Verma',
    actorRole: 'Front Office Supervisor',
    staffBadgeId: 'STF-102',
    category: 'Discount',
    actionSummary: 'Approved 10% Corporate Direct Discount on Room 201 folio',
    amountInr: 1450,
  });
  appendAuditRecord({
    timestamp: '2026-12-12T10:15:00.000Z',
    hotelId: 'saas-t-101',
    actorName: 'Rohan Das',
    actorRole: 'F&B Captain',
    staffBadgeId: 'STF-104',
    category: 'Void',
    actionSummary: 'Voided duplicate KOT item (Butter Naan x2) on Table T-04 with GM PIN',
    amountInr: 220,
  });

  app.get('/api/audit-trail', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const requestedHotelId = safeStr(req.query.hotelId, 80, auth.hotelId || 'saas-t-101');
    if (auth.role === 'developer' && req.query.scope === 'all') {
      const entries = [...serverAuditTrail].reverse();
      res.json({ entries, total: entries.length });
      return;
    }
    const effectiveHotelId = auth.role === 'hotel' ? auth.hotelId! : requestedHotelId;
    const entries = serverAuditTrail.filter((e) => e.hotelId === effectiveHotelId).reverse();
    res.json({ entries, total: entries.length });
  });

  app.post('/api/audit-trail', rateLimit(40, 'audit'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    // Hotel sessions can ONLY append audit entries to their own authenticated property
    const hotelId =
      auth.role === 'hotel' ? auth.hotelId! : safeStr(body.hotelId, 80, 'saas-t-101');
    const actorName = String(body.actorName || 'Hotel Manager').trim().slice(0, 80);
    const actorRole = String(body.actorRole || 'Duty Manager').trim().slice(0, 60);
    const staffBadgeId = String(body.staffBadgeId || 'STF-101').trim().slice(0, 32);
    const allowedCats = ['Discount', 'Void', 'Refund', 'Credential', 'ModuleUnlock', 'NightAudit'] as const;
    const rawCat = String(body.category || 'Discount');
    const category = (allowedCats.includes(rawCat as (typeof allowedCats)[number])
      ? rawCat
      : 'Discount') as ServerAuditEntry['category'];
    const actionSummary = String(body.actionSummary || '').trim().slice(0, 240);
    if (!actionSummary) {
      res.status(400).json({ error: 'actionSummary is required' });
      return;
    }
    const amountInr = body.amountInr !== undefined ? Math.max(0, Math.round(Number(body.amountInr) || 0)) : undefined;
    const entry = appendAuditRecord({
      hotelId,
      actorName,
      actorRole,
      staffBadgeId,
      category,
      actionSummary,
      amountInr,
    });
    res.status(201).json({ entry });
  });

  // ---------------------------------------------------------------------------
  // 13. Low-End PC Deployment Application — Strict Developer-Gated Delivery APIs
  //     Hotels CANNOT download or boot the Low-End PC client until Developer grants access.
  // ---------------------------------------------------------------------------
  app.post(
    '/api/dev/tenants/:id/pc-deployment-access',
    rateLimit(30, 'dev-pc-access'),
    requireDeveloperAuth,
    (req, res) => {
      const id = safeStr(req.params.id, 80);
      const tenant = managedSaasTenants.find((t) => t.id === id);
      if (!tenant) {
        res.status(404).json({ error: 'Hotel property not found.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const grant = getOrCreatePcGrant(tenant.id);
      const nextGranted =
        typeof body.granted === 'boolean' ? body.granted : grant.granted;

      if (body.lowRamProfile !== undefined) {
        grant.lowRamProfile = normalizeLowRamProfile(body.lowRamProfile);
      }
      if (body.maxPcTerminals !== undefined) {
        grant.maxPcTerminals = Math.round(safeNum(body.maxPcTerminals, 1, 50, grant.maxPcTerminals));
      }
      if (typeof body.notes === 'string') {
        grant.notes = body.notes.trim().slice(0, 240);
      }

      const nowIso = new Date().toISOString();
      if (nextGranted) {
        grant.granted = true;
        grant.revokedAt = null;
        grant.grantedBy = 'developer-vault';
        grant.grantedAt = grant.grantedAt || nowIso;
        if (!grant.deliveryCode || body.rotateCode === true) {
          grant.deliveryCode = generatePcDeliveryCode(tenant.id, tenant.licenseKey);
        }
        recordDevSecurityEvent(
          'info',
          'CREDENTIAL',
          `Developer GRANTED Low-End PC App access for ${tenant.businessName} (${grant.lowRamProfile}, max ${grant.maxPcTerminals} PCs)`,
          getClientIpKey(req)
        );
      } else {
        grant.granted = false;
        grant.revokedAt = nowIso;
        grant.deliveryCode = null;
        recordDevSecurityEvent(
          'warning',
          'LOCKOUT',
          `Developer REVOKED Low-End PC App delivery for ${tenant.businessName}`,
          getClientIpKey(req)
        );
      }

      res.json({
        ok: true,
        tenant: serializeTenantSafe(tenant),
        entitlements: computeServerEntitlementSummary(tenant.id),
        pcDeployment: serializePcGrantSafe(grant, true),
      });
    }
  );

  app.get('/api/pc-app/status', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const requestedHotelId = safeStr(req.query.hotelId, 80);
    if (auth.role === 'hotel' && requestedHotelId && requestedHotelId !== auth.hotelId) {
      recordDevSecurityEvent(
        'critical',
        'HOTEL_ISOLATION',
        `Blocked cross-hotel PC deployment status check: ${auth.hotelId} -> ${requestedHotelId}`,
        getClientIpKey(req)
      );
      res.status(403).json({ error: 'Property isolation enforced for Low-End PC deployment.' });
      return;
    }
    const targetHotelId =
      auth.role === 'hotel' ? auth.hotelId! : requestedHotelId || 'saas-t-101';
    const tenant = managedSaasTenants.find(
      (t) => t.id === targetHotelId || t.licenseKey === targetHotelId
    );
    if (!tenant) {
      res.status(404).json({ error: 'Hotel property not found.' });
      return;
    }
    const grant = getOrCreatePcGrant(tenant.id);
    const gate = assertPcDeploymentDeliveryAllowed(grant, tenant.status);
    res.json({
      hotelId: tenant.id,
      licenseKey: tenant.licenseKey,
      businessName: tenant.businessName,
      deliveryAllowed: gate.allowed,
      blockedReason: gate.allowed ? null : gate.reason,
      pcDeployment: serializePcGrantSafe(grant, true),
    });
  });

  app.get('/api/pc-app/verify-grant', rateLimit(60, 'pc-verify'), (req, res) => {
    const requestedHotel = safeStr(req.query.hotelId, 80);
    const pcKey = safeStr(req.query.pcKey, 80);
    const tenant = managedSaasTenants.find(
      (t) => t.id === requestedHotel || t.licenseKey === requestedHotel
    );
    if (!tenant) {
      res.status(403).json({
        valid: false,
        error: 'Hotel license not recognized for Low-End PC deployment.',
      });
      return;
    }
    const grant = getOrCreatePcGrant(tenant.id);
    const gate = assertPcDeploymentDeliveryAllowed(grant, tenant.status);
    if (!gate.allowed) {
      res.status(403).json({ valid: false, error: gate.reason });
      return;
    }
    const expected = grant.deliveryCode || '';
    const a = Buffer.from(pcKey);
    const b = Buffer.from(expected);
    if (!pcKey || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({
        valid: false,
        error:
          'Invalid or rotated Low-End PC access key. Obtain the latest package approved by Developer.',
      });
      return;
    }
    res.json({
      valid: true,
      hotelId: tenant.id,
      licenseKey: tenant.licenseKey,
      businessName: tenant.businessName,
      lowRamProfile: grant.lowRamProfile,
      maxPcTerminals: grant.maxPcTerminals,
    });
  });

  app.get(
    '/api/pc-app/download/:artifact',
    rateLimit(30, 'pc-download'),
    requireHotelOrDevAuth,
    (req, res) => {
      const artifactRaw = safeStr(req.params.artifact, 40) as PcAppArtifactKind;
      const validArtifacts: PcAppArtifactKind[] = [
        'windows-bat',
        'linux-sh',
        'electron-main',
        'electron-package',
        'portable-kit',
        'portable-packager',
      ];
      if (!validArtifacts.includes(artifactRaw)) {
        res.status(400).json({ error: 'Unsupported PC deployment artifact requested.' });
        return;
      }

      const auth = getAuthContext(req)!;
      const requestedHotelId = safeStr(req.query.hotelId, 80);
      if (auth.role === 'hotel' && requestedHotelId && requestedHotelId !== auth.hotelId) {
        recordDevSecurityEvent(
          'critical',
          'HOTEL_ISOLATION',
          `Blocked cross-hotel PC download attempt: ${auth.hotelId} -> ${requestedHotelId}`,
          getClientIpKey(req)
        );
        res.status(403).json({ error: 'Property isolation enforced for Low-End PC delivery.' });
        return;
      }
      const targetHotelId =
        auth.role === 'hotel' ? auth.hotelId! : requestedHotelId || 'saas-t-101';
      const tenant = managedSaasTenants.find(
        (t) => t.id === targetHotelId || t.licenseKey === targetHotelId
      );
      if (!tenant) {
        res.status(404).json({ error: 'Hotel property not found.' });
        return;
      }

      const grant = getOrCreatePcGrant(tenant.id);
      const gate = assertPcDeploymentDeliveryAllowed(grant, tenant.status);
      if (!gate.allowed) {
        recordDevSecurityEvent(
          'warning',
          'LOCKOUT',
          `Blocked unapproved Low-End PC app download (${artifactRaw}) for ${tenant.businessName} (${auth.role})`,
          getClientIpKey(req)
        );
        res.status(403).json({ error: gate.reason });
        return;
      }

      const rawOrigin =
        typeof req.query.origin === 'string' && req.query.origin.trim()
          ? req.query.origin
          : `${req.protocol}://${req.get('host') || `localhost:${PORT}`}`;
      const buildInput: LowEndPcBuildInput = {
        hotelId: tenant.id,
        licenseKey: tenant.licenseKey,
        hotelName: tenant.businessName,
        softwareName: safeStr(req.query.softwareName, 80, 'HotelOS Enterprise'),
        appOrigin: normalizePcAppOrigin(rawOrigin),
        deliveryCode: grant.deliveryCode!,
        lowRamProfile: grant.lowRamProfile,
        maxPcTerminals: grant.maxPcTerminals,
      };

      grant.downloadCount += 1;
      grant.lastDeliveredAt = new Date().toISOString();
      recordDevSecurityEvent(
        'info',
        'CREDENTIAL',
        `Delivered Low-End PC build (${artifactRaw}) #${grant.downloadCount} to ${tenant.businessName}`,
        getClientIpKey(req)
      );

      const slug = sanitizeHotelSlug(tenant.businessName, 'hotelos');
      if (artifactRaw === 'windows-bat') {
        res.setHeader('Content-Type', 'application/x-msdos-program; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Launch-${slug}-LowEndPC.bat"`
        );
        res.send(buildLowEndPcWindowsAppBat(buildInput));
        return;
      }
      if (artifactRaw === 'linux-sh') {
        res.setHeader('Content-Type', 'text/x-shellscript; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="launch-${slug}-lowend-pc.sh"`
        );
        res.send(buildLowEndPcLinuxAppSh(buildInput));
        return;
      }
      if (artifactRaw === 'electron-main') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="main.js"');
        res.send(buildLowEndPcElectronLiteMainJs(buildInput));
        return;
      }
      if (artifactRaw === 'electron-package') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="package.json"');
        res.send(JSON.stringify(buildLowEndPcElectronPackageJson(buildInput), null, 2));
        return;
      }
      if (artifactRaw === 'portable-packager') {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Package-${slug}-Portable.ps1"`
        );
        res.send(buildLowEndPcPortablePackagerPs1(buildInput));
        return;
      }

      const manifest = buildLowEndPcDeliveryManifest(buildInput);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="hotelos-lowend-pc-kit-${slug}.json"`
      );
      res.send(JSON.stringify(manifest, null, 2));
    }
  );

  // ---------------------------------------------------------------------------
  // 14. LAN Multi-Terminal Real-Time Sync (#2) — Reception PC <-> KDS <-> Tablets
  // ---------------------------------------------------------------------------
  interface HotelLanBucket {
    rev: number;
    recentPackets: LanSyncPacket[];
    subscribers: Set<Response>;
  }
  const hotelLanBuckets = new Map<string, HotelLanBucket>();

  function getLanBucket(hotelId: string): HotelLanBucket {
    const existing = hotelLanBuckets.get(hotelId);
    if (existing) return existing;
    const fresh: HotelLanBucket = { rev: 0, recentPackets: [], subscribers: new Set() };
    hotelLanBuckets.set(hotelId, fresh);
    return fresh;
  }

  app.get('/api/lan-sync/state', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const reqHotel = safeStr(req.query.hotelId, 80);
    if (auth.role === 'hotel' && reqHotel && reqHotel !== auth.hotelId) {
      res.status(403).json({ error: 'Property isolation enforced for LAN sync.' });
      return;
    }
    const hotelId = auth.role === 'hotel' ? auth.hotelId! : reqHotel || 'saas-t-101';
    const bucket = getLanBucket(hotelId);
    res.json({
      hotelId,
      rev: bucket.rev,
      activeTerminals: bucket.subscribers.size,
      recentPackets: bucket.recentPackets,
    });
  });

  app.get('/api/lan-sync/stream', (req, res) => {
    const queryToken = safeStr(req.query.token, 400);
    const authHeader =
      req.headers.authorization || (queryToken ? `Bearer ${queryToken}` : undefined);
    const hotelSession = verifyHotelBearerToken(authHeader, req);
    const devSession = hotelSession ? null : verifyDevBearerToken(authHeader, req);

    if (!hotelSession && !devSession) {
      res.status(401).json({ error: 'Authentication required for LAN SSE stream.' });
      return;
    }
    const reqHotel = safeStr(req.query.hotelId, 80);
    if (hotelSession && reqHotel && reqHotel !== hotelSession.hotelId) {
      res.status(403).json({ error: 'Property isolation enforced for LAN SSE stream.' });
      return;
    }
    const hotelId = hotelSession ? hotelSession.hotelId : reqHotel || 'saas-t-101';
    const bucket = getLanBucket(hotelId);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    bucket.subscribers.add(res);
    res.write(
      `event: connected\ndata: ${JSON.stringify({ hotelId, rev: bucket.rev, connectedAt: Date.now() })}\n\n`
    );

    const ping = setInterval(() => {
      if (!res.writableEnded) {
        res.write(`event: heartbeat\ndata: ${JSON.stringify({ ts: Date.now(), rev: bucket.rev })}\n\n`);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(ping);
      bucket.subscribers.delete(res);
    });
  });

  app.post('/api/lan-sync/publish', rateLimit(120, 'lan-sync'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const reqHotel = safeStr(body.hotelId, 80);
    if (auth.role === 'hotel' && reqHotel && reqHotel !== auth.hotelId) {
      res.status(403).json({ error: 'Cannot publish LAN packets to another hotel.' });
      return;
    }
    const hotelId = auth.role === 'hotel' ? auth.hotelId! : reqHotel || 'saas-t-101';
    const bucket = getLanBucket(hotelId);
    bucket.rev += 1;

    const packet: LanSyncPacket = {
      packetId: `lan-${Date.now()}-${crypto.randomInt(100, 999)}`,
      hotelId,
      rev: bucket.rev,
      sourceTerminalId: safeStr(body.sourceTerminalId, 60, 'term-local'),
      sourceRole: safeStr(body.sourceRole, 40, 'Reception PC') as LanSyncPacket['sourceRole'],
      kind: safeStr(body.kind, 40, 'full_sync') as LanSyncPacket['kind'],
      summary: safeStr(body.summary, 180, 'LAN state synced'),
      sentAtIso: new Date().toISOString(),
      kot: body.kot as LanSyncPacket['kot'],
      roomPatch: body.roomPatch as LanSyncPacket['roomPatch'],
    };

    bucket.recentPackets.unshift(packet);
    if (bucket.recentPackets.length > 30) bucket.recentPackets.pop();

    const frame = `event: lan-packet\ndata: ${JSON.stringify(packet)}\n\n`;
    for (const sub of bucket.subscribers) {
      if (!sub.writableEnded) {
        sub.write(frame);
      }
    }

    res.status(201).json({ ok: true, rev: bucket.rev, deliveredSubscribers: bucket.subscribers.size, packet });
  });

  // ---------------------------------------------------------------------------
  // 15. Hardware Print & RFID Bridge Endpoints (#5)
  // ---------------------------------------------------------------------------
  app.post('/api/hardware/print-escpos', rateLimit(60, 'hw-print'), requireHotelOrDevAuth, async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const printerHost = safeStr(body.printerHost, 64, '127.0.0.1');
    const printerPort = Math.round(safeNum(body.printerPort, 1, 65535, 9100));
    const sendTcp = body.sendTcp === true;

    if (!isSafeLocalPrinterHost(printerHost)) {
      recordDevSecurityEvent(
        'critical',
        'HOTEL_ISOLATION',
        `Blocked unsafe ESC/POS printer host (SSRF guard): ${printerHost}`,
        getClientIpKey(req)
      );
      res.status(403).json({
        error: 'Blocked unsafe printer address. Only private LAN IPs (192.168.x.x / 10.x.x.x / 172.16-31.x.x / 127.0.0.1) are permitted.',
      });
      return;
    }

    const items = Array.isArray(body.items)
      ? body.items.slice(0, 40).map((it: Record<string, unknown>) => ({
          name: safeStr(it.name, 40, 'Item'),
          qty: Math.round(safeNum(it.qty, 1, 999, 1)),
          totalInr: Math.round(safeNum(it.totalInr, 0, 1_000_000, 0)),
        }))
      : [{ name: 'Restaurant Bill', qty: 1, totalInr: 1000 }];

    const bytes = buildEscPosReceiptBytes({
      hotelName: safeStr(body.hotelName, 60, 'HotelOS Enterprise'),
      subtitle: safeStr(body.subtitle, 60, '80mm Thermal POS Receipt'),
      orderOrInvoiceNo: safeStr(body.orderOrInvoiceNo, 40, 'POS-PRINT-01'),
      targetLabel: safeStr(body.targetLabel, 40, 'Table T1'),
      items,
      subtotalInr: Math.round(safeNum(body.subtotalInr, 0, 5_000_000, 1000)),
      gstInr: Math.round(safeNum(body.gstInr, 0, 1_000_000, 50)),
      grandTotalInr: Math.round(safeNum(body.grandTotalInr, 0, 6_000_000, 1050)),
      paperWidthCols: body.paperWidthCols === 32 ? 32 : 42,
    });

    let tcpDelivered = false;
    let tcpNote = 'Buffered ESC/POS bytes ready for USB / WebSerial / .bin download';
    if (sendTcp) {
      tcpDelivered = await new Promise<boolean>((resolve) => {
        const sock = new net.Socket();
        sock.setTimeout(750);
        sock.once('connect', () => {
          sock.write(Buffer.from(bytes), () => {
            sock.end();
            resolve(true);
          });
        });
        sock.once('timeout', () => {
          sock.destroy();
          resolve(false);
        });
        sock.once('error', () => {
          sock.destroy();
          resolve(false);
        });
        sock.connect(printerPort, printerHost);
      });
      tcpNote = tcpDelivered
        ? `Sent ${bytes.length} ESC/POS bytes directly to ${printerHost}:${printerPort}`
        : `No printer listening at ${printerHost}:${printerPort}; generated raw ESC/POS buffer for local USB/WebSerial spool`;
    }

    res.json({
      ok: true,
      tcpDelivered,
      note: tcpNote,
      byteLength: bytes.length,
      hexPreview: formatEscPosHexPreview(bytes),
      base64Bytes: Buffer.from(bytes).toString('base64'),
    });
  });

  app.post('/api/hardware/encode-rfid', rateLimit(60, 'hw-rfid'), requireHotelOrDevAuth, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const roomNumber = safeStr(body.roomNumber, 20, '101');
    const cardTypeRaw = safeStr(body.cardType, 30, 'Guest Key');
    const cardType =
      cardTypeRaw === 'Master Key' || cardTypeRaw === 'Housekeeping Pass'
        ? cardTypeRaw
        : 'Guest Key';
    const uid = `RFID-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const card = buildRfidKeyCardPayload({
      uid,
      roomNumber,
      cardType,
      bookingId: safeStr(body.bookingId, 40, `BK-${roomNumber}`),
      validUntilIso: safeStr(body.validUntilIso, 40, new Date(Date.now() + 86_400_000).toISOString()),
    });
    res.json({ ok: true, card, keyPayload: card });
  });

  // ---------------------------------------------------------------------------
  // 16. Multi-Property Central Pulse & Automated Night Audit Scheduler (#8)
  // ---------------------------------------------------------------------------
  const hotelNightAuditSchedules = new Map<string, NightAuditScheduleConfig>();

  function getOrCreateAuditSchedule(hotelId: string): NightAuditScheduleConfig {
    const existing = hotelNightAuditSchedules.get(hotelId);
    if (existing) return existing;
    const fresh: NightAuditScheduleConfig = {
      enabled: true,
      scheduledTime24h: '23:55',
      autoSettleZeroBalanceKots: true,
      notifyOwnerWhatsApp: false,
      lastAutoCheckAtIso: null,
    };
    hotelNightAuditSchedules.set(hotelId, fresh);
    return fresh;
  }

  app.get('/api/night-audit/schedule', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const reqHotel = safeStr(req.query.hotelId, 80);
    if (auth.role === 'hotel' && reqHotel && reqHotel !== auth.hotelId) {
      res.status(403).json({ error: 'Property isolation enforced for Night Audit Scheduler.' });
      return;
    }
    const hotelId = auth.role === 'hotel' ? auth.hotelId! : reqHotel || 'saas-t-101';
    res.json({ hotelId, schedule: getOrCreateAuditSchedule(hotelId) });
  });

  app.put('/api/night-audit/schedule', rateLimit(30, 'audit-sched'), requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const body = (req.body || {}) as Record<string, unknown>;
    const reqHotel = safeStr(body.hotelId, 80);
    if (auth.role === 'hotel' && reqHotel && reqHotel !== auth.hotelId) {
      res.status(403).json({ error: 'Property isolation enforced for Night Audit Scheduler.' });
      return;
    }
    const hotelId = auth.role === 'hotel' ? auth.hotelId! : reqHotel || 'saas-t-101';
    const current = getOrCreateAuditSchedule(hotelId);
    if (typeof body.enabled === 'boolean') current.enabled = body.enabled;
    if (typeof body.scheduledTime24h === 'string') {
      current.scheduledTime24h = normalizeScheduleTime24h(body.scheduledTime24h);
    }
    if (typeof body.autoSettleZeroBalanceKots === 'boolean') {
      current.autoSettleZeroBalanceKots = body.autoSettleZeroBalanceKots;
    }
    if (typeof body.notifyOwnerWhatsApp === 'boolean') {
      current.notifyOwnerWhatsApp = body.notifyOwnerWhatsApp;
    }
    if (body.markCheckedNow === true) {
      current.lastAutoCheckAtIso = new Date().toISOString();
    }
    res.json({ ok: true, hotelId, schedule: current });
  });

  app.get('/api/chain/central-pulse', requireHotelOrDevAuth, (req, res) => {
    const auth = getAuthContext(req)!;
    const myTenant = auth.hotelId
      ? managedSaasTenants.find((t) => t.id === auth.hotelId)
      : null;

    const scopedTenants =
      auth.role === 'developer'
        ? managedSaasTenants
        : myTenant
          ? managedSaasTenants.filter(
              (t) => t.id === myTenant.id || t.ownerName === myTenant.ownerName
            )
          : [];

    const propSummaries = scopedTenants.map((t, idx) => {
      const occ = Math.min(96, Math.max(42, 68 + ((idx * 11) % 24)));
      const adr = t.tier === 'Enterprise' || t.tier === 'Chain' ? 8400 : t.tier === 'Growth' ? 5800 : 4100;
      const roomsSold = Math.round((Math.max(12, t.roomKeys) * occ) / 100);
      return {
        id: t.id,
        licenseKey: t.licenseKey,
        businessName: t.businessName,
        city: t.city,
        tier: t.tier,
        status: t.status,
        roomKeys: t.roomKeys,
        occupancyPct: occ,
        adrInr: adr,
        todayRevenueInr: roomsSold * adr + t.banquetHalls * 45_000,
        openAlertsCount: t.status === 'Past Due' ? 3 : idx === 0 ? 1 : 0,
      };
    });

    res.json({
      scope: auth.role,
      pulse: buildChainCentralPulse(propSummaries),
      properties: propSummaries,
    });
  });

  // Frontend Serving: Vite middleware in development, static dist/ in production
  if (!IS_PROD) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hotel ERP server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ERP server:', err);
  process.exit(1);
});
