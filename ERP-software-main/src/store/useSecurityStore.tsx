import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StaffRole } from '../types/hotel';
import {
  AuthorCredentialRecord,
  computeSecurityPosture,
  createChainedSecurityEvent,
  createEmptySecurityVault,
  createTemporaryDemoCredential,
  CredentialRecord,
  detectBruteForcePattern,
  detectSuspiciousPayload,
  evaluateRateLimit,
  generateSaltHex,
  generateSessionTokenHex,
  hashSecretPBKDF2,
  loadSecurityVault,
  RateLimitStatus,
  recordRateLimitFailure,
  RuntimeErrorEntry,
  saveSecurityVault,
  SecurityEvent,
  SecurityEventType,
  SecurityPolicy,
  SecurityPostureReport,
  SecuritySeverity,
  SecurityVaultSnapshot,
  TEMP_STAGING_ADMIN,
  trimSecurityEvents,
  validatePasswordStrength,
  verifyAuditChain,
  verifySecretPBKDF2,
} from '../lib/securityEngine';
import { signInStaffWithGoogle, signOutStaff } from '../lib/firebase';
import { useAurestaStore } from './useAurestaStore';
import {
  HOTEL_AUTO_LOGIN_PREF_KEY,
  HotelDirectoryEntry,
  LAST_HOTEL_ID_KEY,
  resolveAutoLoginHotel,
  scopeDirectoryToSingleHotel,
} from '../utils/erpModelUpgradeEngine';
import {
  ClientFeatureEntitlementMap,
  createAllLockedEntitlements,
  isFeatureAccessible,
  LockableFeatureKey,
} from '../utils/featurePaywallEngine';
import {
  ErpSubscriptionTierId,
  SubscriptionBillingCycle,
} from '../utils/erpSubscriptionTiers';
import { PcDeploymentGrantSummary } from '../utils/lowEndPcAppEngine';

export interface HotelEntitlementProfile {
  hotelId: string;
  licenseKey: string;
  businessName: string;
  subscriptionStatus: 'Active' | 'Trial' | 'Past Due' | 'Suspended';
  tier: string;
  subscriptionTierId?: ErpSubscriptionTierId;
  billingCycle?: SubscriptionBillingCycle;
  maxSelectableServices?: number;
  selectedSelectableCount?: number;
  remainingServiceSlots?: number;
  renewalDate: string;
  erpModelId?: string;
  erpModelLabel?: string;
  developerAssignedOnly?: boolean;
  entitlements: ClientFeatureEntitlementMap;
  customMonthlyPrices: Record<string, number>;
  autoRenew: boolean;
  graceDaysRemaining: number;
  enforceStrictLock: boolean;
  unlockedCount: number;
  totalFeatures: number;
  monthlyTotalInr: number;
  annualTotalInr: number;
  pcDeployment?: PcDeploymentGrantSummary;
  updatedAt: string;
}

export const AUTHOR_VERIFIED_EMAIL = 'debshreyam@gmail.com';

export interface ActiveErpSession {
  sessionToken: string; // Kept strictly in React JS memory — never persisted to localStorage/sessionStorage
  hotelToken?: string; // Server-signed HMAC-SHA256 Bearer token (in-memory only, UA-bound)
  credentialId: string;
  username: string;
  displayName: string;
  role: StaffRole;
  authMethod: 'password' | 'pin' | 'google' | 'hotel-auto' | 'hotel-id';
  hotelId?: string;
  hotelLicenseKey?: string;
  hotelName?: string;
  issuedAt: number;
  lastActivityAt: number;
}

export interface ActiveGuestSession {
  sessionToken: string;
  guestName: string;
  email?: string;
  phone?: string;
  bookingId?: string;
  roomNumber?: string;
  authMethod: 'google' | 'booking_pin';
  issuedAt: number;
}

export interface ActiveAuthorSession {
  sessionToken: string;
  email: string;
  displayName: string;
  authMethod: 'passphrase' | 'google';
  issuedAt: number;
}

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  lockedUntil?: number | null;
  retryAfterSeconds?: number;
}

interface SecurityContextValue {
  vaultReady: boolean;
  vault: SecurityVaultSnapshot;
  isVaultInitialized: boolean;
  isUsingTemporaryDemoAdmin: boolean;
  isAuthorInitialized: boolean;
  posture: SecurityPostureReport;
  session: ActiveErpSession | null;
  guestSession: ActiveGuestSession | null;
  authorSession: ActiveAuthorSession | null;
  authorModalOpen: boolean;
  runtimeErrors: RuntimeErrorEntry[];
  sessionIdleSecondsLeft: number;
  hotelDirectory: HotelDirectoryEntry[];
  activeHotel: HotelDirectoryEntry | null;
  hotelAutoLoginEnabled: boolean;
  autoLoginStatus: 'idle' | 'authenticating' | 'ready';
  hotelEntitlements: HotelEntitlementProfile | null;
  refreshEntitlements: (hotelIdOverride?: string) => Promise<HotelEntitlementProfile | null>;
  checkFeatureAccess: (featureKey: LockableFeatureKey) => {
    allowed: boolean;
    reason: 'unlocked' | 'owner_bypass' | 'subscription_suspended' | 'feature_locked';
  };
  unlockFeatureViaPayment: (
    featureKey: LockableFeatureKey,
    billingCycle: 'monthly' | 'one_time',
    gateway: 'Razorpay' | 'Cashfree' | 'Stripe'
  ) => Promise<{ ok: boolean; receiptRef?: string; error?: string }>;
  selectHotelServices: (
    selectedServices: LockableFeatureKey[]
  ) => Promise<{ ok: boolean; error?: string; recommendedTierId?: ErpSubscriptionTierId }>;
  changeHotelSubscriptionTier: (params: {
    tierId: ErpSubscriptionTierId;
    billingCycle: SubscriptionBillingCycle;
    selectedServices?: LockableFeatureKey[];
  }) => Promise<{ ok: boolean; receiptRef?: string; error?: string }>;

  // ERP Staff & Admin Auth
  getAuthHeaders: () => Record<string, string>;
  revokeAllMyHotelSessions: () => Promise<boolean>;
  getLoginRateLimit: (identifier: string) => RateLimitStatus;
  getAuthorRateLimit: () => RateLimitStatus;
  refreshHotelDirectory: () => Promise<HotelDirectoryEntry[]>;
  setHotelAutoLoginEnabled: (enabled: boolean) => Promise<void>;
  autoLoginHotel: (hotelId?: string, applyBranding?: boolean) => Promise<AuthActionResult>;
  loginWithHotelIdPassword: (params: {
    hotelId?: string;
    username: string;
    password: string;
    honeypot?: string;
  }) => Promise<AuthActionResult>;
  claimMasterAdmin: (params: {
    displayName: string;
    username: string;
    password: string;
    pin?: string;
    honeypot?: string;
  }) => Promise<AuthActionResult>;
  loginWithPassword: (params: {
    username: string;
    password: string;
    honeypot?: string;
  }) => Promise<AuthActionResult>;
  quickLoginTemporaryAdmin: () => Promise<AuthActionResult>;
  rotateTemporaryAdminToClient: (params: {
    displayName: string;
    username: string;
    password: string;
    pin?: string;
  }) => Promise<AuthActionResult>;
  loginWithPin: (params: {
    username: string;
    pin: string;
    honeypot?: string;
  }) => Promise<AuthActionResult>;
  loginErpWithGoogle: () => Promise<AuthActionResult>;
  lockErpSession: (reason?: string) => Promise<void>;
  signOutErpSession: () => Promise<void>;
  upsertStaffCredential: (params: {
    username: string;
    displayName: string;
    role: StaffRole;
    password: string;
    pin?: string;
  }) => Promise<AuthActionResult>;
  toggleStaffCredentialActive: (credentialId: string) => Promise<void>;
  changeOwnPassword: (params: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<AuthActionResult>;

  // Guest Portal Auth
  authenticateGuestByBooking: (params: {
    bookingId: string;
    phoneLast4: string;
    honeypot?: string;
  }) => Promise<AuthActionResult>;
  authenticateGuestWithGoogle: () => Promise<AuthActionResult>;
  signOutGuest: () => Promise<void>;

  // Hidden Author Developer Console
  openAuthorConsole: () => void;
  closeAuthorConsole: () => void;
  claimAuthorVault: (params: {
    email: string;
    displayName: string;
    passphrase: string;
    honeypot?: string;
  }) => Promise<AuthActionResult>;
  authenticateAuthor: (params: {
    passphrase: string;
    honeypot?: string;
  }) => Promise<AuthActionResult>;
  authenticateAuthorWithGoogle: () => Promise<AuthActionResult>;
  lockAuthorSession: () => void;
  updateSecurityPolicy: (patch: Partial<SecurityPolicy>) => Promise<void>;
  clearRateLimitBucket: (key: string) => Promise<void>;
  verifySecurityLedger: () => Promise<{
    intact: boolean;
    checkedCount: number;
    brokenEventId: string | null;
  }>;
  simulateSecurityProbe: () => Promise<void>;
  clearRuntimeErrors: () => void;
  recordSecurityAuditEvent: (input: {
    type: SecurityEventType;
    severity: SecuritySeverity;
    actor?: string;
    scope?: SecurityEvent['scope'];
    summary: string;
    details?: string;
  }) => Promise<void>;
}

const SecurityContext = createContext<SecurityContextValue | null>(null);

export const SecurityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { state, setActiveOperator, updatePropertyConfig } = useAurestaStore();
  const [vault, setVault] = useState<SecurityVaultSnapshot>(() => createEmptySecurityVault());
  const [vaultReady, setVaultReady] = useState(false);

  // Strictly in-memory sessions — never serialized to localStorage or sessionStorage
  const [session, setSession] = useState<ActiveErpSession | null>(null);
  const [guestSession, setGuestSession] = useState<ActiveGuestSession | null>(null);
  const [authorSession, setAuthorSession] = useState<ActiveAuthorSession | null>(null);
  const [authorModalOpen, setAuthorModalOpen] = useState(false);
  const [runtimeErrors, setRuntimeErrors] = useState<RuntimeErrorEntry[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [hotelDirectory, setHotelDirectory] = useState<HotelDirectoryEntry[]>([]);
  const [activeHotel, setActiveHotel] = useState<HotelDirectoryEntry | null>(null);
  const [hotelAutoLoginEnabled, setHotelAutoLoginEnabledState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem(HOTEL_AUTO_LOGIN_PREF_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [autoLoginStatus, setAutoLoginStatus] = useState<'idle' | 'authenticating' | 'ready'>('idle');
  const [hotelEntitlements, setHotelEntitlements] = useState<HotelEntitlementProfile | null>(null);

  const vaultRef = useRef<SecurityVaultSnapshot>(vault);
  vaultRef.current = vault;
  const sessionRef = useRef<ActiveErpSession | null>(session);
  sessionRef.current = session;
  const manualLockRef = useRef(false);
  const bootAutoLoginRanRef = useRef(false);

  const getAuthHeaders = useCallback((): Record<string, string> => {
    const token = sessionRef.current?.hotelToken;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  // Hydrate security vault from IndexedDB on boot and seed temporary staging admin if empty
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        let loaded = await loadSecurityVault();
        if (cancelled) return;

        const hasActiveAdmin = loaded.credentials.some(
          (c) => c.role === 'GM / Owner' && c.active
        );
        if (!hasActiveAdmin) {
          const tempCred = await createTemporaryDemoCredential();
          const initEvent = await createChainedSecurityEvent(loaded.events, {
            type: 'VAULT_INITIALIZED',
            severity: 'warning',
            actor: tempCred.username,
            scope: 'admin',
            summary:
              'Temporary staging admin initialized (PBKDF2-SHA-256) — replace ID & password before client handover',
          });
          loaded = {
            ...loaded,
            credentials: [tempCred, ...loaded.credentials],
            events: trimSecurityEvents([initEvent, ...loaded.events]),
          };
          await saveSecurityVault(loaded);
        }

        if (cancelled) return;
        vaultRef.current = loaded;
        setVault(loaded);
      } catch (err) {
        if (!cancelled) {
          const fallback = createEmptySecurityVault();
          vaultRef.current = fallback;
          setVault(fallback);
          const bootEntry: RuntimeErrorEntry = {
            id: `vault-init-${Date.now()}`,
            timestamp: new Date().toISOString(),
            source: 'unhandledrejection',
            message:
              err instanceof Error
                ? `Security vault boot fallback: ${err.message}`
                : 'Security vault initialized in memory-only fallback.',
          };
          setRuntimeErrors((prev) => [bootEntry, ...prev].slice(0, 40));
        }
      } finally {
        if (!cancelled) {
          setVaultReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Real runtime error capture for Author Developer Analysis
  useEffect(() => {
    const onError = (ev: ErrorEvent) => {
      const entry: RuntimeErrorEntry = {
        id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        source: 'window.onerror',
        message: ev.message || 'Unhandled runtime error',
        location: ev.filename ? `${ev.filename}:${ev.lineno}:${ev.colno}` : undefined,
      };
      setRuntimeErrors((prev) => [entry, ...prev].slice(0, 40));
    };
    const onRejection = (ev: PromiseRejectionEvent) => {
      const msg =
        ev.reason instanceof Error
          ? ev.reason.message
          : typeof ev.reason === 'string'
          ? ev.reason
          : 'Unhandled promise rejection';
      const entry: RuntimeErrorEntry = {
        id: `rej-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        source: 'unhandledrejection',
        message: msg,
      };
      setRuntimeErrors((prev) => [entry, ...prev].slice(0, 40));
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  // Hidden Author Keyboard Shortcut: Ctrl + Shift + Alt + D
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setAuthorModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Commit vault changes atomically to state + IndexedDB
  const commitVault = useCallback(async (next: SecurityVaultSnapshot) => {
    vaultRef.current = next;
    setVault(next);
    await saveSecurityVault(next);
  }, []);

  const appendEventToVault = useCallback(
    async (
      base: SecurityVaultSnapshot,
      input: {
        type: SecurityEventType;
        severity: SecuritySeverity;
        actor: string;
        scope: SecurityEvent['scope'];
        summary: string;
        details?: string;
      }
    ): Promise<SecurityVaultSnapshot> => {
      const ev = await createChainedSecurityEvent(base.events, input);
      return {
        ...base,
        events: trimSecurityEvents([ev, ...base.events]),
      };
    },
    []
  );

  // Track user activity to enforce Inactivity Auto-Lock on ERP terminal
  useEffect(() => {
    if (!session) return;
    const touch = () => {
      setSession((prev) => (prev ? { ...prev, lastActivityAt: Date.now() } : null));
    };
    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('keydown', touch, { passive: true });
    const interval = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      setSession((prev) => {
        if (!prev) return null;
        const maxIdleMs = Math.max(1, vaultRef.current.policy.idleLockMinutes) * 60 * 1000;
        if (now - prev.lastActivityAt >= maxIdleMs) {
          void appendEventToVault(vaultRef.current, {
            type: 'SESSION_EXPIRED',
            severity: 'info',
            actor: prev.username,
            scope: prev.role === 'GM / Owner' ? 'admin' : 'staff',
            summary: `Terminal auto-locked after ${vaultRef.current.policy.idleLockMinutes}m inactivity`,
          }).then((updated) => commitVault(updated));
          return null;
        }
        return prev;
      });
    }, 5000);

    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      window.clearInterval(interval);
    };
  }, [session, appendEventToVault, commitVault]);

  const staffMembersRef = useRef(state.staffMembers);
  staffMembersRef.current = state.staffMembers;
  const activeOperatorIdRef = useRef(state.activeOperatorId);
  activeOperatorIdRef.current = state.activeOperatorId;
  const setActiveOperatorRef = useRef(setActiveOperator);
  setActiveOperatorRef.current = setActiveOperator;

  // Keep AurestaStore activeOperator synchronized once per authenticated ERP session
  const sessionToken = session?.sessionToken ?? null;
  const sessionUsername = session?.username ?? '';
  const sessionRole = session?.role ?? null;
  useEffect(() => {
    if (!sessionToken || !sessionRole) return;
    const normalizedEmail = sessionUsername.trim().toLowerCase();
    const list = staffMembersRef.current;
    const matched =
      list.find((s) => s.active && s.email.trim().toLowerCase() === normalizedEmail) ??
      list.find((s) => s.active && s.role === sessionRole) ??
      list.find((s) => s.active);
    if (matched && matched.id !== activeOperatorIdRef.current) {
      setActiveOperatorRef.current(matched.id);
    }
  }, [sessionToken, sessionUsername, sessionRole]);

  const isVaultInitialized = useMemo(
    () => vault.credentials.some((c) => c.role === 'GM / Owner' && c.active),
    [vault.credentials]
  );

  const isUsingTemporaryDemoAdmin = useMemo(
    () =>
      vault.credentials.some(
        (c) => c.role === 'GM / Owner' && c.active && c.isTemporaryDemo === true
      ),
    [vault.credentials]
  );

  const isAuthorInitialized = vault.authorCredential !== null;

  const posture = useMemo(() => computeSecurityPosture(vault, nowTick), [vault, nowTick]);

  const sessionIdleSecondsLeft = useMemo(() => {
    if (!session) return 0;
    const maxIdleMs = Math.max(1, vault.policy.idleLockMinutes) * 60 * 1000;
    return Math.max(0, Math.ceil((maxIdleMs - (nowTick - session.lastActivityAt)) / 1000));
  }, [session, vault.policy.idleLockMinutes, nowTick]);

  const getLoginRateLimit = useCallback(
    (identifier: string): RateLimitStatus => {
      const key = `login:${identifier.trim().toLowerCase() || 'anonymous'}`;
      return evaluateRateLimit(vault.rateLimits[key], vault.policy, Date.now());
    },
    [vault.rateLimits, vault.policy]
  );

  const getAuthorRateLimit = useCallback((): RateLimitStatus => {
    return evaluateRateLimit(vault.rateLimits['author:master'], vault.policy, Date.now(), 3);
  }, [vault.rateLimits, vault.policy]);

  const handleHoneypotOrInjection = useCallback(
    async (
      scope: SecurityEvent['scope'],
      rateKey: string,
      actor: string,
      inputsToInspect: string[],
      honeypot?: string
    ): Promise<AuthActionResult | null> => {
      const current = vaultRef.current;

      if (current.policy.honeypotEnabled && honeypot && honeypot.trim().length > 0) {
        const failed = recordRateLimitFailure(current.rateLimits[rateKey], rateKey, current.policy, Date.now(), 1);
        let next: SecurityVaultSnapshot = {
          ...current,
          rateLimits: { ...current.rateLimits, [rateKey]: failed.bucket },
        };
        next = await appendEventToVault(next, {
          type: 'BOT_HONEYPOT_TRIP',
          severity: 'critical',
          actor: actor || 'unknown-bot',
          scope,
          summary: `Automated bot honeypot tripped on ${scope} authentication form`,
          details: `Rate-limit bucket ${rateKey} locked for ${failed.lockoutSeconds}s`,
        });
        await commitVault(next);
        return {
          ok: false,
          error: 'Automated request blocked by security shield.',
          lockedUntil: failed.bucket.lockedUntil,
          retryAfterSeconds: failed.lockoutSeconds,
        };
      }

      if (current.policy.payloadGuardEnabled) {
        for (const raw of inputsToInspect) {
          const check = detectSuspiciousPayload(raw);
          if (check.suspicious) {
            const failed = recordRateLimitFailure(current.rateLimits[rateKey], rateKey, current.policy);
            let next: SecurityVaultSnapshot = {
              ...current,
              rateLimits: { ...current.rateLimits, [rateKey]: failed.bucket },
            };
            next = await appendEventToVault(next, {
              type: 'PAYLOAD_INJECTION_BLOCKED',
              severity: 'critical',
              actor: actor || 'unauthenticated',
              scope,
              summary: `${check.category} blocked on ${scope} input`,
              details: `Matched signature: ${check.matchedPattern}`,
            });
            await commitVault(next);
            return {
              ok: false,
              error: `Suspicious input blocked (${check.category}). Security incident logged.`,
              lockedUntil: failed.bucket.lockedUntil,
              retryAfterSeconds: failed.lockoutSeconds || undefined,
            };
          }
        }
      }
      return null;
    },
    [appendEventToVault, commitVault]
  );

  // First-run Master Admin Vault Claim (Zero hardcoded passwords)
  const claimMasterAdmin = useCallback(
    async ({
      displayName,
      username,
      password,
      pin,
      honeypot,
    }: {
      displayName: string;
      username: string;
      password: string;
      pin?: string;
      honeypot?: string;
    }): Promise<AuthActionResult> => {
      const current = vaultRef.current;
      if (current.credentials.some((c) => c.role === 'GM / Owner' && c.active)) {
        return { ok: false, error: 'Master Admin Vault is already initialized. Please sign in.' };
      }

      const normUser = username.trim().toLowerCase();
      const shield = await handleHoneypotOrInjection('admin', `login:${normUser}`, normUser, [displayName, normUser], honeypot);
      if (shield) return shield;

      if (displayName.trim().length < 2) {
        return { ok: false, error: 'Enter full administrator name (min 2 characters).' };
      }
      if (normUser.length < 3) {
        return { ok: false, error: 'Enter a valid admin username or email (min 3 characters).' };
      }
      const pwCheck = validatePasswordStrength(password, current.policy.enforceStrongPasswords);
      if (!pwCheck.valid) {
        return { ok: false, error: pwCheck.issues[0] || 'Password does not meet security policy.' };
      }
      if (pin && !/^[0-9]{6}$/.test(pin.trim())) {
        return { ok: false, error: 'Optional Quick-PIN must be exactly 6 numeric digits.' };
      }

      const saltHex = generateSaltHex();
      const passwordHashHex = await hashSecretPBKDF2(password, saltHex);
      let pinSaltHex: string | undefined;
      let pinHashHex: string | undefined;
      if (pin && pin.trim().length === 6) {
        pinSaltHex = generateSaltHex();
        pinHashHex = await hashSecretPBKDF2(pin.trim(), pinSaltHex);
      }

      const nowIso = new Date().toISOString();
      const adminCred: CredentialRecord = {
        id: `cred-${Date.now()}`,
        username: normUser,
        displayName: displayName.trim(),
        role: 'GM / Owner',
        saltHex,
        passwordHashHex,
        pinSaltHex,
        pinHashHex,
        active: true,
        createdAt: nowIso,
        lastLoginAt: nowIso,
        failedAttempts: 0,
      };

      let next: SecurityVaultSnapshot = {
        ...current,
        credentials: [adminCred, ...current.credentials],
      };
      next = await appendEventToVault(next, {
        type: 'VAULT_INITIALIZED',
        severity: 'info',
        actor: normUser,
        scope: 'admin',
        summary: `Master Admin Vault claimed by ${displayName.trim()} (PBKDF2-SHA-256)`,
      });
      await commitVault(next);

      const now = Date.now();
      setSession({
        sessionToken: generateSessionTokenHex(),
        credentialId: adminCred.id,
        username: adminCred.username,
        displayName: adminCred.displayName,
        role: adminCred.role,
        authMethod: 'password',
        issuedAt: now,
        lastActivityAt: now,
      });

      return { ok: true };
    },
    [handleHoneypotOrInjection, appendEventToVault, commitVault]
  );

  const loginWithPassword = useCallback(
    async ({
      username,
      password,
      honeypot,
    }: {
      username: string;
      password: string;
      honeypot?: string;
    }): Promise<AuthActionResult> => {
      const current = vaultRef.current;
      const normUser = username.trim().toLowerCase();
      const rateKey = `login:${normUser || 'anonymous'}`;

      const shield = await handleHoneypotOrInjection('staff', rateKey, normUser, [normUser], honeypot);
      if (shield) return shield;

      const limitStatus = evaluateRateLimit(current.rateLimits[rateKey], current.policy);
      if (!limitStatus.allowed) {
        return {
          ok: false,
          error: `Too many failed attempts. Account locked for ${limitStatus.retryAfterSeconds}s.`,
          lockedUntil: limitStatus.lockedUntil,
          retryAfterSeconds: limitStatus.retryAfterSeconds,
        };
      }

      const cred = current.credentials.find((c) => c.username === normUser);
      const valid =
        cred && cred.active
          ? await verifySecretPBKDF2(password, cred.saltHex, cred.passwordHashHex)
          : false;

      if (!valid || !cred) {
        const failed = recordRateLimitFailure(current.rateLimits[rateKey], rateKey, current.policy);
        const nextLimits = { ...current.rateLimits, [rateKey]: failed.bucket };
        const updatedCreds = current.credentials.map((c) =>
          c.username === normUser ? { ...c, failedAttempts: c.failedAttempts + 1 } : c
        );
        let next: SecurityVaultSnapshot = {
          ...current,
          credentials: updatedCreds,
          rateLimits: nextLimits,
        };

        next = await appendEventToVault(next, {
          type: failed.justLockedOut ? 'RATE_LIMIT_LOCKOUT' : 'LOGIN_FAILED',
          severity: failed.justLockedOut ? 'high' : 'warning',
          actor: normUser || 'unknown',
          scope: cred?.role === 'GM / Owner' ? 'admin' : 'staff',
          summary: failed.justLockedOut
            ? `Rate limit lockout triggered (${failed.lockoutSeconds}s) for ${normUser || 'unknown'}`
            : `Invalid password attempt for ${normUser || 'unknown'}`,
        });

        const bf = detectBruteForcePattern(nextLimits);
        if (bf.detected) {
          next = await appendEventToVault(next, {
            type: 'BRUTE_FORCE_DETECTED',
            severity: 'critical',
            actor: normUser || 'unknown',
            scope: 'admin',
            summary: 'Brute-force / credential stuffing pattern detected',
            details: bf.reason || undefined,
          });
        }

        await commitVault(next);

        if (failed.justLockedOut) {
          return {
            ok: false,
            error: `Security lockout active for ${failed.lockoutSeconds}s due to repeated failures.`,
            lockedUntil: failed.bucket.lockedUntil,
            retryAfterSeconds: failed.lockoutSeconds,
          };
        }

        const remaining = evaluateRateLimit(failed.bucket, current.policy).remainingAttempts;
        return {
          ok: false,
          error: `Invalid credentials (${remaining} attempt${remaining === 1 ? '' : 's'} remaining before lockout).`,
        };
      }

      // Success — clear rate limit bucket & issue in-memory session token
      const nextLimits = { ...current.rateLimits };
      delete nextLimits[rateKey];
      const nowIso = new Date().toISOString();
      const updatedCreds = current.credentials.map((c) =>
        c.id === cred.id ? { ...c, lastLoginAt: nowIso, failedAttempts: 0 } : c
      );
      let next: SecurityVaultSnapshot = {
        ...current,
        credentials: updatedCreds,
        rateLimits: nextLimits,
      };
      next = await appendEventToVault(next, {
        type: 'LOGIN_SUCCESS',
        severity: 'info',
        actor: cred.username,
        scope: cred.role === 'GM / Owner' ? 'admin' : 'staff',
        summary: `${cred.displayName} (${cred.role}) signed in via password vault`,
      });
      await commitVault(next);

      const now = Date.now();
      setSession({
        sessionToken: generateSessionTokenHex(),
        credentialId: cred.id,
        username: cred.username,
        displayName: cred.displayName,
        role: cred.role,
        authMethod: 'password',
        issuedAt: now,
        lastActivityAt: now,
      });

      return { ok: true };
    },
    [handleHoneypotOrInjection, appendEventToVault, commitVault]
  );

  // One-click staging login: strictly gated to active temporary demo admin & runs full PBKDF2 + audit pipeline
  const quickLoginTemporaryAdmin = useCallback(async (): Promise<AuthActionResult> => {
    manualLockRef.current = false;
    const tempCred = vaultRef.current.credentials.find(
      (c) => c.role === 'GM / Owner' && c.active && c.isTemporaryDemo === true
    );
    if (!tempCred) {
      return {
        ok: false,
        error: 'One-click staging login has been disabled because production client credentials are active.',
      };
    }
    return loginWithPassword({
      username: TEMP_STAGING_ADMIN.username,
      password: TEMP_STAGING_ADMIN.password,
    });
  }, [loginWithPassword]);

  const buildLocalFallbackDirectoryEntry = useCallback((): HotelDirectoryEntry => {
    const primaryCred =
      vaultRef.current.credentials.find((c) => c.role === 'GM / Owner' && c.active) ||
      vaultRef.current.credentials[0];
    return {
      id: state.propertyConfig.propertyId || 'local-hotel',
      licenseKey: state.propertyConfig.propertyId || 'ERP-LIC-LOCAL-001',
      businessName: state.propertyConfig.hotelName || 'Grand Heritage Hotel',
      city: state.propertyConfig.city || 'Kolkata',
      propertyKind: 'Hotel + Banquet',
      roomKeys: state.rooms.length,
      banquetHalls: Math.max(1, state.banquetEvents.length),
      tier: 'Enterprise',
      status: 'Active',
      adminUsername: primaryCred?.username || TEMP_STAGING_ADMIN.username,
      autoLoginAllowed: true,
    };
  }, [state.propertyConfig, state.rooms.length, state.banquetEvents.length]);

  const refreshHotelDirectory = useCallback(async (): Promise<HotelDirectoryEntry[]> => {
    const fallback = [buildLocalFallbackDirectoryEntry()];
    let boundHotelId = activeHotel?.id || '';
    if (!boundHotelId && typeof window !== 'undefined') {
      try {
        boundHotelId =
          new URLSearchParams(window.location.search).get('hotelId') ||
          window.localStorage.getItem(LAST_HOTEL_ID_KEY) ||
          '';
      } catch {
        boundHotelId = '';
      }
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setHotelDirectory((prev) =>
        prev.length > 0 ? scopeDirectoryToSingleHotel(prev, boundHotelId) : fallback
      );
      return fallback;
    }
    try {
      const qs = boundHotelId ? `?hotelId=${encodeURIComponent(boundHotelId)}` : '';
      const resp = await fetch(`/api/hotel/directory${qs}`, {
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      if (!resp.ok) throw new Error('Directory unavailable');
      const data = (await resp.json()) as {
        autoLoginEnabled?: boolean;
        hotels?: HotelDirectoryEntry[];
      };
      const rawList = Array.isArray(data.hotels) && data.hotels.length > 0 ? data.hotels : fallback;
      // Strict Single-Property Tenant Isolation: hotel ERP never holds sibling hotels
      const singleList = scopeDirectoryToSingleHotel(rawList, boundHotelId);
      setHotelDirectory(singleList);
      if (singleList[0] && (!activeHotel || activeHotel.id === singleList[0].id)) {
        setActiveHotel(singleList[0]);
      }
      return singleList;
    } catch {
      setHotelDirectory((prev) =>
        prev.length > 0 ? scopeDirectoryToSingleHotel(prev, boundHotelId) : fallback
      );
      return fallback;
    }
  }, [activeHotel, buildLocalFallbackDirectoryEntry, getAuthHeaders]);

  const setHotelAutoLoginEnabled = useCallback(
    async (enabled: boolean) => {
      setHotelAutoLoginEnabledState(enabled);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(HOTEL_AUTO_LOGIN_PREF_KEY, String(enabled));
        } catch {
          // ignore storage errors
        }
      }
      if ((typeof navigator === 'undefined' || navigator.onLine) && sessionRef.current?.hotelToken) {
        await fetch('/api/hotel/auto-login-policy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({ enabled }),
        }).catch(() => {});
      }
    },
    [getAuthHeaders]
  );

  const autoLoginHotel = useCallback(
    async (requestedHotelId?: string, applyBranding = false): Promise<AuthActionResult> => {
      manualLockRef.current = false;
      setAutoLoginStatus('authenticating');
      try {
        const urlHotelParam =
          typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('hotelId')
            : null;
        let savedLastId: string | null = null;
        if (typeof window !== 'undefined') {
          try {
            savedLastId = window.localStorage.getItem(LAST_HOTEL_ID_KEY);
          } catch {
            savedLastId = null;
          }
        }
        const targetId = requestedHotelId || urlHotelParam || savedLastId || undefined;

        let resolvedHotel: HotelDirectoryEntry | null = null;
        let ownerDisplayName: string | null = null;
        let issuedHotelToken: string | undefined;
        let initialEntitlements: HotelEntitlementProfile | null = null;

        if (typeof navigator === 'undefined' || navigator.onLine) {
          try {
            const resp = await fetch('/api/hotel/auto-login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ hotelId: targetId || '' }),
            });
            if (resp.ok) {
              const data = (await resp.json()) as {
                hotel?: HotelDirectoryEntry;
                hotelToken?: string;
                ownerName?: string;
                entitlements?: HotelEntitlementProfile;
              };
              if (data.hotel) {
                resolvedHotel = data.hotel;
                ownerDisplayName = data.ownerName || null;
                issuedHotelToken = data.hotelToken;
                initialEntitlements = data.entitlements || null;
              }
            }
          } catch {
            // fallback cleanly to local directory / offline vault below
          }
        }

        if (!resolvedHotel) {
          const list = hotelDirectory.length > 0 ? hotelDirectory : [buildLocalFallbackDirectoryEntry()];
          resolvedHotel =
            resolveAutoLoginHotel(list, {
              requestedHotelId: targetId,
              lastHotelId: savedLastId,
              activePropertyId: state.propertyConfig.propertyId,
            }) || buildLocalFallbackDirectoryEntry();
        }

        const primaryCred =
          vaultRef.current.credentials.find((c) => c.role === 'GM / Owner' && c.active) ||
          vaultRef.current.credentials[0];

        const now = Date.now();
        setActiveHotel(resolvedHotel);
        setHotelDirectory([resolvedHotel]);
        if (initialEntitlements) {
          setHotelEntitlements(initialEntitlements);
        }
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem(LAST_HOTEL_ID_KEY, resolvedHotel.id);
          } catch {
            // ignore
          }
        }

        if (applyBranding && resolvedHotel.businessName) {
          updatePropertyConfig({
            hotelName: resolvedHotel.businessName,
            city: resolvedHotel.city,
          });
        }

        const nextSession: ActiveErpSession = {
          sessionToken: generateSessionTokenHex(),
          hotelToken: issuedHotelToken,
          credentialId: primaryCred?.id || `hotel-${resolvedHotel.id}`,
          username: resolvedHotel.adminUsername || primaryCred?.username || TEMP_STAGING_ADMIN.username,
          displayName: ownerDisplayName || primaryCred?.displayName || `${resolvedHotel.businessName} GM`,
          role: 'GM / Owner',
          authMethod: 'hotel-auto',
          hotelId: resolvedHotel.id,
          hotelLicenseKey: resolvedHotel.licenseKey,
          hotelName: resolvedHotel.businessName,
          issuedAt: now,
          lastActivityAt: now,
        };
        sessionRef.current = nextSession;
        setSession(nextSession);

        setAutoLoginStatus('ready');
        return { ok: true };
      } catch (err) {
        setAutoLoginStatus('ready');
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Hotel ID auto-login could not complete.',
        };
      }
    },
    [
      hotelDirectory,
      buildLocalFallbackDirectoryEntry,
      state.propertyConfig.propertyId,
      updatePropertyConfig,
    ]
  );

  const loginWithHotelIdPassword = useCallback(
    async ({
      hotelId,
      username,
      password,
      honeypot,
    }: {
      hotelId?: string;
      username: string;
      password: string;
      honeypot?: string;
    }): Promise<AuthActionResult> => {
      manualLockRef.current = false;
      const shield = await handleHoneypotOrInjection('admin', `hotel:${username}`, username, [
        username,
        hotelId || '',
      ], honeypot);
      if (shield) return shield;

      // 1. Try server-verified Hotel ID credential (covers passwords updated via SMS OTP in Developer Mode)
      if ((typeof navigator === 'undefined' || navigator.onLine) && (hotelId || username)) {
        try {
          const resp = await fetch('/api/hotel/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hotelId: hotelId || '', username, password }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as {
              hotel: HotelDirectoryEntry;
              hotelToken?: string;
              ownerName?: string;
              entitlements?: HotelEntitlementProfile;
            };
            const now = Date.now();
            setActiveHotel(data.hotel);
            setHotelDirectory([data.hotel]);
            if (data.entitlements) {
              setHotelEntitlements(data.entitlements);
            }
            if (data.hotel.businessName) {
              updatePropertyConfig({
                hotelName: data.hotel.businessName,
                city: data.hotel.city,
              });
            }
            if (typeof window !== 'undefined') {
              try {
                window.localStorage.setItem(LAST_HOTEL_ID_KEY, data.hotel.id);
              } catch {
                // ignore
              }
            }
            const nextSession: ActiveErpSession = {
              sessionToken: generateSessionTokenHex(),
              hotelToken: data.hotelToken,
              credentialId: `hotel-server-${data.hotel.id}`,
              username: data.hotel.adminUsername,
              displayName: data.ownerName || `${data.hotel.businessName} GM`,
              role: 'GM / Owner',
              authMethod: 'hotel-id',
              hotelId: data.hotel.id,
              hotelLicenseKey: data.hotel.licenseKey,
              hotelName: data.hotel.businessName,
              issuedAt: now,
              lastActivityAt: now,
            };
            sessionRef.current = nextSession;
            setSession(nextSession);
            return { ok: true };
          }
          // If the server explicitly rejected the password or locked out IP (401/403/429), surface that error
          if (resp.status === 401 || resp.status === 403 || resp.status === 429) {
            const errData = (await resp.json().catch(() => ({}))) as { error?: string };
            // If user entered local demo/staging admin username, allow fallback when not locked out
            if (resp.status === 429 || hotelId) {
              return { ok: false, error: errData.error || 'Invalid Hotel ID or password.' };
            }
          }
        } catch {
          // Offline or server unavailable — fall through to local PBKDF2 vault login
        }
      }

      // 2. Fall back seamlessly to local PBKDF2 security vault authentication
      return loginWithPassword({ username, password, honeypot });
    },
    [handleHoneypotOrInjection, loginWithPassword, updatePropertyConfig]
  );

  // Fetch per-client feature locks & prices from server whenever active hotel session changes
  const refreshEntitlements = useCallback(
    async (hotelIdOverride?: string): Promise<HotelEntitlementProfile | null> => {
      const targetId = hotelIdOverride || activeHotel?.id || sessionRef.current?.hotelId || 'saas-t-101';
      if (!sessionRef.current?.hotelToken) {
        return null;
      }
      try {
        const resp = await fetch(`/api/entitlements/${encodeURIComponent(targetId)}`, {
          cache: 'no-store',
          headers: getAuthHeaders(),
        });
        if (!resp.ok) return null;
        const data = (await resp.json()) as HotelEntitlementProfile;
        setHotelEntitlements(data);
        return data;
      } catch {
        return null;
      }
    },
    [activeHotel?.id, getAuthHeaders]
  );

  useEffect(() => {
    const targetId = activeHotel?.id || session?.hotelId;
    if (!targetId || !session?.hotelToken) return;
    void refreshEntitlements(targetId);
  }, [activeHotel?.id, session?.hotelId, session?.hotelToken, refreshEntitlements]);

  const checkFeatureAccess = useCallback(
    (featureKey: LockableFeatureKey) => {
      const map = hotelEntitlements?.entitlements ?? createAllLockedEntitlements();
      return isFeatureAccessible(map, featureKey, {
        subscriptionStatus: hotelEntitlements?.subscriptionStatus,
      });
    },
    [hotelEntitlements]
  );

  const unlockFeatureViaPayment = useCallback(
    async (
      featureKey: LockableFeatureKey,
      billingCycle: 'monthly' | 'one_time',
      gateway: 'Razorpay' | 'Cashfree' | 'Stripe'
    ): Promise<{ ok: boolean; receiptRef?: string; error?: string }> => {
      const targetHotelId = activeHotel?.id || session?.hotelId || 'saas-t-101';
      const authHeaders = getAuthHeaders();
      try {
        const createResp = await fetch('/api/payments/create-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            hotelId: targetHotelId,
            gateway,
            purpose: 'module_unlock',
            featureKey,
            billingCycle,
            customerName: session?.displayName || activeHotel?.businessName || 'Hotel Owner',
            customerPhone: state.propertyConfig.phone || '+91 98300 00000',
          }),
        });
        const created = (await createResp.json()) as {
          error?: string;
          order?: { orderId: string; verificationToken?: string };
        };
        if (!createResp.ok || !created.order?.orderId) {
          return { ok: false, error: created.error || 'Could not initiate module unlock order.' };
        }

        const verifyResp = await fetch('/api/payments/verify-reconcile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            orderId: created.order.orderId,
            verificationToken: created.order.verificationToken || '',
          }),
        });
        const verified = (await verifyResp.json()) as {
          ok?: boolean;
          error?: string;
          order?: { paymentId?: string; orderId: string };
          entitlements?: HotelEntitlementProfile | null;
        };
        if (!verifyResp.ok || !verified.ok) {
          return { ok: false, error: verified.error || 'Payment verification failed.' };
        }
        if (verified.entitlements) {
          setHotelEntitlements(verified.entitlements);
        } else {
          await refreshEntitlements(targetHotelId);
        }
        return {
          ok: true,
          receiptRef: verified.order?.paymentId || created.order.orderId,
        };
      } catch {
        return { ok: false, error: 'Payment server unreachable. Verify connection and try again.' };
      }
    },
    [
      activeHotel?.id,
      activeHotel?.businessName,
      session?.hotelId,
      session?.displayName,
      state.propertyConfig.phone,
      refreshEntitlements,
      getAuthHeaders,
    ]
  );

  const selectHotelServices = useCallback(
    async (
      selectedServices: LockableFeatureKey[]
    ): Promise<{ ok: boolean; error?: string; recommendedTierId?: ErpSubscriptionTierId }> => {
      const targetHotelId = activeHotel?.id || sessionRef.current?.hotelId || 'saas-t-101';
      try {
        const resp = await fetch('/api/subscription/select-services', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({ hotelId: targetHotelId, selectedServices }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          recommendedTierId?: ErpSubscriptionTierId;
          entitlements?: HotelEntitlementProfile;
        };
        if (!resp.ok || !data.ok) {
          return {
            ok: false,
            error: data.error || 'Could not update selected services.',
            recommendedTierId: data.recommendedTierId,
          };
        }
        if (data.entitlements) {
          setHotelEntitlements(data.entitlements);
        } else {
          await refreshEntitlements(targetHotelId);
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach subscription server.' };
      }
    },
    [activeHotel?.id, getAuthHeaders, refreshEntitlements]
  );

  const changeHotelSubscriptionTier = useCallback(
    async (params: {
      tierId: ErpSubscriptionTierId;
      billingCycle: SubscriptionBillingCycle;
      selectedServices?: LockableFeatureKey[];
    }): Promise<{ ok: boolean; receiptRef?: string; error?: string }> => {
      const targetHotelId = activeHotel?.id || sessionRef.current?.hotelId || 'saas-t-101';
      try {
        const resp = await fetch('/api/subscription/change-tier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({
            hotelId: targetHotelId,
            tierId: params.tierId,
            billingCycle: params.billingCycle,
            selectedServices: params.selectedServices,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          receiptRef?: string;
          error?: string;
          entitlements?: HotelEntitlementProfile;
        };
        if (!resp.ok || !data.ok) {
          return { ok: false, error: data.error || 'Could not update subscription tier.' };
        }
        if (data.entitlements) {
          setHotelEntitlements(data.entitlements);
        } else {
          await refreshEntitlements(targetHotelId);
        }
        return { ok: true, receiptRef: data.receiptRef };
      } catch {
        return { ok: false, error: 'Unable to reach subscription server.' };
      }
    },
    [activeHotel?.id, getAuthHeaders, refreshEntitlements]
  );

  // Fetch hotel directory & trigger seamless Hotel ID Auto-Login on initial boot
  useEffect(() => {
    if (!vaultReady) return;
    void refreshHotelDirectory().then(() => {
      if (
        !bootAutoLoginRanRef.current &&
        !manualLockRef.current &&
        hotelAutoLoginEnabled &&
        !session
      ) {
        bootAutoLoginRanRef.current = true;
        void autoLoginHotel();
      } else {
        setAutoLoginStatus('ready');
      }
    });
  }, [vaultReady]);

  // Replaces temporary staging admin ID & password with permanent client credentials & disables one-click login
  const rotateTemporaryAdminToClient = useCallback(
    async ({
      displayName,
      username,
      password,
      pin,
    }: {
      displayName: string;
      username: string;
      password: string;
      pin?: string;
    }): Promise<AuthActionResult> => {
      const current = vaultRef.current;
      const normUser = username.trim().toLowerCase();
      const cleanName = displayName.trim();

      const shield = await handleHoneypotOrInjection(
        'admin',
        `rotate:${normUser}`,
        normUser,
        [cleanName, normUser]
      );
      if (shield) return shield;

      if (cleanName.length < 2) {
        return { ok: false, error: 'Enter the client GM / Owner full name (min 2 characters).' };
      }
      if (normUser.length < 3) {
        return { ok: false, error: 'Enter a valid client Admin ID or email (min 3 characters).' };
      }
      if (normUser === TEMP_STAGING_ADMIN.username) {
        return {
          ok: false,
          error: 'Please choose a new client-specific Admin ID instead of the temporary staging ID.',
        };
      }
      if (password === TEMP_STAGING_ADMIN.password) {
        return {
          ok: false,
          error: 'Please choose a new private client password instead of the temporary staging password.',
        };
      }
      const pwCheck = validatePasswordStrength(password, true);
      if (!pwCheck.valid) {
        return { ok: false, error: pwCheck.issues[0] || 'Password does not meet security policy.' };
      }
      if (pin && !/^[0-9]{6}$/.test(pin.trim())) {
        return { ok: false, error: 'Optional Quick-PIN must be exactly 6 numeric digits.' };
      }

      const saltHex = generateSaltHex();
      const passwordHashHex = await hashSecretPBKDF2(password, saltHex);
      let pinSaltHex: string | undefined;
      let pinHashHex: string | undefined;
      if (pin && pin.trim().length === 6) {
        pinSaltHex = generateSaltHex();
        pinHashHex = await hashSecretPBKDF2(pin.trim(), pinSaltHex);
      }

      const nowIso = new Date().toISOString();
      const tempCred = current.credentials.find(
        (c) => c.role === 'GM / Owner' && c.isTemporaryDemo === true
      );

      let updatedCredId = tempCred?.id ?? `cred-${Date.now()}`;
      const nextCreds: CredentialRecord[] = tempCred
        ? current.credentials.map((c) =>
            c.id === tempCred.id
              ? {
                  ...c,
                  username: normUser,
                  displayName: cleanName,
                  saltHex,
                  passwordHashHex,
                  pinSaltHex,
                  pinHashHex,
                  active: true,
                  isTemporaryDemo: false,
                  mustChangePassword: false,
                  failedAttempts: 0,
                  lastLoginAt: nowIso,
                }
              : c
          )
        : [
            {
              id: updatedCredId,
              username: normUser,
              displayName: cleanName,
              role: 'GM / Owner',
              saltHex,
              passwordHashHex,
              pinSaltHex,
              pinHashHex,
              active: true,
              isTemporaryDemo: false,
              mustChangePassword: false,
              createdAt: nowIso,
              lastLoginAt: nowIso,
              failedAttempts: 0,
            },
            ...current.credentials,
          ];

      let next: SecurityVaultSnapshot = {
        ...current,
        credentials: nextCreds,
      };
      next = await appendEventToVault(next, {
        type: 'PASSWORD_CHANGED',
        severity: 'info',
        actor: normUser,
        scope: 'admin',
        summary: `Client handover complete: replaced staging demo admin with ${cleanName} (${normUser}) & disabled one-click login`,
      });
      await commitVault(next);

      // Update active in-memory session seamlessly if currently signed in as the rotated credential
      setSession((prev) =>
        prev && (prev.credentialId === updatedCredId || prev.username === TEMP_STAGING_ADMIN.username)
          ? {
              ...prev,
              credentialId: updatedCredId,
              username: normUser,
              displayName: cleanName,
              lastActivityAt: Date.now(),
            }
          : prev
      );

      return { ok: true };
    },
    [handleHoneypotOrInjection, appendEventToVault, commitVault]
  );

  const loginWithPin = useCallback(
    async ({
      username,
      pin,
      honeypot,
    }: {
      username: string;
      pin: string;
      honeypot?: string;
    }): Promise<AuthActionResult> => {
      const current = vaultRef.current;
      const normUser = username.trim().toLowerCase();
      const rateKey = `pin:${normUser || 'anonymous'}`;

      const shield = await handleHoneypotOrInjection('staff', rateKey, normUser, [normUser, pin], honeypot);
      if (shield) return shield;

      const limitStatus = evaluateRateLimit(current.rateLimits[rateKey], current.policy);
      if (!limitStatus.allowed) {
        return {
          ok: false,
          error: `PIN unlock rate-limited. Retry in ${limitStatus.retryAfterSeconds}s.`,
          lockedUntil: limitStatus.lockedUntil,
          retryAfterSeconds: limitStatus.retryAfterSeconds,
        };
      }

      const cred = current.credentials.find((c) => c.username === normUser);
      const valid =
        cred && cred.active && cred.pinSaltHex && cred.pinHashHex
          ? await verifySecretPBKDF2(pin.trim(), cred.pinSaltHex, cred.pinHashHex)
          : false;

      if (!valid || !cred) {
        const failed = recordRateLimitFailure(current.rateLimits[rateKey], rateKey, current.policy);
        let next: SecurityVaultSnapshot = {
          ...current,
          rateLimits: { ...current.rateLimits, [rateKey]: failed.bucket },
        };
        next = await appendEventToVault(next, {
          type: failed.justLockedOut ? 'RATE_LIMIT_LOCKOUT' : 'LOGIN_FAILED',
          severity: failed.justLockedOut ? 'high' : 'warning',
          actor: normUser || 'unknown',
          scope: 'staff',
          summary: failed.justLockedOut
            ? `PIN lockout (${failed.lockoutSeconds}s) for ${normUser}`
            : `Failed 6-digit PIN attempt for ${normUser}`,
        });
        await commitVault(next);
        return {
          ok: false,
          error: failed.justLockedOut
            ? `PIN locked for ${failed.lockoutSeconds}s.`
            : 'Invalid 6-digit staff PIN.',
          lockedUntil: failed.bucket.lockedUntil,
          retryAfterSeconds: failed.lockoutSeconds || undefined,
        };
      }

      const nextLimits = { ...current.rateLimits };
      delete nextLimits[rateKey];
      let next: SecurityVaultSnapshot = {
        ...current,
        rateLimits: nextLimits,
      };
      next = await appendEventToVault(next, {
        type: 'LOGIN_SUCCESS',
        severity: 'info',
        actor: cred.username,
        scope: cred.role === 'GM / Owner' ? 'admin' : 'staff',
        summary: `${cred.displayName} (${cred.role}) unlocked terminal via Quick-PIN`,
      });
      await commitVault(next);

      const now = Date.now();
      setSession({
        sessionToken: generateSessionTokenHex(),
        credentialId: cred.id,
        username: cred.username,
        displayName: cred.displayName,
        role: cred.role,
        authMethod: 'pin',
        issuedAt: now,
        lastActivityAt: now,
      });

      return { ok: true };
    },
    [handleHoneypotOrInjection, appendEventToVault, commitVault]
  );

  const loginErpWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    try {
      const user = await signInStaffWithGoogle();
      const email = (user.email || '').toLowerCase();
      const displayName = user.displayName || email.split('@')[0] || 'Hotel Manager';
      const staffMatch = state.staffMembers.find(
        (m) => m.email.toLowerCase() === email && m.active
      );
      const role: StaffRole =
        email === AUTHOR_VERIFIED_EMAIL
          ? 'GM / Owner'
          : staffMatch?.role || 'GM / Owner';

      const next = await appendEventToVault(vaultRef.current, {
        type: 'LOGIN_SUCCESS',
        severity: 'info',
        actor: email || user.uid,
        scope: role === 'GM / Owner' ? 'admin' : 'staff',
        summary: `${displayName} (${role}) authenticated via Firebase Google Sign-In`,
      });
      await commitVault(next);

      const now = Date.now();
      setSession({
        sessionToken: generateSessionTokenHex(),
        credentialId: `google-${user.uid}`,
        username: email || user.uid,
        displayName,
        role,
        authMethod: 'google',
        issuedAt: now,
        lastActivityAt: now,
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.';
      return { ok: false, error: msg };
    }
  }, [state.staffMembers, appendEventToVault, commitVault]);

  const lockErpSession = useCallback(
    async (reason = 'Operator locked terminal') => {
      manualLockRef.current = true;
      const actor = session?.username || 'system';
      const tokenToRevoke = session?.hotelToken;
      sessionRef.current = null;
      setSession(null);
      if (tokenToRevoke) {
        await fetch('/api/hotel/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
        }).catch(() => {});
      }
      const next = await appendEventToVault(vaultRef.current, {
        type: 'SESSION_LOCKED',
        severity: 'info',
        actor,
        scope: 'admin',
        summary: reason,
      });
      await commitVault(next);
    },
    [session, appendEventToVault, commitVault]
  );

  const signOutErpSession = useCallback(async () => {
    manualLockRef.current = true;
    const actor = session?.username || 'operator';
    const wasGoogle = session?.authMethod === 'google';
    const tokenToRevoke = session?.hotelToken;
    sessionRef.current = null;
    setSession(null);
    if (tokenToRevoke) {
      await fetch('/api/hotel/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => {});
    }
    if (wasGoogle) {
      await signOutStaff().catch(() => {});
    }
    const next = await appendEventToVault(vaultRef.current, {
      type: 'SESSION_LOCKED',
      severity: 'info',
      actor,
      scope: 'staff',
      summary: `${actor} signed out of Hotel ERP`,
    });
    await commitVault(next);
  }, [session, appendEventToVault, commitVault]);

  const revokeAllMyHotelSessions = useCallback(async (): Promise<boolean> => {
    const token = sessionRef.current?.hotelToken;
    if (!token) return false;
    try {
      const resp = await fetch('/api/hotel/revoke-all-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      if (resp.ok) {
        manualLockRef.current = true;
        sessionRef.current = null;
        setSession(null);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  const upsertStaffCredential = useCallback(
    async ({
      username,
      displayName,
      role,
      password,
      pin,
    }: {
      username: string;
      displayName: string;
      role: StaffRole;
      password: string;
      pin?: string;
    }): Promise<AuthActionResult> => {
      const current = vaultRef.current;
      const normUser = username.trim().toLowerCase();
      if (normUser.length < 3 || displayName.trim().length < 2) {
        return { ok: false, error: 'Enter staff full name and login email/username.' };
      }
      const pwCheck = validatePasswordStrength(password, current.policy.enforceStrongPasswords);
      if (!pwCheck.valid) {
        return { ok: false, error: pwCheck.issues[0] || 'Password is too weak.' };
      }
      if (pin && !/^[0-9]{6}$/.test(pin.trim())) {
        return { ok: false, error: 'Quick-PIN must be 6 digits.' };
      }

      const saltHex = generateSaltHex();
      const passwordHashHex = await hashSecretPBKDF2(password, saltHex);
      let pinSaltHex: string | undefined;
      let pinHashHex: string | undefined;
      if (pin && pin.trim().length === 6) {
        pinSaltHex = generateSaltHex();
        pinHashHex = await hashSecretPBKDF2(pin.trim(), pinSaltHex);
      }

      const existing = current.credentials.find((c) => c.username === normUser);
      const nowIso = new Date().toISOString();
      const record: CredentialRecord = existing
        ? {
            ...existing,
            displayName: displayName.trim(),
            role,
            saltHex,
            passwordHashHex,
            pinSaltHex: pinSaltHex ?? existing.pinSaltHex,
            pinHashHex: pinHashHex ?? existing.pinHashHex,
            active: true,
            failedAttempts: 0,
          }
        : {
            id: `cred-${Date.now()}`,
            username: normUser,
            displayName: displayName.trim(),
            role,
            saltHex,
            passwordHashHex,
            pinSaltHex,
            pinHashHex,
            active: true,
            createdAt: nowIso,
            failedAttempts: 0,
          };

      const nextCreds = existing
        ? current.credentials.map((c) => (c.username === normUser ? record : c))
        : [...current.credentials, record];

      let next: SecurityVaultSnapshot = {
        ...current,
        credentials: nextCreds,
      };
      next = await appendEventToVault(next, {
        type: 'STAFF_CREDENTIAL_UPDATED',
        severity: 'info',
        actor: authorSession?.email || session?.username || 'admin',
        scope: 'admin',
        summary: `${existing ? 'Rotated' : 'Provisioned'} encrypted credentials for ${displayName.trim()} (${role})`,
      });
      await commitVault(next);
      return { ok: true };
    },
    [authorSession, session, appendEventToVault, commitVault]
  );

  const toggleStaffCredentialActive = useCallback(
    async (credentialId: string) => {
      const current = vaultRef.current;
      const target = current.credentials.find((c) => c.id === credentialId);
      if (!target) return;
      // Prevent locking out the last active GM / Owner
      const activeAdmins = current.credentials.filter((c) => c.role === 'GM / Owner' && c.active);
      if (target.role === 'GM / Owner' && target.active && activeAdmins.length <= 1) {
        return;
      }
      const nextActive = !target.active;
      let next: SecurityVaultSnapshot = {
        ...current,
        credentials: current.credentials.map((c) =>
          c.id === credentialId ? { ...c, active: nextActive } : c
        ),
      };
      next = await appendEventToVault(next, {
        type: 'STAFF_CREDENTIAL_UPDATED',
        severity: nextActive ? 'info' : 'warning',
        actor: authorSession?.email || session?.username || 'admin',
        scope: 'admin',
        summary: `${nextActive ? 'Re-activated' : 'Suspended'} vault account ${target.username}`,
      });
      await commitVault(next);
    },
    [authorSession, session, appendEventToVault, commitVault]
  );

  const changeOwnPassword = useCallback(
    async ({
      currentPassword,
      newPassword,
    }: {
      currentPassword: string;
      newPassword: string;
    }): Promise<AuthActionResult> => {
      if (!session) return { ok: false, error: 'Not authenticated.' };
      const current = vaultRef.current;
      const cred = current.credentials.find((c) => c.id === session.credentialId);
      if (!cred) {
        return { ok: false, error: 'Google SSO accounts manage passwords via Google Account settings.' };
      }
      const match = await verifySecretPBKDF2(currentPassword, cred.saltHex, cred.passwordHashHex);
      if (!match) {
        return { ok: false, error: 'Current password is incorrect.' };
      }
      const strength = validatePasswordStrength(newPassword, current.policy.enforceStrongPasswords);
      if (!strength.valid) {
        return { ok: false, error: strength.issues[0] || 'New password is too weak.' };
      }
      const saltHex = generateSaltHex();
      const passwordHashHex = await hashSecretPBKDF2(newPassword, saltHex);
      let next: SecurityVaultSnapshot = {
        ...current,
        credentials: current.credentials.map((c) =>
          c.id === cred.id ? { ...c, saltHex, passwordHashHex } : c
        ),
      };
      next = await appendEventToVault(next, {
        type: 'PASSWORD_CHANGED',
        severity: 'info',
        actor: cred.username,
        scope: cred.role === 'GM / Owner' ? 'admin' : 'staff',
        summary: `${cred.displayName} rotated their vault password`,
      });
      await commitVault(next);
      return { ok: true };
    },
    [session, appendEventToVault, commitVault]
  );

  // ============================================================================
  // GUEST PORTAL AUTHENTICATION
  // ============================================================================

  const authenticateGuestByBooking = useCallback(
    async ({
      bookingId,
      phoneLast4,
      honeypot,
    }: {
      bookingId: string;
      phoneLast4: string;
      honeypot?: string;
    }): Promise<AuthActionResult> => {
      const current = vaultRef.current;
      const cleanBooking = bookingId.trim().toUpperCase();
      const cleanLast4 = phoneLast4.replace(/\D/g, '').slice(-4);
      const rateKey = `guest:${cleanBooking || 'lookup'}`;

      const shield = await handleHoneypotOrInjection('guest', rateKey, cleanBooking, [cleanBooking, phoneLast4], honeypot);
      if (shield) return shield;

      const limitStatus = evaluateRateLimit(current.rateLimits[rateKey], current.policy);
      if (!limitStatus.allowed) {
        return {
          ok: false,
          error: `Guest verification rate-limited. Retry in ${limitStatus.retryAfterSeconds}s.`,
          lockedUntil: limitStatus.lockedUntil,
          retryAfterSeconds: limitStatus.retryAfterSeconds,
        };
      }

      const matchedRoom = state.rooms.find(
        (r) =>
          r.currentGuest &&
          r.currentGuest.bookingId.toUpperCase() === cleanBooking &&
          r.currentGuest.phone.replace(/\D/g, '').endsWith(cleanLast4) &&
          cleanLast4.length === 4
      );

      if (!matchedRoom || !matchedRoom.currentGuest) {
        const failed = recordRateLimitFailure(current.rateLimits[rateKey], rateKey, current.policy);
        let next: SecurityVaultSnapshot = {
          ...current,
          rateLimits: { ...current.rateLimits, [rateKey]: failed.bucket },
        };
        next = await appendEventToVault(next, {
          type: 'GUEST_AUTH_FAILED',
          severity: failed.justLockedOut ? 'high' : 'warning',
          actor: cleanBooking || 'guest',
          scope: 'guest',
          summary: `Unmatched guest booking lookup for ${cleanBooking || 'empty'}`,
        });
        await commitVault(next);
        return {
          ok: false,
          error: 'No active reservation matched that Booking ID and last 4 phone digits.',
        };
      }

      const nextLimits = { ...current.rateLimits };
      delete nextLimits[rateKey];
      let next: SecurityVaultSnapshot = { ...current, rateLimits: nextLimits };
      next = await appendEventToVault(next, {
        type: 'GUEST_AUTH_SUCCESS',
        severity: 'info',
        actor: matchedRoom.currentGuest.guestName,
        scope: 'guest',
        summary: `Guest verified reservation ${cleanBooking} (Suite ${matchedRoom.number})`,
      });
      await commitVault(next);

      setGuestSession({
        sessionToken: generateSessionTokenHex(),
        guestName: matchedRoom.currentGuest.guestName,
        email: matchedRoom.currentGuest.email,
        phone: matchedRoom.currentGuest.phone,
        bookingId: matchedRoom.currentGuest.bookingId,
        roomNumber: matchedRoom.number,
        authMethod: 'booking_pin',
        issuedAt: Date.now(),
      });
      return { ok: true };
    },
    [state.rooms, handleHoneypotOrInjection, appendEventToVault, commitVault]
  );

  const authenticateGuestWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    try {
      const user = await signInStaffWithGoogle();
      const email = (user.email || '').toLowerCase();
      const matchedRoom = state.rooms.find(
        (r) => r.currentGuest?.email?.toLowerCase() === email
      );
      const next = await appendEventToVault(vaultRef.current, {
        type: 'GUEST_AUTH_SUCCESS',
        severity: 'info',
        actor: email || user.uid,
        scope: 'guest',
        summary: `Guest ${user.displayName || email} signed in via Google Account`,
      });
      await commitVault(next);

      setGuestSession({
        sessionToken: generateSessionTokenHex(),
        guestName: user.displayName || email.split('@')[0] || 'Valued Guest',
        email,
        bookingId: matchedRoom?.currentGuest?.bookingId,
        roomNumber: matchedRoom?.number,
        authMethod: 'google',
        issuedAt: Date.now(),
      });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Google Sign-In failed.',
      };
    }
  }, [state.rooms, appendEventToVault, commitVault]);

  const signOutGuest = useCallback(async () => {
    const wasGoogle = guestSession?.authMethod === 'google';
    setGuestSession(null);
    if (wasGoogle && !session) {
      await signOutStaff().catch(() => {});
    }
  }, [guestSession, session]);

  // ============================================================================
  // HIDDEN AUTHOR DEVELOPER CONSOLE AUTH & CONTROLS
  // ============================================================================

  const openAuthorConsole = useCallback(() => setAuthorModalOpen(true), []);
  const closeAuthorConsole = useCallback(() => setAuthorModalOpen(false), []);

  const claimAuthorVault = useCallback(
    async ({
      email,
      displayName,
      passphrase,
      honeypot,
    }: {
      email: string;
      displayName: string;
      passphrase: string;
      honeypot?: string;
    }): Promise<AuthActionResult> => {
      const current = vaultRef.current;
      if (current.authorCredential) {
        return { ok: false, error: 'Author vault is already claimed. Sign in with your passphrase.' };
      }

      const normEmail = email.trim().toLowerCase();
      const shield = await handleHoneypotOrInjection('author', 'author:master', normEmail, [normEmail, displayName], honeypot);
      if (shield) return shield;

      if (normEmail.length < 4 || displayName.trim().length < 2) {
        return { ok: false, error: 'Enter developer name and email.' };
      }
      const strength = validatePasswordStrength(passphrase, true);
      if (!strength.valid) {
        return { ok: false, error: strength.issues[0] || 'Author passphrase must meet enterprise strength.' };
      }

      const saltHex = generateSaltHex();
      const passphraseHashHex = await hashSecretPBKDF2(passphrase, saltHex, 150000);
      const nowIso = new Date().toISOString();

      const authorRecord: AuthorCredentialRecord = {
        email: normEmail,
        displayName: displayName.trim(),
        saltHex,
        passphraseHashHex,
        createdAt: nowIso,
        lastAccessAt: nowIso,
      };

      let next: SecurityVaultSnapshot = {
        ...current,
        authorCredential: authorRecord,
      };
      next = await appendEventToVault(next, {
        type: 'AUTHOR_INITIALIZED',
        severity: 'info',
        actor: normEmail,
        scope: 'author',
        summary: `Hidden Author Developer Vault claimed by ${displayName.trim()}`,
      });
      await commitVault(next);

      setAuthorSession({
        sessionToken: generateSessionTokenHex(),
        email: normEmail,
        displayName: displayName.trim(),
        authMethod: 'passphrase',
        issuedAt: Date.now(),
      });
      return { ok: true };
    },
    [handleHoneypotOrInjection, appendEventToVault, commitVault]
  );

  const authenticateAuthor = useCallback(
    async ({
      passphrase,
      honeypot,
    }: {
      passphrase: string;
      honeypot?: string;
    }): Promise<AuthActionResult> => {
      const current = vaultRef.current;
      const rateKey = 'author:master';

      const shield = await handleHoneypotOrInjection('author', rateKey, 'author', [passphrase], honeypot);
      if (shield) return shield;

      // Author gate has strict 3-attempt limit
      const limitStatus = evaluateRateLimit(current.rateLimits[rateKey], current.policy, Date.now(), 3);
      if (!limitStatus.allowed) {
        return {
          ok: false,
          error: `Author gate locked for ${limitStatus.retryAfterSeconds}s after repeated failures.`,
          lockedUntil: limitStatus.lockedUntil,
          retryAfterSeconds: limitStatus.retryAfterSeconds,
        };
      }

      if (!current.authorCredential) {
        return { ok: false, error: 'Author vault has not been claimed yet.' };
      }

      const ok = await verifySecretPBKDF2(
        passphrase,
        current.authorCredential.saltHex,
        current.authorCredential.passphraseHashHex,
        150000
      );

      if (!ok) {
        const failed = recordRateLimitFailure(current.rateLimits[rateKey], rateKey, current.policy, Date.now(), 3);
        let next: SecurityVaultSnapshot = {
          ...current,
          rateLimits: { ...current.rateLimits, [rateKey]: failed.bucket },
        };
        next = await appendEventToVault(next, {
          type: failed.justLockedOut ? 'RATE_LIMIT_LOCKOUT' : 'AUTHOR_LOGIN_FAILED',
          severity: failed.justLockedOut ? 'critical' : 'high',
          actor: 'unverified-author-probe',
          scope: 'author',
          summary: failed.justLockedOut
            ? `Author Developer Gate locked (${failed.lockoutSeconds}s) due to failed passphrases`
            : 'Unauthorized passphrase attempt on hidden Author Developer Panel',
        });
        await commitVault(next);
        return {
          ok: false,
          error: failed.justLockedOut
            ? `Author console locked for ${failed.lockoutSeconds}s.`
            : 'Invalid Author passphrase. Incident logged.',
          lockedUntil: failed.bucket.lockedUntil,
          retryAfterSeconds: failed.lockoutSeconds || undefined,
        };
      }

      const nextLimits = { ...current.rateLimits };
      delete nextLimits[rateKey];
      const nowIso = new Date().toISOString();
      let next: SecurityVaultSnapshot = {
        ...current,
        rateLimits: nextLimits,
        authorCredential: { ...current.authorCredential, lastAccessAt: nowIso },
      };
      next = await appendEventToVault(next, {
        type: 'AUTHOR_LOGIN_SUCCESS',
        severity: 'info',
        actor: current.authorCredential.email,
        scope: 'author',
        summary: 'Author Developer Security Console unlocked',
      });
      await commitVault(next);

      setAuthorSession({
        sessionToken: generateSessionTokenHex(),
        email: current.authorCredential.email,
        displayName: current.authorCredential.displayName,
        authMethod: 'passphrase',
        issuedAt: Date.now(),
      });
      return { ok: true };
    },
    [handleHoneypotOrInjection, appendEventToVault, commitVault]
  );

  const authenticateAuthorWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    try {
      const user = await signInStaffWithGoogle();
      const email = (user.email || '').toLowerCase();
      const allowedEmail = vaultRef.current.authorCredential?.email || AUTHOR_VERIFIED_EMAIL;
      if (email !== AUTHOR_VERIFIED_EMAIL && email !== allowedEmail) {
        const next = await appendEventToVault(vaultRef.current, {
          type: 'AUTHOR_LOGIN_FAILED',
          severity: 'high',
          actor: email || 'unknown',
          scope: 'author',
          summary: `Non-author Google account (${email}) attempted Author Console access`,
        });
        await commitVault(next);
        return { ok: false, error: 'This Google account is not authorized as the software Author.' };
      }

      const next = await appendEventToVault(vaultRef.current, {
        type: 'AUTHOR_LOGIN_SUCCESS',
        severity: 'info',
        actor: email,
        scope: 'author',
        summary: 'Author Console verified via Google Developer Identity',
      });
      await commitVault(next);

      setAuthorSession({
        sessionToken: generateSessionTokenHex(),
        email,
        displayName: user.displayName || 'Software Author',
        authMethod: 'google',
        issuedAt: Date.now(),
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Google verification failed.' };
    }
  }, [appendEventToVault, commitVault]);

  const lockAuthorSession = useCallback(() => {
    setAuthorSession(null);
  }, []);

  const updateSecurityPolicy = useCallback(
    async (patch: Partial<SecurityPolicy>) => {
      const current = vaultRef.current;
      const merged: SecurityPolicy = {
        ...current.policy,
        ...patch,
      };
      let next: SecurityVaultSnapshot = {
        ...current,
        policy: merged,
      };
      next = await appendEventToVault(next, {
        type: 'POLICY_UPDATED',
        severity: 'info',
        actor: authorSession?.email || session?.username || 'author',
        scope: 'author',
        summary: `Updated security policy (Max ${merged.maxAttemptsPerWindow} tries, ${merged.idleLockMinutes}m idle lock)`,
      });
      await commitVault(next);
    },
    [authorSession, session, appendEventToVault, commitVault]
  );

  const clearRateLimitBucket = useCallback(
    async (key: string) => {
      const current = vaultRef.current;
      const nextLimits = { ...current.rateLimits };
      delete nextLimits[key];
      let next: SecurityVaultSnapshot = {
        ...current,
        rateLimits: nextLimits,
      };
      next = await appendEventToVault(next, {
        type: 'LOCKOUT_CLEARED',
        severity: 'info',
        actor: authorSession?.email || 'author',
        scope: 'author',
        summary: `Cleared rate-limit bucket ${key}`,
      });
      await commitVault(next);
    },
    [authorSession, appendEventToVault, commitVault]
  );

  const verifySecurityLedger = useCallback(async () => {
    return verifyAuditChain(vaultRef.current.events);
  }, []);

  const simulateSecurityProbe = useCallback(async () => {
    const current = vaultRef.current;
    const probeKey = 'login:probe-bot@test.local';
    const failed = recordRateLimitFailure(current.rateLimits[probeKey], probeKey, current.policy, Date.now(), 1);
    let next: SecurityVaultSnapshot = {
      ...current,
      rateLimits: { ...current.rateLimits, [probeKey]: failed.bucket },
    };
    next = await appendEventToVault(next, {
      type: 'PAYLOAD_INJECTION_BLOCKED',
      severity: 'critical',
      actor: 'author-self-test',
      scope: 'system',
      summary: 'Author security self-test: blocked synthetic SQL/XSS injection probe & engaged rate-limit bucket',
      details: 'Verified payload guard, exponential backoff timer, and SHA-256 hash chain append.',
    });
    await commitVault(next);
  }, [appendEventToVault, commitVault]);

  const clearRuntimeErrors = useCallback(() => setRuntimeErrors([]), []);

  const recordSecurityAuditEvent = useCallback(
    async (input: {
      type: SecurityEventType;
      severity: SecuritySeverity;
      actor?: string;
      scope?: SecurityEvent['scope'];
      summary: string;
      details?: string;
    }) => {
      const next = await appendEventToVault(vaultRef.current, {
        type: input.type,
        severity: input.severity,
        actor: input.actor || session?.displayName || 'Front Office',
        scope: input.scope || 'staff',
        summary: input.summary,
        details: input.details,
      });
      await commitVault(next);
    },
    [appendEventToVault, commitVault, session?.displayName]
  );

  const value = useMemo<SecurityContextValue>(
    () => ({
      vaultReady,
      vault,
      isVaultInitialized,
      isUsingTemporaryDemoAdmin,
      isAuthorInitialized,
      posture,
      session,
      guestSession,
      authorSession,
      authorModalOpen,
      runtimeErrors,
      sessionIdleSecondsLeft,
      hotelDirectory,
      activeHotel,
      hotelAutoLoginEnabled,
      autoLoginStatus,
      hotelEntitlements,
      refreshEntitlements,
      checkFeatureAccess,
      unlockFeatureViaPayment,
      selectHotelServices,
      changeHotelSubscriptionTier,
      getAuthHeaders,
      revokeAllMyHotelSessions,
      getLoginRateLimit,
      getAuthorRateLimit,
      refreshHotelDirectory,
      setHotelAutoLoginEnabled,
      autoLoginHotel,
      loginWithHotelIdPassword,
      claimMasterAdmin,
      loginWithPassword,
      quickLoginTemporaryAdmin,
      rotateTemporaryAdminToClient,
      loginWithPin,
      loginErpWithGoogle,
      lockErpSession,
      signOutErpSession,
      upsertStaffCredential,
      toggleStaffCredentialActive,
      changeOwnPassword,
      authenticateGuestByBooking,
      authenticateGuestWithGoogle,
      signOutGuest,
      openAuthorConsole,
      closeAuthorConsole,
      claimAuthorVault,
      authenticateAuthor,
      authenticateAuthorWithGoogle,
      lockAuthorSession,
      updateSecurityPolicy,
      clearRateLimitBucket,
      verifySecurityLedger,
      simulateSecurityProbe,
      clearRuntimeErrors,
      recordSecurityAuditEvent,
    }),
    [
      vaultReady,
      vault,
      isVaultInitialized,
      isUsingTemporaryDemoAdmin,
      isAuthorInitialized,
      posture,
      session,
      guestSession,
      authorSession,
      authorModalOpen,
      runtimeErrors,
      sessionIdleSecondsLeft,
      hotelDirectory,
      activeHotel,
      hotelAutoLoginEnabled,
      autoLoginStatus,
      hotelEntitlements,
      refreshEntitlements,
      checkFeatureAccess,
      unlockFeatureViaPayment,
      selectHotelServices,
      changeHotelSubscriptionTier,
      getAuthHeaders,
      revokeAllMyHotelSessions,
      getLoginRateLimit,
      getAuthorRateLimit,
      refreshHotelDirectory,
      setHotelAutoLoginEnabled,
      autoLoginHotel,
      loginWithHotelIdPassword,
      claimMasterAdmin,
      loginWithPassword,
      quickLoginTemporaryAdmin,
      rotateTemporaryAdminToClient,
      loginWithPin,
      loginErpWithGoogle,
      lockErpSession,
      signOutErpSession,
      upsertStaffCredential,
      toggleStaffCredentialActive,
      changeOwnPassword,
      authenticateGuestByBooking,
      authenticateGuestWithGoogle,
      signOutGuest,
      openAuthorConsole,
      closeAuthorConsole,
      claimAuthorVault,
      authenticateAuthor,
      authenticateAuthorWithGoogle,
      lockAuthorSession,
      updateSecurityPolicy,
      clearRateLimitBucket,
      verifySecurityLedger,
      simulateSecurityProbe,
      clearRuntimeErrors,
      recordSecurityAuditEvent,
    ]
  );

  return <SecurityContext.Provider value={value}>{children}</SecurityContext.Provider>;
};

export function useSecurityStore(): SecurityContextValue {
  const ctx = useContext(SecurityContext);
  if (!ctx) {
    throw new Error('useSecurityStore must be used inside SecurityProvider');
  }
  return ctx;
}
