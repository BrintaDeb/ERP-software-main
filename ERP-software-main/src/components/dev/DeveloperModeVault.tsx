import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calculator,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Lock,
  Monitor,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import {
  BuyerPropertyKind,
  CapacityEstimatorInput,
  computeTenantMonthlyBill,
  estimateHospitalitySaasCapacity,
  formatCompactNumber,
  ManagedSaasTenant,
  SaasSubscriptionTier,
  SUBSCRIPTION_TIER_CATALOG,
  TenantBillingStatus,
} from '../../utils/saasPricingEngine';
import {
  evaluatePasswordPolicy,
  formatOtpCountdown,
} from '../../utils/smsOtpEngine';
import {
  ERP_MODEL_PRESETS,
  ErpModelPresetId,
  FEATURE_UNLOCK_CATALOG,
  isAlwaysUnlockedFeature,
  LockableFeatureKey,
} from '../../utils/featurePaywallEngine';
import { formatINR } from '../../utils/hotelLogic';
import { HotelEntitlementProfile } from '../../store/useSecurityStore';
import { DeveloperPortfolioDeck } from './DeveloperPortfolioDeck';
import { QrCodeSvg } from '../ui/QrCodeSvg';
import { formatBase32SecretReadable } from '../../utils/fortressSecurityEngine';
import {
  LOW_RAM_PROFILE_SPECS,
  LowRamProfile,
  PcAppArtifactKind,
} from '../../utils/lowEndPcAppEngine';
import { downloadGatedPcArtifact } from '../../lib/pcAppClient';

interface DeveloperModeVaultProps {
  onExitToErp: () => void;
}

interface DevVaultStatus {
  configuredViaEnv: boolean;
  claimed: boolean;
  authenticated: boolean;
  expiresAt: number | null;
  lockoutRemainingMs: number;
  failedAttempts: number;
  maxFailedAttempts: number;
  twoFactorEnabled?: boolean;
  recoveryCodesRemaining?: number;
  securityLevel?: string;
  autoLoginAllowed: boolean;
  smsProvider: 'twilio' | 'msg91' | 'sandbox-preview';
  ownerPhoneMasked: string | null;
}

interface DevSecurityLogItem {
  id: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'critical';
  category: 'AUTH' | '2FA' | 'LOCKOUT' | 'SESSION' | 'CREDENTIAL' | 'HOTEL_ISOLATION';
  summary: string;
  ip: string;
}

interface DevSecurityTelemetry {
  twoFactorEnabled: boolean;
  twoFactorEnrolledAt: string | null;
  recoveryCodesRemaining: number;
  activeDevSessionsCount: number;
  activeHotelSessionsCount: number;
  lockedIpCount: number;
  sessionGeneration: number;
  scryptCostN: number;
  securityLog: DevSecurityLogItem[];
}

interface OneTime2faKit {
  secretBase32: string;
  otpAuthUri: string;
  recoveryCodes: string[];
  reason: string;
}

interface OtpChallengeView {
  challengeId: string;
  purpose: 'developer_password' | 'hotel_password';
  targetLabel: string;
  phoneMasked: string;
  expiresAtMs: number;
  deliveryMode: 'twilio' | 'msg91' | 'sandbox-preview';
  previewOtp?: string;
}

interface OtpAuditEntry {
  id: string;
  timestamp: string;
  purpose: 'developer_password' | 'hotel_password';
  targetLabel: string;
  phoneMasked: string;
  deliveryMode: 'twilio' | 'msg91' | 'sandbox-preview';
}

const TIERS: SaasSubscriptionTier[] = ['Starter', 'Growth', 'Enterprise', 'Chain'];
const STATUSES: TenantBillingStatus[] = ['Active', 'Trial', 'Past Due', 'Suspended'];
const KINDS: BuyerPropertyKind[] = ['Hotel Only', 'Banquet Only', 'Hotel + Banquet'];

const MODULE_META: { key: keyof ManagedSaasTenant['modules']; label: string }[] = [
  { key: 'pms', label: 'PMS' },
  { key: 'pos', label: 'POS/KDS' },
  { key: 'banquet', label: 'Banquet' },
  { key: 'channels', label: 'OTA' },
  { key: 'inventory', label: 'Stores' },
  { key: 'finance', label: 'GST/Tally' },
  { key: 'aiCopilot', label: 'AI' },
];

export function DeveloperModeVault({ onExitToErp }: DeveloperModeVaultProps) {
  // Server-verified Bearer session token held strictly in React memory (never persisted to localStorage)
  const [devToken, setDevToken] = useState<string | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);
  const [vaultStatus, setVaultStatus] = useState<DevVaultStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  // Auth Gate Form State (2-Step Zero-Trust: Master Password -> RFC 6238 TOTP / Recovery Code)
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [pending2faChallenge, setPending2faChallenge] = useState<string | null>(null);
  const [totpCodeInput, setTotpCodeInput] = useState('');
  const [useRecoveryMode, setUseRecoveryMode] = useState(false);
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');

  // One-Time 2FA Setup & Recovery Codes Kit (displayed ONCE after claiming or regenerating)
  const [oneTime2faKit, setOneTime2faKit] = useState<OneTime2faKit | null>(null);

  // Fortress Security Command Center State
  const [securityTelemetry, setSecurityTelemetry] = useState<DevSecurityTelemetry | null>(null);
  const [revokeHotelTargetId, setRevokeHotelTargetId] = useState<string>('saas-t-101');
  const [fortressPwdConfirm, setFortressPwdConfirm] = useState('');
  const [pendingEnrollSecret, setPendingEnrollSecret] = useState<{ secretBase32: string; otpAuthUri: string } | null>(null);
  const [pendingEnrollCode, setPendingEnrollCode] = useState('');
  const [fortressBusy, setFortressBusy] = useState(false);

  // Unlocked Workspace State
  const [activeTab, setActiveTab] = useState<'tenants' | 'locks' | 'pricing' | 'security'>('tenants');
  const [tenants, setTenants] = useState<ManagedSaasTenant[]>([]);
  const [tenantsLoading, setTenantsLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [filterKind, setFilterKind] = useState<'All' | BuyerPropertyKind>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedTenantId, setExpandedTenantId] = useState<string | null>(null);

  // Per-Client 16-Feature Lock & Pricing Control State (Upgrade 7)
  const [lockTargetTenantId, setLockTargetTenantId] = useState<string>('saas-t-101');
  const [lockProfile, setLockProfile] = useState<HotelEntitlementProfile | null>(null);
  const [lockLoading, setLockLoading] = useState(false);

  // New Buyer Provisioning Form (with Direct Login ID, Password & Assigned ERP Model)
  const [showAddForm, setShowAddForm] = useState(false);
  const [newBizName, setNewBizName] = useState('');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newOwnerEmail, setNewOwnerEmail] = useState('');
  const [newCity, setNewCity] = useState('Kolkata');
  const [newKind, setNewKind] = useState<BuyerPropertyKind>('Hotel + Banquet');
  const [newKeys, setNewKeys] = useState('36');
  const [newHalls, setNewHalls] = useState('2');
  const [newTier, setNewTier] = useState<SaasSubscriptionTier>('Growth');
  const [newCycle, setNewCycle] = useState<'Monthly' | 'Annual'>('Monthly');
  const [newAdminUsername, setNewAdminUsername] = useState('');
  const [newInitialPassword, setNewInitialPassword] = useState('');
  const [showNewInitialPassword, setShowNewInitialPassword] = useState(false);
  const [newErpModelId, setNewErpModelId] = useState<Exclude<ErpModelPresetId, 'custom'>>('front_office_base');

  // Direct Hotel Credential & ERP Model Assignment Panel
  const [assignTenantId, setAssignTenantId] = useState<string>('saas-t-101');
  const [assignUsername, setAssignUsername] = useState<string>('');
  const [assignPassword, setAssignPassword] = useState<string>('');
  const [showAssignPassword, setShowAssignPassword] = useState(false);
  const [assignErpModelId, setAssignErpModelId] = useState<Exclude<ErpModelPresetId, 'custom'>>('front_office_base');
  const [assignSaving, setAssignSaving] = useState(false);
  const [lockCategoryFilter, setLockCategoryFilter] = useState<string>('All');
  const [lockSearchQuery, setLockSearchQuery] = useState<string>('');

  // SMS OTP Password Reset Console State (for BOTH Hotels/Banquets & Developer Mode)
  const [otpPurpose, setOtpPurpose] = useState<'hotel_password' | 'developer_password'>('hotel_password');
  const [otpTargetTenantId, setOtpTargetTenantId] = useState<string>('');
  const [otpAdminUsername, setOtpAdminUsername] = useState<string>('');
  const [otpPhoneInput, setOtpPhoneInput] = useState<string>('');
  const [otpChallenge, setOtpChallenge] = useState<OtpChallengeView | null>(null);
  const [otpCodeInput, setOtpCodeInput] = useState<string>('');
  const [otpNewPassword, setOtpNewPassword] = useState<string>('');
  const [otpConfirmPassword, setOtpConfirmPassword] = useState<string>('');
  const [showOtpNewPassword, setShowOtpNewPassword] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpSuccess, setOtpSuccess] = useState<string | null>(null);
  const [otpRemainingSec, setOtpRemainingSec] = useState<number>(0);
  const [otpAuditLogs, setOtpAuditLogs] = useState<OtpAuditEntry[]>([]);

  // Capacity & Subscription Pricing Estimator State
  const [estimator, setEstimator] = useState<CapacityEstimatorInput>({
    propertyKind: 'Hotel + Banquet',
    propertyCount: 1,
    roomKeysPerProperty: 40,
    banquetHallsPerProperty: 2,
    avgOccupancyPct: 72,
    banquetEventsPerMonth: 14,
    dailyPosOrdersPerProperty: 65,
    aiCopilotEnabled: true,
  });

  const estimate = useMemo(() => estimateHospitalitySaasCapacity(estimator), [estimator]);
  const otpPwdPolicy = useMemo(() => evaluatePasswordPolicy(otpNewPassword), [otpNewPassword]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  const fetchVaultStatus = useCallback(
    async (tokenOverride?: string | null) => {
      try {
        const headers: Record<string, string> = {};
        const activeTok = tokenOverride !== undefined ? tokenOverride : devToken;
        if (activeTok) headers.Authorization = `Bearer ${activeTok}`;
        const res = await fetch('/api/dev/status', { headers });
        const data = (await res.json()) as DevVaultStatus;
        setVaultStatus(data);

        if (activeTok && !data.authenticated) {
          setDevToken(null);
          setSessionExpiresAt(null);
        }
      } catch {
        setAuthError('Unable to reach Developer Vault server endpoint.');
      } finally {
        setStatusLoading(false);
      }
    },
    [devToken]
  );

  const loadProtectedData = useCallback(
    async (token: string) => {
      setTenantsLoading(true);
      try {
        const [tenantsRes, auditRes, secRes] = await Promise.all([
          fetch('/api/dev/tenants', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/dev/otp/audit', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/dev/security/audit', { headers: { Authorization: `Bearer ${token}` } }),
        ]);

        if (tenantsRes.status === 401) {
          setDevToken(null);
          setSessionExpiresAt(null);
          setAuthError('Developer session expired or revoked. Please re-authenticate.');
          return;
        }
        const tData = (await tenantsRes.json()) as { tenants?: ManagedSaasTenant[] };
        const loadedTenants = Array.isArray(tData.tenants) ? tData.tenants : [];
        setTenants(loadedTenants);
        if (loadedTenants.length > 0 && !otpTargetTenantId) {
          setOtpTargetTenantId(loadedTenants[0].id);
          setOtpAdminUsername(
            loadedTenants[0].adminCredential?.adminUsername || loadedTenants[0].ownerEmail
          );
          setAssignTenantId(loadedTenants[0].id);
          setAssignUsername(
            loadedTenants[0].adminCredential?.adminUsername || loadedTenants[0].ownerEmail
          );
          setRevokeHotelTargetId(loadedTenants[0].id);
        }
        if (auditRes.ok) {
          const aData = (await auditRes.json()) as { logs?: OtpAuditEntry[] };
          setOtpAuditLogs(Array.isArray(aData.logs) ? aData.logs : []);
        }
        if (secRes.ok) {
          const sData = (await secRes.json()) as DevSecurityTelemetry;
          setSecurityTelemetry(sData);
        }
      } catch {
        showToast('Failed to fetch SaaS buyer directory.');
      } finally {
        setTenantsLoading(false);
      }
    },
    [otpTargetTenantId, showToast]
  );

  const loadTenantLockProfile = useCallback(
    async (hotelId: string, tokenOverride?: string | null) => {
      const tok = tokenOverride ?? devToken;
      if (!tok) return;
      setLockLoading(true);
      try {
        const resp = await fetch(`/api/entitlements/${encodeURIComponent(hotelId)}`, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${tok}` },
        });
        if (!resp.ok) return;
        const data = (await resp.json()) as HotelEntitlementProfile;
        setLockProfile(data);
      } finally {
        setLockLoading(false);
      }
    },
    [devToken]
  );

  useEffect(() => {
    if (devToken && lockTargetTenantId) {
      void loadTenantLockProfile(lockTargetTenantId, devToken);
    }
  }, [devToken, lockTargetTenantId, loadTenantLockProfile]);

  const mutateTenantEntitlements = async (payload: Record<string, unknown>, message: string) => {
    if (!devToken || !lockTargetTenantId) return;
    const resp = await fetch(
      `/api/dev/tenants/${encodeURIComponent(lockTargetTenantId)}/entitlements`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify(payload),
      }
    );
    if (resp.ok) {
      const updated = (await resp.json()) as HotelEntitlementProfile;
      setLockProfile(updated);
      showToast(message);
      await loadProtectedData(devToken);
    } else {
      showToast('Failed to update client module locks.');
    }
  };

  const [pcAccessBusy, setPcAccessBusy] = useState(false);

  const mutatePcDeploymentAccess = async (
    payload: {
      granted?: boolean;
      lowRamProfile?: LowRamProfile;
      maxPcTerminals?: number;
      rotateCode?: boolean;
    },
    message: string
  ) => {
    if (!devToken || !lockTargetTenantId) return;
    setPcAccessBusy(true);
    try {
      const resp = await fetch(
        `/api/dev/tenants/${encodeURIComponent(lockTargetTenantId)}/pc-deployment-access`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${devToken}`,
          },
          body: JSON.stringify(payload),
        }
      );
      const data = (await resp.json()) as {
        ok?: boolean;
        entitlements?: HotelEntitlementProfile;
        error?: string;
      };
      if (resp.ok && data.ok && data.entitlements) {
        setLockProfile(data.entitlements);
        showToast(message);
        await loadProtectedData(devToken);
      } else {
        showToast(data.error || 'Failed to update Low-End PC deployment access.');
      }
    } finally {
      setPcAccessBusy(false);
    }
  };

  const handleDownloadDevPcArtifact = async (artifact: PcAppArtifactKind) => {
    if (!devToken || !lockTargetTenantId) return;
    const res = await downloadGatedPcArtifact({
      artifact,
      hotelId: lockTargetTenantId,
      token: devToken,
      origin: window.location.origin,
    });
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    showToast(`Delivered Low-End PC package file: ${res.filename}`);
    await loadTenantLockProfile(lockTargetTenantId, devToken);
    await loadProtectedData(devToken);
  };

  const handleDownloadSaasLicenseInvoice = () => {
    if (!lockProfile) return;
    const unlockedSpecs = FEATURE_UNLOCK_CATALOG.filter((s) => lockProfile.entitlements[s.key]);
    const gst = Math.round(lockProfile.monthlyTotalInr * 0.18);
    const lines = [
      `=============================================================`,
      `SAAS MODULE LICENSE & SUBSCRIPTION INVOICE`,
      `=============================================================`,
      `Client Property:  ${lockProfile.businessName}`,
      `License Key:      ${lockProfile.licenseKey}`,
      `Status / Tier:    ${lockProfile.subscriptionStatus} · ${lockProfile.tier}`,
      `Auto-Renew:       ${lockProfile.autoRenew ? 'Enabled' : 'Disabled'} · Renewal: ${lockProfile.renewalDate}`,
      `-------------------------------------------------------------`,
      `UNLOCKED SERVICES (${unlockedSpecs.length}/${lockProfile.totalFeatures}):`,
      ...unlockedSpecs.map(
        (s) =>
          `  - ${s.label.padEnd(42)} ${isAlwaysUnlockedFeature(s.key) ? 'Always Included' : `Included in ${lockProfile.tier} Plan`}`
      ),
      `-------------------------------------------------------------`,
      `Plan Subscription: ${formatINR(lockProfile.monthlyTotalInr)} / month`,
      `GST (18%):         ${formatINR(gst)}`,
      `GRAND TOTAL:       ${formatINR(lockProfile.monthlyTotalInr + gst)} / month`,
      `Annual Prepaid (20% off): ${formatINR(lockProfile.annualTotalInr)} + GST`,
      `=============================================================`,
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `saas-invoice-${lockProfile.licenseKey.toLowerCase()}.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Run initial Zero-Trust status check (never auto-authenticates without credentials)
  useEffect(() => {
    void fetchVaultStatus(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (devToken) {
      void loadProtectedData(devToken);
    }
  }, [devToken, loadProtectedData]);

  // Live OTP 1-second expiry countdown
  useEffect(() => {
    if (!otpChallenge) {
      setOtpRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((otpChallenge.expiresAtMs - Date.now()) / 1000));
      setOtpRemainingSec(rem);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [otpChallenge]);

  // Password strength checklist for first-run setup (12+ chars Fortress standard)
  const pwdChecks = useMemo(
    () => ({
      length: passwordInput.length >= 12,
      upper: /[A-Z]/.test(passwordInput),
      lower: /[a-z]/.test(passwordInput),
      digit: /[0-9]/.test(passwordInput),
      symbol: /[^A-Za-z0-9]/.test(passwordInput),
      match: passwordInput.length > 0 && passwordInput === confirmPasswordInput,
    }),
    [passwordInput, confirmPasswordInput]
  );

  const handleFirstRunSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (passwordInput !== confirmPasswordInput) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/dev/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = (await res.json()) as {
        token?: string;
        expiresAt?: number;
        totpSetup?: { secretBase32: string; otpAuthUri: string; recoveryCodes: string[] };
        twoFactor?: { secretBase32: string; otpAuthUri: string };
        recoveryCodes?: string[];
        error?: string;
      };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Could not initialize Developer Vault.');
        await fetchVaultStatus(null);
        return;
      }
      setDevToken(data.token);
      setSessionExpiresAt(data.expiresAt ?? null);
      setPasswordInput('');
      setConfirmPasswordInput('');
      const setupKit = data.totpSetup
        ? {
            secretBase32: data.totpSetup.secretBase32,
            otpAuthUri: data.totpSetup.otpAuthUri,
            recoveryCodes: Array.isArray(data.totpSetup.recoveryCodes) ? data.totpSetup.recoveryCodes : [],
          }
        : data.twoFactor && Array.isArray(data.recoveryCodes)
        ? {
            secretBase32: data.twoFactor.secretBase32,
            otpAuthUri: data.twoFactor.otpAuthUri,
            recoveryCodes: data.recoveryCodes,
          }
        : null;
      if (setupKit) {
        setOneTime2faKit({
          ...setupKit,
          reason: 'Save this Authenticator Key & 8 Single-Use Emergency Recovery Codes NOW — they will not be shown again.',
        });
      }
      await fetchVaultStatus(data.token);
    } catch {
      setAuthError('Server error while claiming Developer Vault.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleVaultLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/dev/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        requires2fa?: boolean;
        challengeToken?: string;
        token?: string;
        expiresAt?: number;
        error?: string;
      };
      if (!res.ok) {
        setAuthError(data.error || 'Authentication failed.');
        await fetchVaultStatus(null);
        return;
      }
      if (data.requires2fa && data.challengeToken) {
        setPending2faChallenge(data.challengeToken);
        setTotpCodeInput('');
        setRecoveryCodeInput('');
        setUseRecoveryMode(false);
        setPasswordInput('');
        setAuthError(null);
        return;
      }
      if (!data.token) {
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      setDevToken(data.token);
      setSessionExpiresAt(data.expiresAt ?? null);
      setPasswordInput('');
      await fetchVaultStatus(data.token);
    } catch {
      setAuthError('Unable to verify password with server.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleVerify2faSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending2faChallenge) return;
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/dev/verify-2fa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: pending2faChallenge,
          ...(useRecoveryMode
            ? { recoveryCode: recoveryCodeInput.trim() }
            : { totpCode: totpCodeInput.trim() }),
        }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        token?: string;
        expiresAt?: number;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setAuthError(data.error || '2FA verification failed.');
        if (res.status === 429) {
          setPending2faChallenge(null);
        }
        await fetchVaultStatus(null);
        return;
      }
      setDevToken(data.token);
      setSessionExpiresAt(data.expiresAt ?? null);
      setPending2faChallenge(null);
      setTotpCodeInput('');
      setRecoveryCodeInput('');
      await fetchVaultStatus(data.token);
    } catch {
      setAuthError('Unable to reach server for 2FA verification.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLockVault = async () => {
    const token = devToken;
    setDevToken(null);
    setSessionExpiresAt(null);
    setPending2faChallenge(null);
    setTenants([]);
    setOtpChallenge(null);
    if (token) {
      try {
        await fetch('/api/dev/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // ignore network errors on logout
      }
    }
    await fetchVaultStatus(null);
  };

  const handlePanicRevokeAllDevSessions = async () => {
    if (!devToken) return;
    setFortressBusy(true);
    try {
      const res = await fetch('/api/dev/revoke-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        setDevToken(null);
        setSessionExpiresAt(null);
        setTenants([]);
        setOneTime2faKit(null);
        setAuthError('Panic Kill-Switch executed: All Developer Vault sessions have been invalidated.');
        await fetchVaultStatus(null);
      }
    } finally {
      setFortressBusy(false);
    }
  };

  const handleRevokeHotelSessions = async () => {
    if (!devToken || !revokeHotelTargetId) return;
    setFortressBusy(true);
    try {
      const res = await fetch(
        `/api/dev/tenants/${encodeURIComponent(revokeHotelTargetId)}/revoke-sessions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${devToken}`,
          },
          body: JSON.stringify({}),
        }
      );
      const data = (await res.json()) as { ok?: boolean; businessName?: string; revokedCount?: number; error?: string };
      if (res.ok && data.ok) {
        showToast(
          `Force-revoked ${data.revokedCount ?? 0} active session(s) for ${data.businessName || revokeHotelTargetId}.`
        );
        await loadProtectedData(devToken);
      } else {
        showToast(data.error || 'Could not revoke hotel sessions.');
      }
    } finally {
      setFortressBusy(false);
    }
  };

  const handleStart2faRotate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken || !fortressPwdConfirm) return;
    setFortressBusy(true);
    try {
      const res = await fetch('/api/dev/2fa/enroll', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({ currentPassword: fortressPwdConfirm }),
      });
      const data = (await res.json()) as { secretBase32?: string; otpAuthUri?: string; error?: string };
      if (!res.ok || !data.secretBase32 || !data.otpAuthUri) {
        showToast(data.error || 'Could not initialize 2FA key rotation.');
        return;
      }
      setPendingEnrollSecret({ secretBase32: data.secretBase32, otpAuthUri: data.otpAuthUri });
      setPendingEnrollCode('');
    } finally {
      setFortressBusy(false);
    }
  };

  const handleConfirm2faRotate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken || !pendingEnrollSecret || !pendingEnrollCode.trim()) return;
    setFortressBusy(true);
    try {
      const res = await fetch('/api/dev/2fa/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({ code: pendingEnrollCode.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; recoveryCodes?: string[]; error?: string };
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Invalid 6-digit authenticator code.');
        return;
      }
      setOneTime2faKit({
        secretBase32: pendingEnrollSecret.secretBase32,
        otpAuthUri: pendingEnrollSecret.otpAuthUri,
        recoveryCodes: data.recoveryCodes || [],
        reason: 'Authenticator 2FA rotated & 8 fresh single-use recovery codes issued.',
      });
      setPendingEnrollSecret(null);
      setPendingEnrollCode('');
      setFortressPwdConfirm('');
      showToast('RFC 6238 TOTP 2FA confirmed & active.');
      await loadProtectedData(devToken);
    } finally {
      setFortressBusy(false);
    }
  };

  const handleRegenerateRecoveryCodes = async () => {
    if (!devToken || !fortressPwdConfirm) {
      showToast('Enter your current Master Password to regenerate recovery codes.');
      return;
    }
    setFortressBusy(true);
    try {
      const res = await fetch('/api/dev/2fa/regenerate-recovery', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({ currentPassword: fortressPwdConfirm }),
      });
      const data = (await res.json()) as { ok?: boolean; recoveryCodes?: string[]; error?: string };
      if (!res.ok || !data.ok || !data.recoveryCodes) {
        showToast(data.error || 'Could not regenerate recovery codes.');
        return;
      }
      setOneTime2faKit({
        secretBase32: '',
        otpAuthUri: '',
        recoveryCodes: data.recoveryCodes,
        reason: 'Previous recovery codes invalidated. Store these 8 new single-use emergency codes securely.',
      });
      setFortressPwdConfirm('');
      showToast('Generated 8 fresh single-use emergency recovery codes.');
      await loadProtectedData(devToken);
    } finally {
      setFortressBusy(false);
    }
  };

  const handleDownloadRecoveryKit = (kit: OneTime2faKit) => {
    const lines = [
      '====================================================================',
      'HOTELOS DEVELOPER VAULT — EMERGENCY 2FA & RECOVERY KIT',
      'Keep offline in a password manager or printed vault. Never share.',
      '====================================================================',
      ...(kit.secretBase32
        ? [
            `TOTP Base32 Secret: ${formatBase32SecretReadable(kit.secretBase32)}`,
            `Authenticator URI:  ${kit.otpAuthUri}`,
            '--------------------------------------------------------------------',
          ]
        : []),
      'SINGLE-USE RECOVERY CODES (each code works exactly ONCE):',
      ...kit.recoveryCodes.map((c, idx) => `  ${idx + 1}. ${c}`),
      '====================================================================',
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hotelos-dev-vault-recovery-codes-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openHotelOtpReset = (tenant: ManagedSaasTenant) => {
    setOtpPurpose('hotel_password');
    setOtpTargetTenantId(tenant.id);
    setOtpAdminUsername(tenant.adminCredential?.adminUsername || tenant.ownerEmail);
    setOtpChallenge(null);
    setOtpCodeInput('');
    setOtpNewPassword('');
    setOtpConfirmPassword('');
    setOtpError(null);
    setOtpSuccess(null);
    setActiveTab('security');
  };

  const handleRequestSmsOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken) return;
    setOtpError(null);
    setOtpSuccess(null);
    setOtpSending(true);
    try {
      const res = await fetch('/api/dev/otp/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({
          purpose: otpPurpose,
          phone: otpPhoneInput.trim(),
          ...(otpPurpose === 'hotel_password' ? { tenantId: otpTargetTenantId } : {}),
        }),
      });
      const data = (await res.json()) as {
        challengeId?: string;
        purpose?: 'developer_password' | 'hotel_password';
        targetLabel?: string;
        phoneMasked?: string;
        expiresInSeconds?: number;
        deliveryMode?: 'twilio' | 'msg91' | 'sandbox-preview';
        previewOtp?: string;
        error?: string;
      };
      if (!res.ok || !data.challengeId) {
        setOtpError(data.error || 'Unable to send SMS OTP.');
        return;
      }
      setOtpChallenge({
        challengeId: data.challengeId,
        purpose: data.purpose || otpPurpose,
        targetLabel: data.targetLabel || 'Target Account',
        phoneMasked: data.phoneMasked || '••••',
        expiresAtMs: Date.now() + (data.expiresInSeconds || 300) * 1000,
        deliveryMode: data.deliveryMode || 'sandbox-preview',
        previewOtp: data.previewOtp,
      });
      setOtpCodeInput('');
    } catch {
      setOtpError('Server error requesting SMS OTP.');
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOtpAndChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken || !otpChallenge) return;
    setOtpError(null);
    setOtpSuccess(null);

    if (otpNewPassword !== otpConfirmPassword) {
      setOtpError('New password and confirmation do not match.');
      return;
    }
    if (!otpPwdPolicy.valid) {
      setOtpError(otpPwdPolicy.error || 'New password does not meet security policy.');
      return;
    }

    setOtpVerifying(true);
    try {
      const res = await fetch('/api/dev/otp/verify-and-reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({
          challengeId: otpChallenge.challengeId,
          otp: otpCodeInput.trim(),
          newPassword: otpNewPassword,
          ...(otpChallenge.purpose === 'hotel_password'
            ? { adminUsername: otpAdminUsername.trim() }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        targetLabel?: string;
        phoneMasked?: string;
        tenant?: ManagedSaasTenant;
        auditEntry?: OtpAuditEntry;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setOtpError(data.error || 'OTP verification failed.');
        return;
      }

      if (data.tenant) {
        setTenants((prev) => prev.map((t) => (t.id === data.tenant!.id ? data.tenant! : t)));
      }
      if (data.auditEntry) {
        setOtpAuditLogs((prev) => [data.auditEntry!, ...prev].slice(0, 30));
      }
      setOtpChallenge(null);
      setOtpCodeInput('');
      setOtpNewPassword('');
      setOtpConfirmPassword('');
      const msg = `SMS OTP verified (${data.phoneMasked}) — password updated & scrypt-hashed for ${data.targetLabel}.`;
      setOtpSuccess(msg);
      showToast(msg);
      await fetchVaultStatus(devToken);
    } catch {
      setOtpError('Server error verifying SMS OTP.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken || !newBizName.trim()) return;
    try {
      const res = await fetch('/api/dev/tenants', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({
          businessName: newBizName.trim(),
          ownerName: newOwnerName.trim() || 'Property Owner',
          ownerEmail: newOwnerEmail.trim() || 'owner@hotel.in',
          adminUsername: newAdminUsername.trim() || newOwnerEmail.trim() || 'owner@hotel.in',
          initialPassword: newInitialPassword,
          erpModelId: newErpModelId,
          city: newCity.trim() || 'Kolkata',
          propertyKind: newKind,
          roomKeys: Number(newKeys) || 0,
          banquetHalls: Number(newHalls) || 0,
          tier: newTier,
          billingCycle: newCycle,
        }),
      });
      const data = (await res.json()) as { tenant?: ManagedSaasTenant; error?: string };
      if (!res.ok || !data.tenant) {
        showToast(data.error || 'Could not provision tenant.');
        return;
      }
      setTenants((prev) => [data.tenant!, ...prev]);
      setLockTargetTenantId(data.tenant.id);
      setAssignTenantId(data.tenant.id);
      setAssignUsername(data.tenant.adminCredential?.adminUsername || data.tenant.ownerEmail);
      setNewBizName('');
      setNewOwnerName('');
      setNewOwnerEmail('');
      setNewAdminUsername('');
      setNewInitialPassword('');
      setShowAddForm(false);
      showToast(
        `Provisioned ${data.tenant.businessName} (${data.tenant.licenseKey}) with ${data.tenant.assignedErpModelLabel || 'assigned ERP model'}.`
      );
    } catch {
      showToast('Failed to provision buyer license.');
    }
  };

  const handleAssignHotelCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devToken || !assignTenantId) return;
    setAssignSaving(true);
    try {
      const res = await fetch(`/api/dev/tenants/${encodeURIComponent(assignTenantId)}/credentials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({
          adminUsername: assignUsername.trim(),
          password: assignPassword,
          erpModelId: assignErpModelId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        tenant?: ManagedSaasTenant;
        entitlements?: HotelEntitlementProfile;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.tenant) {
        showToast(data.error || 'Could not assign hotel credentials & ERP model.');
        return;
      }
      setTenants((prev) => prev.map((t) => (t.id === data.tenant!.id ? data.tenant! : t)));
      if (data.entitlements && lockTargetTenantId === data.tenant.id) {
        setLockProfile(data.entitlements);
      }
      setAssignPassword('');
      showToast(
        `Assigned login & ${data.tenant.assignedErpModelLabel || 'ERP model'} to ${data.tenant.businessName} (Front Office PMS always unlocked).`
      );
    } catch {
      showToast('Network error saving hotel credentials.');
    } finally {
      setAssignSaving(false);
    }
  };

  const handlePatchTenant = async (
    id: string,
    patch: Partial<Pick<ManagedSaasTenant, 'tier' | 'status' | 'billingCycle' | 'modules' | 'usage'>>
  ) => {
    if (!devToken) return;
    try {
      const res = await fetch(`/api/dev/tenants/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { tenant?: ManagedSaasTenant; error?: string };
      if (!res.ok || !data.tenant) {
        showToast(data.error || 'Update failed.');
        return;
      }
      setTenants((prev) => prev.map((t) => (t.id === id ? data.tenant! : t)));
      showToast(`Updated ${data.tenant.businessName}.`);
    } catch {
      showToast('Network error updating tenant.');
    }
  };

  const handleDeleteTenant = async (id: string, name: string) => {
    if (!devToken) return;
    try {
      const res = await fetch(`/api/dev/tenants/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${devToken}` },
      });
      if (!res.ok) {
        showToast('Could not remove tenant.');
        return;
      }
      setTenants((prev) => prev.filter((t) => t.id !== id));
      showToast(`Removed ${name} from active registry.`);
    } catch {
      showToast('Network error removing tenant.');
    }
  };

  const handleExportBillingJson = () => {
    const payload = tenants.map((t) => ({
      licenseKey: t.licenseKey,
      businessName: t.businessName,
      propertyKind: t.propertyKind,
      tier: t.tier,
      status: t.status,
      usage: t.usage,
      invoice: computeTenantMonthlyBill(t),
    }));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `saas-hotel-banquet-billing-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported SaaS billing & usage ledger JSON.');
  };

  // Portfolio Aggregates
  const portfolioStats = useMemo(() => {
    let activeMrr = 0;
    let totalOverages = 0;
    let totalMau = 0;
    let totalDbOps = 0;
    let activeCount = 0;
    let suspendedCount = 0;
    for (const t of tenants) {
      const bill = computeTenantMonthlyBill(t);
      if (t.status === 'Active' || t.status === 'Past Due') {
        activeMrr += bill.baseSubscriptionInr;
        totalOverages += bill.totalUsageOverageInr;
      }
      if (t.status === 'Active') activeCount++;
      if (t.status === 'Suspended') suspendedCount++;
      totalMau += t.usage.monthlyActiveUsers;
      totalDbOps += t.usage.dbReads + t.usage.dbWrites;
    }
    return { activeMrr, totalOverages, totalMau, totalDbOps, activeCount, suspendedCount };
  }, [tenants]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenants.filter((t) => {
      if (filterKind !== 'All' && t.propertyKind !== filterKind) return false;
      if (!q) return true;
      return (
        t.businessName.toLowerCase().includes(q) ||
        t.city.toLowerCase().includes(q) ||
        t.licenseKey.toLowerCase().includes(q) ||
        t.ownerName.toLowerCase().includes(q)
      );
    });
  }, [tenants, filterKind, searchQuery]);

  const sessionMinsLeft = sessionExpiresAt
    ? Math.max(0, Math.ceil((sessionExpiresAt - Date.now()) / 60_000))
    : 0;

  // =========================================================================
  // LOCKED VIEW: ZERO-TRUST FORTRESS GATE (scrypt N=32768 + RFC 6238 TOTP 2FA)
  // =========================================================================
  if (!devToken) {
    const needsFirstRunClaim = vaultStatus ? !vaultStatus.claimed && !vaultStatus.configuredViaEnv : false;
    const isLockedOut = (vaultStatus?.lockoutRemainingMs ?? 0) > 0;
    const lockoutSecs = Math.ceil((vaultStatus?.lockoutRemainingMs ?? 0) / 1000);

    return (
      <div
        data-testid="developer-vault-gate"
        className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex flex-col justify-between p-6"
      >
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-white text-[#09090B] flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight">Developer Mode Fortress Vault</p>
              <p className="text-[11px] text-[#A1A1AA]">
                Zero-Trust Owner SaaS Licensing, 2FA Hardware Shield &amp; Tenant Isolation
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="dev-exit-erp-btn"
            onClick={onExitToErp}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 text-xs text-[#E4E4E7] hover:bg-white/10"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return to Hotel ERP
          </button>
        </header>

        <main className="max-w-md w-full mx-auto my-10 bg-[#121215] border border-white/15 rounded-2xl p-7 space-y-5 shadow-2xl">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5" />
              Zero-Trust scrypt (N=32768) + TOTP 2FA + UA-Bound Token
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-white">
              {statusLoading
                ? 'Checking Fortress Vault Status…'
                : pending2faChallenge
                  ? 'Step 2 · Two-Factor Verification'
                  : needsFirstRunClaim
                    ? 'Claim Fortress Master Password'
                    : 'Unlock Developer Vault'}
            </h1>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              {pending2faChallenge
                ? 'Master password verified. Enter the live 6-digit code from your Authenticator app or a single-use recovery code.'
                : needsFirstRunClaim
                  ? 'Create a 12+ character master password. On setup, an RFC 6238 Authenticator 2FA key and 8 single-use emergency recovery codes will be generated.'
                  : 'Passwordless auto-login is permanently disabled for the Developer Vault. Authenticate with your Master Password and 2FA.'}
            </p>
          </div>

          {!statusLoading && pending2faChallenge ? (
            <form onSubmit={handleVerify2faSubmit} className="space-y-4" data-testid="dev-2fa-form">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#09090B] border border-white/10 text-xs">
                <button
                  type="button"
                  data-testid="dev-2fa-mode-totp"
                  onClick={() => {
                    setUseRecoveryMode(false);
                    setAuthError(null);
                  }}
                  className={`py-1.5 rounded font-medium ${
                    !useRecoveryMode ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  6-Digit TOTP Code
                </button>
                <button
                  type="button"
                  data-testid="dev-2fa-mode-recovery"
                  onClick={() => {
                    setUseRecoveryMode(true);
                    setAuthError(null);
                  }}
                  className={`py-1.5 rounded font-medium ${
                    useRecoveryMode ? 'bg-white text-[#09090B]' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  Recovery Code
                </button>
              </div>

              {!useRecoveryMode ? (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#D4D4D8]">
                    Authenticator 6-Digit Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    data-testid="dev-2fa-totp-input"
                    value={totpCodeInput}
                    onChange={(e) => setTotpCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    autoFocus
                    required
                    className="w-full px-3 py-3 rounded-lg bg-[#09090B] border border-white/20 text-center font-mono text-xl tracking-[0.4em] text-white focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#D4D4D8]">
                    Single-Use Recovery Code (XXXX-XXXX-XXXX)
                  </label>
                  <input
                    type="text"
                    data-testid="dev-2fa-recovery-input"
                    value={recoveryCodeInput}
                    onChange={(e) => setRecoveryCodeInput(e.target.value.toUpperCase())}
                    placeholder="XXXX-XXXX-XXXX"
                    autoFocus
                    required
                    className="w-full px-3 py-2.5 rounded-lg bg-[#09090B] border border-white/20 text-center font-mono text-sm tracking-widest text-white focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              )}

              {authError && (
                <div
                  data-testid="dev-auth-error"
                  className="p-2.5 rounded bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPending2faChallenge(null);
                    setAuthError(null);
                  }}
                  className="px-3 py-2.5 rounded-lg border border-white/15 text-xs text-[#D4D4D8] hover:bg-white/10"
                >
                  Back
                </button>
                <button
                  type="submit"
                  data-testid="dev-2fa-submit"
                  disabled={authSubmitting}
                  className="flex-1 py-2.5 rounded-lg bg-emerald-400 text-[#09090B] text-xs font-semibold uppercase tracking-wider hover:bg-emerald-300 disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {authSubmitting ? 'Verifying 2FA…' : 'Verify & Open Fortress'}
                </button>
              </div>
            </form>
          ) : !statusLoading && needsFirstRunClaim ? (
            <form onSubmit={handleFirstRunSetup} className="space-y-4" data-testid="dev-setup-form">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-[#D4D4D8]">
                  Create Fortress Master Password (12+ chars)
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    data-testid="dev-setup-password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Min 12 chars, upper/lower/number/symbol"
                    autoComplete="new-password"
                    required
                    className="w-full px-3 py-2.5 pr-10 rounded bg-[#09090B] border border-white/20 text-sm text-white focus:border-emerald-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-2.5 top-2.5 text-[#A1A1AA] hover:text-white"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-[#D4D4D8]">
                  Confirm Master Password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  data-testid="dev-setup-confirm"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="Re-enter master password"
                  autoComplete="new-password"
                  required
                  className="w-full px-3 py-2.5 rounded bg-[#09090B] border border-white/20 text-sm text-white focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-[#09090B] border border-white/10 rounded p-3">
                {[
                  { ok: pwdChecks.length, label: '12+ characters' },
                  { ok: pwdChecks.upper, label: 'Uppercase (A-Z)' },
                  { ok: pwdChecks.lower, label: 'Lowercase (a-z)' },
                  { ok: pwdChecks.digit, label: 'Number (0-9)' },
                  { ok: pwdChecks.symbol, label: 'Symbol (!@#$)' },
                  { ok: pwdChecks.match, label: 'Passwords match' },
                ].map((rule) => (
                  <div
                    key={rule.label}
                    className={`flex items-center gap-1.5 ${rule.ok ? 'text-emerald-400' : 'text-[#71717A]'}`}
                  >
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    <span>{rule.label}</span>
                  </div>
                ))}
              </div>

              {authError && (
                <div
                  data-testid="dev-auth-error"
                  className="p-2.5 rounded bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                data-testid="dev-setup-submit"
                disabled={authSubmitting}
                className="w-full py-2.5 rounded bg-white text-[#09090B] text-xs font-semibold uppercase tracking-wider hover:bg-[#E4E4E7] disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <KeyRound className="w-4 h-4" />
                {authSubmitting ? 'Securing Vault & Generating 2FA…' : 'Claim Fortress Vault & Generate 2FA'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVaultLogin} className="space-y-4" data-testid="dev-login-form">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-[#D4D4D8]">
                  Step 1 · Developer Master Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    data-testid="dev-login-password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Enter master password"
                    autoComplete="current-password"
                    disabled={isLockedOut}
                    required
                    className="w-full px-3 py-2.5 pr-10 rounded bg-[#09090B] border border-white/20 text-sm text-white focus:border-emerald-400 focus:outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-2.5 top-2.5 text-[#A1A1AA] hover:text-white"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {isLockedOut && (
                <div
                  data-testid="dev-lockout-alert"
                  className="p-2.5 rounded bg-amber-950/60 border border-amber-500/40 text-xs text-amber-200"
                >
                  Exponential brute-force shield active. Try again in {lockoutSecs}s.
                </div>
              )}

              {authError && (
                <div
                  data-testid="dev-auth-error"
                  className="p-2.5 rounded bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                data-testid="dev-login-submit"
                disabled={authSubmitting || isLockedOut || statusLoading}
                className="w-full py-2.5 rounded bg-white text-[#09090B] text-xs font-semibold uppercase tracking-wider hover:bg-[#E4E4E7] disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <Unlock className="w-4 h-4" />
                {authSubmitting
                  ? 'Verifying scrypt Hash…'
                  : vaultStatus?.twoFactorEnabled
                    ? 'Continue to 2FA Verification'
                    : 'Unlock With Master Password'}
              </button>
            </form>
          )}
        </main>

        <footer className="max-w-5xl w-full mx-auto text-center text-[11px] text-[#71717A]">
          Zero-Trust Vault · Passwordless auto-login disabled · scrypt(N=32768) + RFC 6238 TOTP 2FA + UA-Bound Bearer Tokens.
        </footer>
      </div>
    );
  }

  // =========================================================================
  // UNLOCKED DEVELOPER MODE: SAAS SUBSCRIPTION, PRICING & FORTRESS SECURITY
  // =========================================================================
  return (
    <div
      data-testid="developer-vault-console"
      className="min-h-dvh overflow-x-clip erp-workspace-bg text-[#09090B]"
    >
      {/* Top Bar (iPhone Dark Frosted Glass) */}
      <header className="sticky top-0 z-30 ios-glass-dark text-white border-b border-white/15">
        <div className="max-w-[1440px] mx-auto px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm font-semibold tracking-tight">
                  Developer Mode · Fortress SaaS Control
                </h1>
                <span
                  data-testid="dev-session-badge"
                  className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                >
                  {vaultStatus?.twoFactorEnabled ? '2FA FORTRESS VERIFIED' : 'SCRYPT VERIFIED'} · {sessionMinsLeft}m TTL
                </span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Manage buyer subscriptions, per-hotel locks, 2FA fortress controls &amp; intrusion telemetry
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExitToErp}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 text-xs text-[#E4E4E7] hover:bg-white/10"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Hotel ERP Desk
            </button>
            <button
              type="button"
              data-testid="dev-lock-vault-btn"
              onClick={handleLockVault}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-rose-600 text-white text-xs font-medium hover:bg-rose-700"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock Vault
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1440px] mx-auto px-3.5 sm:px-5 py-5 sm:py-6 space-y-5">
        {/* One-Time 2FA Secret & 8 Emergency Recovery Codes Kit */}
        {oneTime2faKit && (
          <section
            data-testid="dev-onetime-2fa-kit"
            className="p-5 rounded-2xl bg-[#09090B] text-white border-2 border-emerald-400/60 shadow-xl space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/15 pb-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-emerald-400">
                  One-Time Security Credential Handover
                </p>
                <h2 className="text-base font-semibold mt-0.5">
                  Save Your Authenticator 2FA Key &amp; 8 Emergency Recovery Codes
                </h2>
                <p className="text-xs text-[#A1A1AA] mt-0.5">{oneTime2faKit.reason}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="dev-download-recovery-kit-btn"
                  onClick={() => handleDownloadRecoveryKit(oneTime2faKit)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-400 text-[#09090B] text-xs font-semibold hover:bg-emerald-300"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download .TXT Kit
                </button>
                <button
                  type="button"
                  data-testid="dev-dismiss-2fa-kit-btn"
                  onClick={() => setOneTime2faKit(null)}
                  className="px-3 py-1.5 rounded-lg border border-white/20 text-xs text-white hover:bg-white/10"
                >
                  I Saved These Codes
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {oneTime2faKit.secretBase32 && (
                <div className="lg:col-span-5 flex items-start gap-4 p-4 rounded-xl bg-white/5 border border-white/10">
                  <div className="p-2 bg-white rounded-lg shrink-0">
                    <QrCodeSvg value={oneTime2faKit.otpAuthUri} size={108} />
                  </div>
                  <div className="space-y-2 min-w-0 text-xs">
                    <p className="font-semibold text-white">Scan in Google Authenticator / Authy</p>
                    <p className="text-[11px] text-[#A1A1AA]">
                      Or enter this Base32 key manually (SHA-1 · 6 digits · 30s):
                    </p>
                    <p
                      data-testid="dev-totp-secret-base32"
                      className="font-mono text-xs text-emerald-300 break-all bg-black/50 p-2 rounded border border-emerald-500/30"
                    >
                      {oneTime2faKit.secretBase32}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(oneTime2faKit.secretBase32).catch(() => {});
                        showToast('Copied TOTP Base32 secret to clipboard.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/20 text-[11px] text-white hover:bg-white/10"
                    >
                      <Copy className="w-3 h-3" />
                      Copy Secret Key
                    </button>
                  </div>
                </div>
              )}

              <div className={oneTime2faKit.secretBase32 ? 'lg:col-span-7 space-y-2' : 'lg:col-span-12 space-y-2'}>
                <p className="text-xs font-semibold text-amber-300">
                  8 Single-Use Emergency Recovery Codes (hashed with salted SHA-256 on server)
                </p>
                <div
                  data-testid="dev-recovery-codes-grid"
                  className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs"
                >
                  {oneTime2faKit.recoveryCodes.map((code) => (
                    <div
                      key={code}
                      className="px-2.5 py-2 rounded-lg bg-white/5 border border-white/15 text-center text-white tracking-wider"
                    >
                      {code}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {toast && (
          <div className="px-4 py-2.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              {toast}
            </span>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="erp-scroll-tabs rounded-2xl ios-glass-panel p-1.5 gap-1 w-full lg:w-auto">
            {[
              { id: 'tenants' as const, label: `All Listed Hotels (${tenants.length})`, icon: Building2 },
              { id: 'locks' as const, label: 'Easy Feature Access & Locks', icon: Lock },
              { id: 'pricing' as const, label: 'Usage & Pricing Calculator', icon: Calculator },
              { id: 'security' as const, label: 'Fortress Security, 2FA & OTP', icon: ShieldCheck },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`dev-tab-${item.id}`}
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === item.id
                      ? 'bg-[#09090B] text-white shadow-xs'
                      : 'text-[#52525B] hover:text-[#09090B] hover:bg-black/[0.04]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'tenants' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportBillingJson}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl ios-glass-panel text-xs font-medium text-[#09090B] hover:border-[#09090B] whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export Billing JSON
              </button>
              <button
                type="button"
                data-testid="dev-toggle-add-tenant"
                onClick={() => setShowAddForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] text-white text-xs font-semibold hover:bg-[#27272A] whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Provision Hotel / Banquet
              </button>
            </div>
          )}
        </div>

        {/* ================================================================= */}
        {/* TAB 1: HOTEL & BANQUET SUBSCRIPTIONS + USAGE BILLING CONTROL       */}
        {/* ================================================================= */}
        {activeTab === 'tenants' && (
          <div className="space-y-5" data-testid="dev-tenants-panel">
            {/* Portfolio KPIs (iPhone Frosted Glass Cards) */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="ios-glass-panel rounded-2xl p-4">
                <p className="text-[11px] font-medium text-[#52525B]">Managed Buyers</p>
                <p className="text-2xl font-mono font-bold mt-1 tabular-nums">{tenants.length}</p>
                <p className="text-[11px] text-[#52525B] mt-0.5">
                  {portfolioStats.activeCount} active · {portfolioStats.suspendedCount} suspended
                </p>
              </div>
              <div className="ios-glass-panel rounded-2xl p-4">
                <p className="text-[11px] font-medium text-[#52525B]">Subscription MRR</p>
                <p className="text-2xl font-mono font-bold mt-1 text-emerald-700 tabular-nums">
                  {formatINR(portfolioStats.activeMrr)}
                </p>
                <p className="text-[11px] text-[#52525B] mt-0.5">
                  ARR {formatINR(portfolioStats.activeMrr * 12)}
                </p>
              </div>
              <div className="ios-glass-panel rounded-2xl p-4">
                <p className="text-[11px] font-medium text-[#52525B]">Usage Overages (Mo)</p>
                <p className="text-2xl font-mono font-bold mt-1 text-amber-700 tabular-nums">
                  {formatINR(portfolioStats.totalOverages)}
                </p>
                <p className="text-[11px] text-[#52525B] mt-0.5">Metered DB, storage &amp; AI</p>
              </div>
              <div className="ios-glass-panel rounded-2xl p-4">
                <p className="text-[11px] font-medium text-[#52525B]">Combined MAU</p>
                <p className="text-2xl font-mono font-bold mt-1 tabular-nums">
                  {formatCompactNumber(portfolioStats.totalMau)}
                </p>
                <p className="text-[11px] text-[#52525B] mt-0.5">Staff + QR guests + bookers</p>
              </div>
              <div className="ios-glass-panel rounded-2xl p-4">
                <p className="text-[11px] font-medium text-[#52525B]">Monthly DB Ops</p>
                <p className="text-2xl font-mono font-bold mt-1 tabular-nums">
                  {formatCompactNumber(portfolioStats.totalDbOps)}
                </p>
                <p className="text-[11px] text-[#52525B] mt-0.5">Firestore reads + writes</p>
              </div>
            </div>

            {/* #12 Executive Portfolio Health Cards, Module Revenue Chart & Visual Custom ERP Bundle Builder */}
            <DeveloperPortfolioDeck
              tenants={tenants}
              onSelectHotelAccess={(tenantId) => {
                setLockTargetTenantId(tenantId);
                setActiveTab('locks');
              }}
              onApplyCustomBundle={async (tenantId, selectedKeys) => {
                if (!devToken) return;
                const entitlements: Record<string, boolean> = {};
                for (const spec of FEATURE_UNLOCK_CATALOG) {
                  entitlements[spec.key] =
                    isAlwaysUnlockedFeature(spec.key) || selectedKeys.includes(spec.key);
                }
                const resp = await fetch(
                  `/api/dev/tenants/${encodeURIComponent(tenantId)}/entitlements`,
                  {
                    method: 'PATCH',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${devToken}`,
                    },
                    body: JSON.stringify({ entitlements }),
                  }
                );
                if (resp.ok) {
                  await loadProtectedData(devToken);
                  if (lockTargetTenantId === tenantId) {
                    const updated = (await resp.json()) as HotelEntitlementProfile;
                    setLockProfile(updated);
                  }
                }
              }}
            />

            {/* Direct Developer Assignment Panel: Assign Hotel, Password & ERP Model */}
            <form
              onSubmit={handleAssignHotelCredentials}
              data-testid="dev-assign-hotel-model-form"
              className="ios-glass-panel rounded-2xl p-5 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-2.5">
                <div>
                  <h2 className="text-sm font-semibold text-[#09090B] flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#09090B]" />
                    Assign Hotel Password &amp; Locked ERP Model
                  </h2>
                  <p className="text-[11px] text-[#52525B] mt-0.5">
                    Assign a login ID, password (scrypt-hashed on server), and exact ERP model to any hotel. Front Office PMS stays always unlocked; all unassigned modules remain locked.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-emerald-800">
                  Front Office PMS: Always Unlocked
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 text-xs items-end">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-[#3F3F46]">Select Hotel Property</span>
                  <select
                    data-testid="dev-assign-hotel-select"
                    value={assignTenantId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setAssignTenantId(nextId);
                      const found = tenants.find((t) => t.id === nextId);
                      if (found) {
                        setAssignUsername(found.adminCredential?.adminUsername || found.ownerEmail);
                        if (
                          found.assignedErpModelId &&
                          ERP_MODEL_PRESETS.some((p) => p.id === found.assignedErpModelId)
                        ) {
                          setAssignErpModelId(
                            found.assignedErpModelId as Exclude<ErpModelPresetId, 'custom'>
                          );
                        }
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-white/80 border border-black/12 text-xs font-medium text-[#09090B]"
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.licenseKey} · {t.businessName}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-[#3F3F46]">Hotel Login ID</span>
                  <input
                    type="text"
                    data-testid="dev-assign-username-input"
                    required
                    value={assignUsername}
                    onChange={(e) => setAssignUsername(e.target.value)}
                    placeholder="gm@hotel.in"
                    className="w-full px-3 py-2 rounded-xl bg-white/80 border border-black/12 text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-[#3F3F46]">Assign Password (min 6 chars)</span>
                  <div className="relative">
                    <input
                      type={showAssignPassword ? 'text' : 'password'}
                      data-testid="dev-assign-password-input"
                      value={assignPassword}
                      onChange={(e) => setAssignPassword(e.target.value)}
                      placeholder="Set or update password"
                      className="w-full pl-3 pr-9 py-2 rounded-xl bg-white/80 border border-black/12 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAssignPassword((v) => !v)}
                      aria-label="Toggle assigned password visibility"
                      className="absolute right-2.5 top-2 text-[#71717A] hover:text-[#09090B]"
                    >
                      {showAssignPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-[#3F3F46]">Assigned ERP Model</span>
                  <select
                    data-testid="dev-assign-model-select"
                    value={assignErpModelId}
                    onChange={(e) =>
                      setAssignErpModelId(e.target.value as Exclude<ErpModelPresetId, 'custom'>)
                    }
                    className="w-full px-3 py-2 rounded-xl bg-white/80 border border-black/12 text-xs font-medium text-[#09090B]"
                  >
                    {ERP_MODEL_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name} ({preset.unlockedFeatures.length} {preset.unlockedFeatures.length === 1 ? 'module' : 'modules'})
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="submit"
                  data-testid="dev-assign-credentials-submit"
                  disabled={assignSaving}
                  className="w-full py-2 px-4 rounded-xl bg-[#09090B] text-white text-xs font-semibold hover:bg-[#27272A] transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  {assignSaving ? 'Assigning…' : 'Assign Login & ERP Model'}
                </button>
              </div>
            </form>

            {/* Provision New Buyer Drawer */}
            {showAddForm && (
              <form
                onSubmit={handleCreateTenant}
                data-testid="dev-add-tenant-form"
                className="ios-glass-panel border border-[#09090B]/25 rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-2.5">
                  <h2 className="text-sm font-semibold">
                    Provision New Hotel or Banquet Subscription Client
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="text-xs text-[#71717A] hover:text-[#09090B]"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Business Name *</span>
                    <input
                      type="text"
                      data-testid="dev-new-biz-name"
                      required
                      value={newBizName}
                      onChange={(e) => setNewBizName(e.target.value)}
                      placeholder="e.g. Imperial Lawn & Banquets"
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Owner / GM Name</span>
                    <input
                      type="text"
                      value={newOwnerName}
                      onChange={(e) => setNewOwnerName(e.target.value)}
                      placeholder="e.g. Vikram Sen"
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Billing Email</span>
                    <input
                      type="email"
                      value={newOwnerEmail}
                      onChange={(e) => setNewOwnerEmail(e.target.value)}
                      placeholder="owner@venue.in"
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">City</span>
                    <input
                      type="text"
                      value={newCity}
                      onChange={(e) => setNewCity(e.target.value)}
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Property Type</span>
                    <select
                      value={newKind}
                      onChange={(e) => setNewKind(e.target.value as BuyerPropertyKind)}
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    >
                      {KINDS.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Room Keys</span>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      disabled={newKind === 'Banquet Only'}
                      value={newKind === 'Banquet Only' ? '0' : newKeys}
                      onChange={(e) => setNewKeys(e.target.value)}
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA] disabled:opacity-50"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Banquet Halls</span>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      disabled={newKind === 'Hotel Only'}
                      value={newKind === 'Hotel Only' ? '0' : newHalls}
                      onChange={(e) => setNewHalls(e.target.value)}
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA] disabled:opacity-50"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Subscription Tier</span>
                    <select
                      value={newTier}
                      onChange={(e) => setNewTier(e.target.value as SaasSubscriptionTier)}
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    >
                      {TIERS.map((tier) => (
                        <option key={tier} value={tier}>
                          {tier} ({formatINR(SUBSCRIPTION_TIER_CATALOG[tier].monthlyPriceInr)}/mo)
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Hotel Login ID</span>
                    <input
                      type="text"
                      data-testid="dev-new-admin-username"
                      value={newAdminUsername}
                      onChange={(e) => setNewAdminUsername(e.target.value)}
                      placeholder="gm@venue.in (defaults to email)"
                      className="w-full px-2.5 py-2 rounded-xl border border-black/12 bg-white/80"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Assign Login Password *</span>
                    <div className="relative">
                      <input
                        type={showNewInitialPassword ? 'text' : 'password'}
                        data-testid="dev-new-initial-password"
                        required
                        minLength={6}
                        value={newInitialPassword}
                        onChange={(e) => setNewInitialPassword(e.target.value)}
                        placeholder="Min 6 characters"
                        className="w-full pl-2.5 pr-8 py-2 rounded-xl border border-black/12 bg-white/80"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewInitialPassword((v) => !v)}
                        aria-label="Toggle new hotel password visibility"
                        className="absolute right-2 top-2 text-[#71717A] hover:text-[#09090B]"
                      >
                        {showNewInitialPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Assign ERP Model</span>
                    <select
                      data-testid="dev-new-erp-model"
                      value={newErpModelId}
                      onChange={(e) =>
                        setNewErpModelId(e.target.value as Exclude<ErpModelPresetId, 'custom'>)
                      }
                      className="w-full px-2.5 py-2 rounded-xl border border-black/12 bg-white/80"
                    >
                      {ERP_MODEL_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B] font-medium">Billing Cycle</span>
                    <select
                      value={newCycle}
                      onChange={(e) => setNewCycle(e.target.value as 'Monthly' | 'Annual')}
                      className="w-full px-2.5 py-2 rounded-xl border border-black/12 bg-white/80"
                    >
                      <option value="Monthly">Monthly</option>
                      <option value="Annual">Annual (2 Mo Free)</option>
                    </select>
                  </label>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      data-testid="dev-create-tenant-submit"
                      className="w-full py-2 rounded-xl bg-[#09090B] text-white text-xs font-semibold hover:bg-[#27272A]"
                    >
                      Create Hotel &amp; Assign Model
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Filters & Search */}
            <div className="flex flex-wrap items-center justify-between gap-3 ios-glass-panel p-3.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['All', ...KINDS] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFilterKind(k)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                      filterKind === k
                        ? 'bg-[#09090B] text-white'
                        : 'bg-white/75 text-[#52525B] hover:text-[#09090B] border border-black/8'
                    }`}
                  >
                    {k}
                  </button>
                ))}
                <span className="hidden md:inline text-[11px] text-[#52525B] pl-2">
                  Developer-only portfolio · Each hotel only sees its own property
                </span>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search hotel, banquet, city or license…"
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-black/12 bg-white/85 text-xs focus:outline-none focus:border-[#09090B]"
                />
              </div>
            </div>

            {/* Tenant Directory & Usage Metering Table */}
            <div className="ios-glass-panel overflow-x-auto">
              {tenantsLoading ? (
                <div className="p-10 text-center text-xs text-[#71717A]">
                  Loading protected buyer subscription registry…
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-black/[0.06] bg-white/55 text-[10px] font-mono uppercase tracking-wider text-[#52525B]">
                      <th className="px-4 py-3">Buyer Property &amp; License</th>
                      <th className="px-3 py-3">Inventory</th>
                      <th className="px-3 py-3">Plan &amp; Cycle</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3">Usage Telemetry (MAU / DB / Storage)</th>
                      <th className="px-3 py-3 text-right">Monthly Invoice (incl. 18% GST)</th>
                      <th className="px-4 py-3 text-right">Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {filteredTenants.map((tenant) => {
                      const bill = computeTenantMonthlyBill(tenant);
                      const isExpanded = expandedTenantId === tenant.id;
                      return (
                        <React.Fragment key={tenant.id}>
                          <tr
                            data-testid={`dev-tenant-row-${tenant.id}`}
                            className="hover:bg-[#FAFAFA] align-top"
                          >
                            <td className="px-4 py-3">
                              <div className="font-semibold text-[#09090B]">{tenant.businessName}</div>
                              <div className="font-mono text-[10px] text-[#71717A] mt-0.5">
                                {tenant.licenseKey} · {tenant.city} · {tenant.propertyKind}
                              </div>
                              <div className="text-[11px] text-[#52525B] mt-0.5">
                                {tenant.ownerName} ({tenant.adminCredential?.adminUsername || tenant.ownerEmail})
                              </div>
                              <div className="text-[10px] font-mono text-[#3F3F46] mt-0.5">
                                Model: <span className="font-semibold text-[#09090B]">{tenant.assignedErpModelLabel || 'Custom Model'}</span>
                                {' · '}
                                {tenant.adminCredential?.hasPasswordAssigned ? (
                                  <span className="text-emerald-700 font-semibold">Password Assigned</span>
                                ) : (
                                  <span className="text-amber-700">No Password Set</span>
                                )}
                                {' · '}
                                {tenant.pcDeploymentGranted ? (
                                  <span className="text-emerald-700 font-semibold">
                                    PC App: Granted ({tenant.pcDeploymentTerminals ?? 2} PCs)
                                  </span>
                                ) : (
                                  <span className="text-[#71717A]">PC App: Locked</span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3 font-mono text-[11px] whitespace-nowrap">
                              <div>{tenant.roomKeys} keys</div>
                              <div className="text-[#71717A]">{tenant.banquetHalls} halls</div>
                            </td>
                            <td className="px-3 py-3 space-y-1">
                              <select
                                aria-label={`Plan for ${tenant.businessName}`}
                                value={tenant.tier}
                                onChange={(e) =>
                                  handlePatchTenant(tenant.id, {
                                    tier: e.target.value as SaasSubscriptionTier,
                                  })
                                }
                                className="px-2 py-1 rounded border border-[#D4D4D8] bg-white text-[11px] font-medium"
                              >
                                {TIERS.map((tr) => (
                                  <option key={tr} value={tr}>
                                    {tr}
                                  </option>
                                ))}
                              </select>
                              <div className="text-[10px] text-[#71717A]">
                                {tenant.billingCycle} · Ren {tenant.renewalDate}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <select
                                aria-label={`Status for ${tenant.businessName}`}
                                value={tenant.status}
                                onChange={(e) =>
                                  handlePatchTenant(tenant.id, {
                                    status: e.target.value as TenantBillingStatus,
                                  })
                                }
                                className={`px-2 py-1 rounded border text-[11px] font-semibold ${
                                  tenant.status === 'Active'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : tenant.status === 'Suspended'
                                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                                      : tenant.status === 'Past Due'
                                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                                        : 'bg-sky-50 border-sky-200 text-sky-800'
                                }`}
                              >
                                {STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-3 min-w-[230px] space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-[#52525B]">
                                  MAU: {tenant.usage.monthlyActiveUsers.toLocaleString('en-IN')}
                                </span>
                                <span className="font-mono text-[10px] text-[#71717A]">
                                  AI: {tenant.usage.aiCalls}
                                </span>
                              </div>
                              <div className="space-y-0.5">
                                <div className="flex justify-between text-[10px] font-mono">
                                  <span>
                                    DB Ops: {formatCompactNumber(tenant.usage.dbReads + tenant.usage.dbWrites)}
                                  </span>
                                  <span
                                    className={
                                      bill.dbUtilizationPct > 100
                                        ? 'text-rose-600 font-semibold'
                                        : 'text-[#71717A]'
                                    }
                                  >
                                    {bill.dbUtilizationPct}%
                                  </span>
                                </div>
                                <div className="h-1.5 rounded bg-[#E4E4E7] overflow-hidden">
                                  <div
                                    className={`h-full ${
                                      bill.dbUtilizationPct > 100 ? 'bg-rose-600' : 'bg-[#09090B]'
                                    }`}
                                    style={{ width: `${Math.min(100, bill.dbUtilizationPct)}%` }}
                                  />
                                </div>
                              </div>
                              <div className="flex justify-between text-[10px] font-mono text-[#71717A]">
                                <span>
                                  Storage: {(tenant.usage.storageMb / 1024).toFixed(1)} GB ({bill.storageUtilizationPct}%)
                                </span>
                                <span>BW: {tenant.usage.bandwidthGb} GB</span>
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-bold text-[#09090B]">{formatINR(bill.grandTotalInr)}</div>
                              <div className="text-[10px] text-[#71717A]">
                                Base {formatINR(bill.baseSubscriptionInr)}
                                {bill.totalUsageOverageInr > 0 && (
                                  <span className="text-amber-700 font-semibold">
                                    {' '}
                                    + {formatINR(bill.totalUsageOverageInr)} overage
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-[#71717A]">
                                GST (18%): {formatINR(bill.gst18Inr)}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                data-testid={`dev-manage-access-${tenant.id}`}
                                onClick={() => {
                                  setLockTargetTenantId(tenant.id);
                                  setActiveTab('locks');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-[11px] font-semibold hover:bg-emerald-100"
                              >
                                <Sliders className="w-3 h-3" />
                                Access ({tenant.unlockedFeatureCount ?? 1}/{tenant.totalFeatureCount ?? 16})
                              </button>
                              <button
                                type="button"
                                data-testid={`dev-reset-hotel-pwd-${tenant.id}`}
                                onClick={() => openHotelOtpReset(tenant)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#09090B] text-white text-[11px] font-medium hover:bg-[#27272A]"
                              >
                                <Smartphone className="w-3 h-3 text-emerald-400" />
                                Password OTP
                              </button>
                              <button
                                type="button"
                                data-testid={`dev-expand-tenant-${tenant.id}`}
                                onClick={() => setExpandedTenantId(isExpanded ? null : tenant.id)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors ${
                                  isExpanded
                                    ? 'bg-[#09090B] text-white border-[#09090B]'
                                    : 'bg-white text-[#27272A] border-black/15 hover:border-[#09090B]'
                                }`}
                              >
                                {isExpanded ? 'Hide Usage' : 'Usage / Modules'}
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${tenant.businessName}`}
                                onClick={() => handleDeleteTenant(tenant.id, tenant.businessName)}
                                className="p-1.5 rounded-xl border border-black/10 bg-white/80 text-[#52525B] hover:text-rose-600 hover:border-rose-300"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-[#FAFAFA]">
                              <td colSpan={7} className="px-4 py-3.5">
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                  <div className="space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                                        Remote Module Entitlement Gates (Server-Synced)
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setLockTargetTenantId(tenant.id);
                                          setActiveTab('locks');
                                        }}
                                        className="text-[11px] font-semibold text-[#09090B] underline"
                                      >
                                        Open Full 16-Feature Pricing Matrix →
                                      </button>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {MODULE_META.map((m) => {
                                        const on = tenant.modules[m.key];
                                        return (
                                          <button
                                            key={m.key}
                                            type="button"
                                            onClick={() =>
                                              handlePatchTenant(tenant.id, {
                                                modules: { ...tenant.modules, [m.key]: !on },
                                              })
                                            }
                                            className={`px-2.5 py-1 rounded text-[11px] font-medium border ${
                                              on
                                                ? 'bg-[#09090B] text-white border-[#09090B]'
                                                : 'bg-white text-[#71717A] border-[#D4D4D8]'
                                            }`}
                                          >
                                            {m.label}: {on ? 'ON' : 'LOCKED'}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>

                                  <div className="space-y-2">
                                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                                      Metered Usage Adjustments (Test Overage Billing)
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handlePatchTenant(tenant.id, {
                                            usage: {
                                              ...tenant.usage,
                                              dbReads: tenant.usage.dbReads + 500_000,
                                            },
                                          })
                                        }
                                        className="px-2.5 py-1 rounded bg-white border border-[#D4D4D8] text-[11px] hover:bg-[#F4F4F5]"
                                      >
                                        +500K DB Reads
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handlePatchTenant(tenant.id, {
                                            usage: {
                                              ...tenant.usage,
                                              storageMb: tenant.usage.storageMb + 2048,
                                            },
                                          })
                                        }
                                        className="px-2.5 py-1 rounded bg-white border border-[#D4D4D8] text-[11px] hover:bg-[#F4F4F5]"
                                      >
                                        +2 GB Storage
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handlePatchTenant(tenant.id, {
                                            usage: {
                                              ...tenant.usage,
                                              aiCalls: tenant.usage.aiCalls + 250,
                                            },
                                          })
                                        }
                                        className="px-2.5 py-1 rounded bg-white border border-[#D4D4D8] text-[11px] hover:bg-[#F4F4F5]"
                                      >
                                        +250 AI Calls
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 1B: USER-FRIENDLY VISUAL FEATURE ACCESS & LOCK STUDIO (16)     */}
        {/* ================================================================= */}
        {activeTab === 'locks' && (
          <div className="space-y-5" data-testid="dev-feature-locks-panel">
            {/* 1. Developer-Only Visual Hotel Selector Rail */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#09090B]">
                    Select Hotel to Grant or Lock Features
                  </h2>
                  <p className="text-xs text-[#52525B]">
                    All {tenants.length} client properties are visible only here in Developer Vault · Every hotel starts locked except Front Office PMS
                  </p>
                </div>
                <select
                  aria-label="Select client for feature locks"
                  data-testid="dev-locks-tenant-select"
                  value={lockTargetTenantId}
                  onChange={(e) => setLockTargetTenantId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-black/15 bg-white/85 text-xs font-semibold text-[#09090B]"
                >
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.licenseKey} · {t.businessName} ({t.unlockedFeatureCount ?? 1}/{t.totalFeatureCount ?? 16} Open)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {tenants.map((t) => {
                  const isSelected = t.id === lockTargetTenantId;
                  const openCount =
                    isSelected && lockProfile
                      ? lockProfile.unlockedCount
                      : t.unlockedFeatureCount ?? 1;
                  const totalCount =
                    isSelected && lockProfile
                      ? lockProfile.totalFeatures
                      : t.totalFeatureCount ?? 16;
                  const pct = Math.max(8, Math.round((openCount / Math.max(1, totalCount)) * 100));
                  return (
                    <button
                      key={t.id}
                      type="button"
                      data-testid={`dev-hotel-access-card-${t.id}`}
                      onClick={() => setLockTargetTenantId(t.id)}
                      className={`text-left p-4 rounded-2xl transition-all ${
                        isSelected
                          ? 'bg-[#09090B] text-white shadow-lg ring-2 ring-black/15'
                          : 'ios-glass-panel hover:border-[#09090B]/40 text-[#09090B]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                        <span className={isSelected ? 'text-white/70' : 'text-[#52525B]'}>
                          {t.licenseKey}
                        </span>
                        <span
                          className={`font-semibold tabular-nums ${
                            isSelected ? 'text-emerald-300' : 'text-emerald-800'
                          }`}
                        >
                          {openCount}/{totalCount} Open
                        </span>
                      </div>
                      <p className="text-xs font-semibold truncate mt-1">{t.businessName}</p>
                      <p
                        className={`text-[11px] truncate mt-0.5 ${
                          isSelected ? 'text-white/70' : 'text-[#52525B]'
                        }`}
                      >
                        {t.city} · {t.assignedErpModelLabel || 'Front Office PMS Base'}
                      </p>
                      <div
                        className={`mt-2.5 h-1.5 w-full rounded-full overflow-hidden ${
                          isSelected ? 'bg-white/15' : 'bg-black/[0.07]'
                        }`}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isSelected ? 'bg-emerald-400' : 'bg-[#09090B]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Active Hotel Command Bar & Quick Actions */}
            {lockProfile && (
              <div className="ios-glass-panel p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <p className="text-[11px] font-medium text-[#52525B]">
                    Active Configuration · {lockProfile.licenseKey}
                  </p>
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <h3 className="text-base font-semibold text-[#09090B]">
                      {lockProfile.businessName}
                    </h3>
                    <span className="font-mono text-xs text-emerald-800 font-semibold tabular-nums">
                      {lockProfile.unlockedCount}/{lockProfile.totalFeatures} Open
                    </span>
                    <span className="text-xs text-[#52525B]">·</span>
                    <span className="font-mono text-xs font-semibold text-[#09090B] tabular-nums">
                      {formatINR(Math.round(lockProfile.monthlyTotalInr * 1.18))}/mo incl. GST
                    </span>
                  </div>
                  <p className="text-[11px] text-[#52525B]">
                    Assigned Model: <strong className="text-[#09090B]">{lockProfile.erpModelLabel || 'Front Office PMS Base'}</strong> · Front Office PMS always stays open
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    data-testid="dev-lock-all-features-btn"
                    onClick={() =>
                      void mutateTenantEntitlements(
                        { action: 'lock_all' },
                        `Locked all 15 paid add-ons for ${lockProfile.businessName}. Front Office PMS stays always unlocked.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-300 bg-rose-50/90 text-rose-900 font-semibold hover:bg-rose-100 whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Lock All (PMS Only)
                  </button>
                  <button
                    type="button"
                    data-testid="dev-unlock-all-features-btn"
                    onClick={() =>
                      void mutateTenantEntitlements(
                        { action: 'unlock_all' },
                        `Unlocked ALL 16 features for ${lockProfile.businessName}.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] text-white font-semibold hover:bg-[#27272A] whitespace-nowrap"
                  >
                    <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                    Unlock All 16
                  </button>
                  <button
                    type="button"
                    data-testid="dev-download-saas-invoice-btn"
                    onClick={handleDownloadSaasLicenseInvoice}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/12 bg-white/85 text-[#09090B] hover:border-[#09090B] font-medium whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    SaaS Invoice
                  </button>
                </div>
              </div>
            )}

            {/* 3. One-Click ERP Model Preset Bundles */}
            {lockProfile && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                {ERP_MODEL_PRESETS.map((preset) => {
                  const isAssigned = lockProfile.erpModelId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`dev-preset-model-${preset.id}`}
                      onClick={() =>
                        void mutateTenantEntitlements(
                          { erpModelId: preset.id },
                          `Assigned "${preset.name}" to ${lockProfile.businessName}.`
                        )
                      }
                      className={`text-left p-3.5 rounded-2xl transition-all ${
                        isAssigned
                          ? 'bg-[#09090B] text-white shadow-md ring-1 ring-black/20'
                          : 'ios-glass-panel hover:border-[#09090B]/40 text-[#09090B]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">{preset.name}</span>
                        <span
                          className={`font-mono text-[10px] tabular-nums ${
                            isAssigned ? 'text-emerald-300' : 'text-[#52525B]'
                          }`}
                        >
                          {preset.unlockedFeatures.length}/16
                        </span>
                      </div>
                      <p
                        className={`text-[11px] mt-1 leading-snug ${
                          isAssigned ? 'text-white/75' : 'text-[#52525B]'
                        }`}
                      >
                        {preset.tagline}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 4. Search + Category Filter Strip */}
            <div className="ios-glass-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['All', 'Core PMS', 'F&B & Events', 'Revenue & Guest', 'Enterprise Add-Ons'] as const).map(
                  (cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setLockCategoryFilter(cat)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                        lockCategoryFilter === cat
                          ? 'bg-[#09090B] text-white'
                          : 'bg-white/75 text-[#52525B] hover:text-[#09090B] border border-black/8'
                      }`}
                    >
                      {cat}
                    </button>
                  )
                )}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={lockSearchQuery}
                  onChange={(e) => setLockSearchQuery(e.target.value)}
                  placeholder="Filter features by name…"
                  aria-label="Filter features"
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-black/12 bg-white/85 text-xs focus:outline-none focus:border-[#09090B]"
                />
              </div>
            </div>

            {/* 5. User-Friendly Tactile iOS Switch Card Grid (All 16 Modules) */}
            {lockLoading || !lockProfile ? (
              <div className="ios-glass-panel p-10 text-center text-xs text-[#52525B]">
                Loading 16-feature access controls…
              </div>
            ) : (
              <div
                data-testid="dev-feature-switch-grid"
                className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5"
              >
                {FEATURE_UNLOCK_CATALOG.filter((spec) => {
                  if (lockCategoryFilter !== 'All' && spec.category !== lockCategoryFilter) {
                    return false;
                  }
                  const q = lockSearchQuery.trim().toLowerCase();
                  if (
                    q &&
                    !spec.label.toLowerCase().includes(q) &&
                    !spec.shortLabel.toLowerCase().includes(q) &&
                    !spec.description.toLowerCase().includes(q)
                  ) {
                    return false;
                  }
                  return true;
                }).map((spec) => {
                  const alwaysOpen = isAlwaysUnlockedFeature(spec.key);
                  const unlocked = alwaysOpen || Boolean(lockProfile.entitlements[spec.key]);

                  return (
                    <div
                      key={spec.key}
                      data-testid={`dev-feature-row-${spec.key}`}
                      className={`ios-glass-panel p-4 flex flex-col justify-between gap-3.5 transition-all ${
                        alwaysOpen
                          ? 'ring-1 ring-emerald-400/60 bg-emerald-50/40'
                          : unlocked
                            ? 'ring-1 ring-emerald-500/35'
                            : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <p className="text-[10px] font-medium text-[#52525B]">
                            {spec.category}
                          </p>
                          <h4 className="text-sm font-semibold text-[#09090B] leading-snug">
                            {spec.label}
                          </h4>
                          <p className="text-[11px] text-[#52525B] leading-relaxed line-clamp-2">
                            {spec.description}
                          </p>
                        </div>

                        {/* Tactile iOS Toggle Switch OR Permanent Always-On Badge */}
                        <div className="shrink-0 flex flex-col items-end gap-1">
                          {alwaysOpen ? (
                            <span
                              data-testid="dev-pms-always-unlocked-badge"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-[10px] font-semibold whitespace-nowrap"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                              Always Unlocked
                            </span>
                          ) : (
                            <button
                              type="button"
                              role="switch"
                              aria-checked={unlocked}
                              aria-label={`${unlocked ? 'Lock' : 'Unlock'} ${spec.label}`}
                              data-testid={`dev-toggle-feature-${spec.key}`}
                              onClick={() =>
                                void mutateTenantEntitlements(
                                  { entitlements: { [spec.key as LockableFeatureKey]: !unlocked } },
                                  `${spec.shortLabel} ${!unlocked ? 'GRANTED' : 'LOCKED'} for ${lockProfile.businessName}.`
                                )
                              }
                              className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#09090B] ${
                                unlocked ? 'bg-emerald-600' : 'bg-black/15 hover:bg-black/25'
                              }`}
                            >
                              <span
                                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-150 ${
                                  unlocked ? 'translate-x-6' : 'translate-x-1'
                                }`}
                              />
                            </button>
                          )}
                          <span
                            className={`text-[10px] font-mono font-semibold ${
                              alwaysOpen || unlocked ? 'text-emerald-800' : 'text-[#71717A]'
                            }`}
                          >
                            {alwaysOpen ? 'Core Base' : unlocked ? 'Access Open' : 'Locked'}
                          </span>
                        </div>
                      </div>

                      {/* Bottom Tier Inclusion Footer — Zero Per-Service Pricing */}
                      <div className="pt-3 border-t border-black/[0.06] flex items-center justify-between gap-2 text-xs">
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            alwaysOpen || unlocked ? 'text-emerald-800' : 'text-[#52525B]'
                          }`}
                        >
                          {alwaysOpen
                            ? 'Always Included · 0 Slots Used'
                            : unlocked
                              ? 'Active via Subscription Tier'
                              : 'Selectable in Hotel Tier'}
                        </span>
                        <span className="font-mono text-[10px] text-[#71717A]">
                          {alwaysOpen ? 'Core Base' : 'No Add-On Fee'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 5B. Low-End PC Deployment Application — Strict Developer Access Gate */}
            {lockProfile && (
              <div
                data-testid="dev-pc-deployment-panel"
                className={`ios-glass-panel p-5 space-y-4 ${
                  lockProfile.pcDeployment?.granted
                    ? 'ring-1 ring-emerald-500/40'
                    : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] pb-3.5">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#09090B] text-white flex items-center justify-center shrink-0">
                      <Monitor className="w-4 h-4 text-emerald-400" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#09090B]">
                          Low-End PC Reception Application Delivery Gate
                        </h3>
                        <span
                          data-testid="dev-pc-access-status-badge"
                          className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            lockProfile.pcDeployment?.granted
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'bg-zinc-100 border-zinc-300 text-[#52525B]'
                          }`}
                        >
                          {lockProfile.pcDeployment?.granted
                            ? `GRANTED · ${lockProfile.pcDeployment.deliveryCode}`
                            : 'LOCKED — NOT DELIVERED'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#52525B] mt-0.5">
                        Only delivers Windows / Linux 2 GB RAM reception app builds to{' '}
                        <strong>{lockProfile.businessName}</strong> when Developer access is switched ON.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(lockProfile.pcDeployment?.granted)}
                      aria-label="Toggle Low-End PC App delivery access"
                      data-testid="dev-toggle-pc-access-switch"
                      disabled={pcAccessBusy}
                      onClick={() => {
                        const nextGrant = !lockProfile.pcDeployment?.granted;
                        void mutatePcDeploymentAccess(
                          { granted: nextGrant },
                          nextGrant
                            ? `Granted Low-End PC Application delivery to ${lockProfile.businessName}.`
                            : `Revoked Low-End PC Application access for ${lockProfile.businessName}.`
                        );
                      }}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${
                        lockProfile.pcDeployment?.granted
                          ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                          : 'bg-[#09090B] text-white hover:bg-[#27272A]'
                      }`}
                    >
                      {lockProfile.pcDeployment?.granted ? (
                        <>
                          <Unlock className="w-3.5 h-3.5" />
                          Revoke PC Access
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5 text-amber-400" />
                          Grant PC App Access
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label
                      htmlFor="dev-pc-ram-profile"
                      className="block text-[11px] font-medium text-[#52525B] mb-1"
                    >
                      Hardware Optimization Profile
                    </label>
                    <select
                      id="dev-pc-ram-profile"
                      data-testid="dev-pc-ram-profile-select"
                      value={lockProfile.pcDeployment?.lowRamProfile || 'ultra_light_2gb'}
                      disabled={pcAccessBusy}
                      onChange={(e) =>
                        void mutatePcDeploymentAccess(
                          { lowRamProfile: e.target.value as LowRamProfile },
                          `Updated Low-End PC hardware profile for ${lockProfile.businessName}.`
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl border border-black/12 bg-white text-xs font-medium"
                    >
                      <option value="ultra_light_2gb">
                        {LOW_RAM_PROFILE_SPECS.ultra_light_2gb.label}
                      </option>
                      <option value="standard_4gb">
                        {LOW_RAM_PROFILE_SPECS.standard_4gb.label}
                      </option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="dev-pc-terminals"
                      className="block text-[11px] font-medium text-[#52525B] mb-1"
                    >
                      Authorized Hotel PCs
                    </label>
                    <select
                      id="dev-pc-terminals"
                      data-testid="dev-pc-terminals-select"
                      value={lockProfile.pcDeployment?.maxPcTerminals ?? 2}
                      disabled={pcAccessBusy}
                      onChange={(e) =>
                        void mutatePcDeploymentAccess(
                          { maxPcTerminals: Number(e.target.value) },
                          `Updated PC terminal allowance for ${lockProfile.businessName}.`
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl border border-black/12 bg-white text-xs font-medium"
                    >
                      {[1, 2, 3, 5, 10, 25].map((n) => (
                        <option key={n} value={n}>
                          Up to {n} Reception {n === 1 ? 'PC' : 'PCs'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="p-3 rounded-xl bg-white/80 border border-black/10 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-mono uppercase text-[#71717A]">Deliveries</p>
                      <p className="font-mono text-sm font-bold text-[#09090B] tabular-nums">
                        {lockProfile.pcDeployment?.downloadCount ?? 0} builds sent
                      </p>
                    </div>
                    {lockProfile.pcDeployment?.granted && (
                      <button
                        type="button"
                        onClick={() =>
                          void mutatePcDeploymentAccess(
                            { rotateCode: true },
                            `Rotated PC deployment key for ${lockProfile.businessName}.`
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-black/15 bg-[#FAFAFA] hover:border-[#09090B] text-[11px] font-medium whitespace-nowrap"
                      >
                        Rotate Key
                      </button>
                    )}
                  </div>
                </div>

                {lockProfile.pcDeployment?.granted ? (
                  <div className="pt-2 flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      data-testid="dev-download-pc-bat-btn"
                      onClick={() => void handleDownloadDevPcArtifact('windows-bat')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] font-semibold"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                      Deliver Windows Low-End PC App (.bat)
                    </button>
                    <button
                      type="button"
                      data-testid="dev-download-pc-sh-btn"
                      onClick={() => void handleDownloadDevPcArtifact('linux-sh')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/15 bg-white hover:border-[#09090B] font-medium"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      Linux PC Launcher (.sh)
                    </button>
                    <button
                      type="button"
                      data-testid="dev-download-pc-packager-btn"
                      onClick={() => void handleDownloadDevPcArtifact('portable-packager')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/15 bg-white hover:border-[#09090B] font-medium"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      Windows Portable Packager (.ps1)
                    </button>
                    <button
                      type="button"
                      data-testid="dev-download-pc-kit-btn"
                      onClick={() => void handleDownloadDevPcArtifact('portable-kit')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-black/15 bg-white hover:border-[#09090B] font-medium"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Full Portable + Electron Lite Kit (.json)
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950">
                    PC Deployment downloads and <span className="font-mono">?mode=pc</span> launches remain
                    blocked (`HTTP 403`) for <strong>{lockProfile.businessName}</strong> until you click{' '}
                    <strong>Grant PC App Access</strong>.
                  </div>
                )}
              </div>
            )}

            {/* 6. Automated Billing & Strict Enforcement Controls */}
            {lockProfile && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="ios-glass-panel p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[#09090B]">Automated Subscription Auto-Renew</p>
                    <p className="text-[11px] text-[#52525B]">
                      Next billing cycle: {lockProfile.renewalDate}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void mutateTenantEntitlements(
                        { autoRenew: !lockProfile.autoRenew },
                        `Auto-Renew ${!lockProfile.autoRenew ? 'enabled' : 'paused'} for ${lockProfile.businessName}.`
                      )
                    }
                    className={`px-3 py-1.5 rounded-xl border font-semibold text-[11px] whitespace-nowrap ${
                      lockProfile.autoRenew
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-white/75 border-black/12 text-[#52525B]'
                    }`}
                  >
                    {lockProfile.autoRenew ? 'Auto-Renew ON' : 'Paused'}
                  </button>
                </div>

                <div className="ios-glass-panel p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[#09090B]">Strict Paywall Lock Enforcement</p>
                    <p className="text-[11px] text-[#52525B]">
                      Blocks all unassigned modules while keeping Front Office PMS open
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void mutateTenantEntitlements(
                        { enforceStrictLock: !lockProfile.enforceStrictLock },
                        `Strict paywall lock ${!lockProfile.enforceStrictLock ? 'enabled' : 'relaxed'}.`
                      )
                    }
                    className={`px-3 py-1.5 rounded-xl border font-semibold text-[11px] whitespace-nowrap ${
                      lockProfile.enforceStrictLock
                        ? 'bg-[#09090B] border-[#09090B] text-white'
                        : 'bg-white/75 border-black/12 text-[#52525B]'
                    }`}
                  >
                    {lockProfile.enforceStrictLock ? 'Enforced' : 'Open'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: EXPECTED MAU, DB READS/WRITES, STORAGE & PRICING CALCULATOR */}
        {/* ================================================================= */}
        {activeTab === 'pricing' && (
          <div className="space-y-5" data-testid="dev-pricing-panel">
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Left Inputs */}
              <section className="xl:col-span-5 bg-white border border-[#E4E4E7] rounded-md p-5 space-y-4">
                <div className="border-b border-[#E4E4E7] pb-3">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <Calculator className="w-4 h-4" />
                    Property Scale &amp; Traffic Profile
                  </h2>
                  <p className="text-[11px] text-[#71717A] mt-0.5">
                    Model expected Firebase MAU, database ops, storage &amp; subscription margins.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {KINDS.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setEstimator((p) => ({ ...p, propertyKind: kind }))}
                      className={`py-2 px-2 rounded text-[11px] font-medium border ${
                        estimator.propertyKind === kind
                          ? 'bg-[#09090B] text-white border-[#09090B]'
                          : 'bg-[#FAFAFA] text-[#52525B] border-[#D4D4D8]'
                      }`}
                    >
                      {kind}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B]">Number of Properties</span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={estimator.propertyCount}
                      onChange={(e) =>
                        setEstimator((p) => ({ ...p, propertyCount: Number(e.target.value) || 1 }))
                      }
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] font-mono bg-[#FAFAFA]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B]">Room Keys / Property</span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      disabled={estimator.propertyKind === 'Banquet Only'}
                      value={
                        estimator.propertyKind === 'Banquet Only' ? 0 : estimator.roomKeysPerProperty
                      }
                      onChange={(e) =>
                        setEstimator((p) => ({
                          ...p,
                          roomKeysPerProperty: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] font-mono bg-[#FAFAFA] disabled:opacity-50"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B]">Banquet Halls / Property</span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      disabled={estimator.propertyKind === 'Hotel Only'}
                      value={
                        estimator.propertyKind === 'Hotel Only' ? 0 : estimator.banquetHallsPerProperty
                      }
                      onChange={(e) =>
                        setEstimator((p) => ({
                          ...p,
                          banquetHallsPerProperty: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] font-mono bg-[#FAFAFA] disabled:opacity-50"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B]">Avg Room Occupancy (%)</span>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={estimator.avgOccupancyPct}
                      onChange={(e) =>
                        setEstimator((p) => ({ ...p, avgOccupancyPct: Number(e.target.value) || 70 }))
                      }
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] font-mono bg-[#FAFAFA]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B]">Banquet Events / Month</span>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      disabled={estimator.propertyKind === 'Hotel Only'}
                      value={
                        estimator.propertyKind === 'Hotel Only' ? 0 : estimator.banquetEventsPerMonth
                      }
                      onChange={(e) =>
                        setEstimator((p) => ({
                          ...p,
                          banquetEventsPerMonth: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] font-mono bg-[#FAFAFA] disabled:opacity-50"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-[#52525B]">Daily POS Orders / Property</span>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      value={estimator.dailyPosOrdersPerProperty}
                      onChange={(e) =>
                        setEstimator((p) => ({
                          ...p,
                          dailyPosOrdersPerProperty: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] font-mono bg-[#FAFAFA]"
                    />
                  </label>
                </div>

                <label className="flex items-center gap-2 text-xs pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={estimator.aiCopilotEnabled}
                    onChange={(e) =>
                      setEstimator((p) => ({ ...p, aiCopilotEnabled: e.target.checked }))
                    }
                    className="rounded border-[#D4D4D8]"
                  />
                  <span>Include Gemini AI Copilot (Briefings, Review Replies &amp; QR Concierge)</span>
                </label>
              </section>

              {/* Right Live Output Metrics */}
              <section className="xl:col-span-7 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white border border-[#E4E4E7] rounded-md p-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                      Expected Monthly Active Users (MAU)
                    </p>
                    <Users className="w-4 h-4 text-[#71717A]" />
                  </div>
                  <p className="text-3xl font-mono font-bold tabular-nums">
                    {estimate.monthlyActiveUsers.totalMau.toLocaleString('en-IN')}
                  </p>
                  <div className="text-xs text-[#52525B] space-y-1 pt-2 border-t border-[#E4E4E7]">
                    <div className="flex justify-between">
                      <span>ERP Staff Operators</span>
                      <span className="font-mono font-semibold">{estimate.monthlyActiveUsers.staffUsers}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>QR In-Room Guests</span>
                      <span className="font-mono font-semibold">{estimate.monthlyActiveUsers.qrInRoomGuests}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Direct Booking &amp; Banquet Visitors</span>
                      <span className="font-mono font-semibold">{estimate.monthlyActiveUsers.directBookingVisitors}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-[#E4E4E7] rounded-md p-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                      Firestore Database Reads &amp; Writes / Mo
                    </p>
                    <Database className="w-4 h-4 text-[#71717A]" />
                  </div>
                  <p className="text-3xl font-mono font-bold tabular-nums">
                    {formatCompactNumber(estimate.databaseOps.monthlyReads)}{' '}
                    <span className="text-sm font-normal text-[#71717A]">reads</span>
                  </p>
                  <div className="text-xs text-[#52525B] space-y-1 pt-2 border-t border-[#E4E4E7]">
                    <div className="flex justify-between">
                      <span>Monthly Writes (KOT, Folio, BEO, Audit)</span>
                      <span className="font-mono font-semibold">{formatCompactNumber(estimate.databaseOps.monthlyWrites)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Peak Daily Reads</span>
                      <span className="font-mono font-semibold">{formatCompactNumber(estimate.databaseOps.dailyPeakReads)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>OTA Webhooks + AI Requests</span>
                      <span className="font-mono font-semibold">
                        {estimate.aiAndIntegrations.monthlyOtaWebhooks} / {estimate.aiAndIntegrations.monthlyAiCalls}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-[#E4E4E7] rounded-md p-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                      Storage &amp; Bandwidth Footprint
                    </p>
                    <HardDrive className="w-4 h-4 text-[#71717A]" />
                  </div>
                  <p className="text-3xl font-mono font-bold tabular-nums">
                    {estimate.storageAndBandwidth.monthlyBandwidthGb} GB{' '}
                    <span className="text-sm font-normal text-[#71717A]">/ mo egress</span>
                  </p>
                  <div className="text-xs text-[#52525B] space-y-1 pt-2 border-t border-[#E4E4E7]">
                    <div className="flex justify-between">
                      <span>New Storage / Month (KYC + BEO + Invoices)</span>
                      <span className="font-mono font-semibold">{estimate.storageAndBandwidth.monthlyNewStorageGb} GB</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Year-1 Cumulative Cloud Storage</span>
                      <span className="font-mono font-semibold">{estimate.storageAndBandwidth.year1CumulativeStorageGb} GB</span>
                    </div>
                  </div>
                </div>

                <div className="bg-[#09090B] text-white border border-[#09090B] rounded-md p-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-emerald-300">
                      Recommended Subscription Pricing
                    </p>
                    <Sparkles className="w-4 h-4 text-emerald-300" />
                  </div>
                  <p className="text-3xl font-mono font-bold tabular-nums">
                    {formatINR(estimate.economicsInr.recommendedMonthlyPlanInr)}
                    <span className="text-xs font-normal text-[#A1A1AA]"> / mo</span>
                  </p>
                  <div className="text-xs text-[#D4D4D8] space-y-1 pt-2 border-t border-white/15">
                    <div className="flex justify-between">
                      <span>Recommended Tier</span>
                      <span className="font-mono font-semibold text-emerald-300">{estimate.economicsInr.recommendedTier}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Est. Firebase + Cloud + AI Infra Cost</span>
                      <span className="font-mono">{formatINR(estimate.economicsInr.estimatedCloudInfraCostInr)}/mo</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Net SaaS Gross Margin</span>
                      <span className="font-mono font-semibold text-emerald-400">{estimate.economicsInr.grossMarginPct}%</span>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* 4-Tier Commercial SaaS Pricing & Quota Matrix */}
            <section className="bg-white border border-[#E4E4E7] rounded-md overflow-x-auto">
              <div className="px-5 py-3.5 border-b border-[#E4E4E7]">
                <h3 className="text-sm font-semibold">
                  Commercial Subscription Pricing &amp; Metered Usage Quotas (Hotels &amp; Banquets)
                </h3>
                <p className="text-[11px] text-[#71717A]">
                  All plans include Firebase Cloud Sync, GST/Tally exports, and white-label Client Naming Table. Overages bill automatically above included quotas.
                </p>
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                    <th className="px-4 py-3">Plan Tier</th>
                    <th className="px-3 py-3">Ideal Buyer</th>
                    <th className="px-3 py-3">Included MAU</th>
                    <th className="px-3 py-3">DB Reads / Writes</th>
                    <th className="px-3 py-3">Storage / BW</th>
                    <th className="px-3 py-3">AI Calls</th>
                    <th className="px-3 py-3">Overage Rates</th>
                    <th className="px-4 py-3 text-right">Monthly / Annual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {TIERS.map((tier) => {
                    const spec = SUBSCRIPTION_TIER_CATALOG[tier];
                    return (
                      <tr key={tier} className="hover:bg-[#FAFAFA]">
                        <td className="px-4 py-3 font-semibold text-[#09090B]">{spec.tier}</td>
                        <td className="px-3 py-3 text-[#52525B] max-w-[230px]">{spec.targetSegment}</td>
                        <td className="px-3 py-3 font-mono">{spec.includedMau.toLocaleString('en-IN')}</td>
                        <td className="px-3 py-3 font-mono">
                          {spec.includedReadsMillions}M R / {spec.includedWritesMillions}M W
                        </td>
                        <td className="px-3 py-3 font-mono">
                          {spec.includedStorageGb} GB / {spec.includedBandwidthGb} GB
                        </td>
                        <td className="px-3 py-3 font-mono">{spec.includedAiCalls.toLocaleString('en-IN')}</td>
                        <td className="px-3 py-3 font-mono text-[11px] text-[#52525B]">
                          ₹{spec.overagePer100kOpsInr}/100K ops · ₹{spec.overagePerGbStorageInr}/GB
                        </td>
                        <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                          <div className="font-bold text-[#09090B]">{formatINR(spec.monthlyPriceInr)}/mo</div>
                          <div className="text-[10px] text-emerald-700">
                            {formatINR(spec.annualPriceInr)}/yr (Est. infra ~{formatINR(spec.estimatedInfraCostInr)})
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: SMS OTP PASSWORD MANAGER & AUTO-LOGIN SECURITY CONTROLS    */}
        {/* ================================================================= */}
        {activeTab === 'security' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5" data-testid="dev-security-panel">
            {/* Left 7 cols: SMS OTP Password Change Console (Hotels + Developer Mode) */}
            <section className="xl:col-span-7 bg-white border border-[#E4E4E7] rounded-md p-5 space-y-4">
              <div className="border-b border-[#E4E4E7] pb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4" />
                    SMS OTP Password Change (Hotels, Banquets &amp; Developer Mode)
                  </h2>
                  <p className="text-[11px] text-[#71717A] mt-0.5">
                    Single-use 6-digit SMS OTP verified on the server before updating salted scrypt password hashes.
                  </p>
                </div>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B]">
                  Gateway: {vaultStatus?.smsProvider === 'twilio'
                    ? 'Twilio Live SMS'
                    : vaultStatus?.smsProvider === 'msg91'
                      ? 'MSG91 India DLT'
                      : 'Preview Sandbox SMS'}
                </span>
              </div>

              {/* Target Scope Selector */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="otp-scope-hotel"
                  onClick={() => {
                    setOtpPurpose('hotel_password');
                    setOtpChallenge(null);
                    setOtpError(null);
                  }}
                  className={`py-2.5 px-3 rounded border text-xs font-medium text-left flex items-center gap-2 ${
                    otpPurpose === 'hotel_password'
                      ? 'bg-[#09090B] text-white border-[#09090B]'
                      : 'bg-[#FAFAFA] text-[#52525B] border-[#D4D4D8]'
                  }`}
                >
                  <Building2 className="w-4 h-4 shrink-0" />
                  <span>Hotel / Banquet Admin Password</span>
                </button>
                <button
                  type="button"
                  data-testid="otp-scope-developer"
                  onClick={() => {
                    setOtpPurpose('developer_password');
                    setOtpChallenge(null);
                    setOtpError(null);
                  }}
                  className={`py-2.5 px-3 rounded border text-xs font-medium text-left flex items-center gap-2 ${
                    otpPurpose === 'developer_password'
                      ? 'bg-[#09090B] text-white border-[#09090B]'
                      : 'bg-[#FAFAFA] text-[#52525B] border-[#D4D4D8]'
                  }`}
                >
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <span>Developer Mode Master Password</span>
                </button>
              </div>

              {/* Step 1: Target + Phone + Request SMS OTP */}
              <form onSubmit={handleRequestSmsOtp} className="space-y-3 text-xs">
                {otpPurpose === 'hotel_password' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-[#52525B]">
                        Select Hotel / Banquet Property
                      </span>
                      <select
                        data-testid="otp-hotel-select"
                        value={otpTargetTenantId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setOtpTargetTenantId(nextId);
                          const match = tenants.find((t) => t.id === nextId);
                          if (match) {
                            setOtpAdminUsername(
                              match.adminCredential?.adminUsername || match.ownerEmail
                            );
                          }
                          setOtpChallenge(null);
                        }}
                        className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                      >
                        {tenants.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.businessName} ({t.licenseKey})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-[#52525B]">
                        Hotel Admin Username / Email
                      </span>
                      <input
                        type="text"
                        data-testid="otp-hotel-username"
                        value={otpAdminUsername}
                        onChange={(e) => setOtpAdminUsername(e.target.value)}
                        placeholder="gm@hotel.in"
                        className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                      />
                    </label>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5 items-end">
                  <label className="flex-1 w-full space-y-1">
                    <span className="text-[11px] font-medium text-[#52525B]">
                      Registered Mobile Number for SMS OTP (10-digit Indian or +E.164)
                    </span>
                    <input
                      type="tel"
                      data-testid="otp-phone-input"
                      required
                      value={otpPhoneInput}
                      onChange={(e) => setOtpPhoneInput(e.target.value)}
                      placeholder="e.g. 9830123456 or +919830123456"
                      className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono"
                    />
                  </label>
                  <button
                    type="submit"
                    data-testid="otp-send-btn"
                    disabled={otpSending}
                    className="w-full sm:w-auto px-4 py-2 rounded bg-[#09090B] text-white font-semibold hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
                  >
                    {otpSending ? 'Sending OTP…' : otpChallenge ? 'Resend SMS OTP' : 'Send 6-Digit SMS OTP'}
                  </button>
                </div>
              </form>

              {/* Step 2: Active OTP Challenge Verification + New Password */}
              {otpChallenge && (
                <form
                  onSubmit={handleVerifyOtpAndChangePassword}
                  data-testid="otp-verify-form"
                  className="p-4 rounded-md bg-[#FAFAFA] border border-[#09090B] space-y-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-2.5">
                    <div>
                      <p className="font-semibold text-[#09090B]">
                        OTP Sent to {otpChallenge.phoneMasked}
                      </p>
                      <p className="text-[11px] text-[#52525B]">
                        Target: <strong>{otpChallenge.targetLabel}</strong>
                      </p>
                    </div>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#09090B] text-white">
                      Expires {formatOtpCountdown(otpRemainingSec)}
                    </span>
                  </div>

                  {otpChallenge.deliveryMode === 'sandbox-preview' && otpChallenge.previewOtp && (
                    <div
                      data-testid="otp-sandbox-preview-box"
                      className="p-2.5 rounded bg-amber-50 border border-amber-300 text-amber-950 flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="text-[11px]">
                        <strong>Preview Sandbox Mode:</strong> Add Twilio or MSG91 keys in Settings → Secrets for live carrier SMS. Test OTP:
                      </span>
                      <span
                        data-testid="otp-sandbox-code"
                        className="font-mono text-sm font-bold tracking-widest px-2.5 py-0.5 rounded bg-white border border-amber-400"
                      >
                        {otpChallenge.previewOtp}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-[#52525B]">6-Digit SMS OTP *</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        data-testid="otp-code-input"
                        required
                        value={otpCodeInput}
                        onChange={(e) => setOtpCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-white font-mono text-sm tracking-widest"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-[#52525B]">New Strong Password *</span>
                      <div className="relative">
                        <input
                          type={showOtpNewPassword ? 'text' : 'password'}
                          data-testid="otp-new-password-input"
                          required
                          value={otpNewPassword}
                          onChange={(e) => setOtpNewPassword(e.target.value)}
                          placeholder="10+ chars mixed"
                          className="w-full px-3 py-2 pr-8 rounded border border-[#D4D4D8] bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOtpNewPassword((v) => !v)}
                          className="absolute right-2 top-2 text-[#71717A]"
                        >
                          {showOtpNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-medium text-[#52525B]">Confirm New Password *</span>
                      <input
                        type={showOtpNewPassword ? 'text' : 'password'}
                        data-testid="otp-confirm-password-input"
                        required
                        value={otpConfirmPassword}
                        onChange={(e) => setOtpConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-white"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap gap-2 text-[10px] font-mono">
                      {[
                        ['10+ ch', otpPwdPolicy.checks.length],
                        ['A-Z', otpPwdPolicy.checks.upper],
                        ['a-z', otpPwdPolicy.checks.lower],
                        ['0-9', otpPwdPolicy.checks.digit],
                        ['Symbol', otpPwdPolicy.checks.symbol],
                      ].map(([lbl, ok]) => (
                        <span
                          key={String(lbl)}
                          className={`px-1.5 py-0.5 rounded border ${
                            ok
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'bg-white border-[#E4E4E7] text-[#71717A]'
                          }`}
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                    <button
                      type="submit"
                      data-testid="otp-verify-submit-btn"
                      disabled={otpVerifying || otpRemainingSec === 0}
                      className="px-4 py-2 rounded bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {otpVerifying ? 'Verifying OTP…' : 'Verify SMS OTP & Update Password'}
                    </button>
                  </div>
                </form>
              )}

              {otpError && (
                <div
                  data-testid="otp-error-banner"
                  className="p-3 rounded bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{otpError}</span>
                </div>
              )}

              {otpSuccess && (
                <div
                  data-testid="otp-success-banner"
                  className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{otpSuccess}</span>
                </div>
              )}
            </section>

            {/* Right 5 cols: Fortress Security Command Center + Intrusion Audit Log */}
            <div className="xl:col-span-5 space-y-5">
              {/* Fortress Zero-Trust 2FA & Panic Kill-Switch */}
              <section
                data-testid="dev-fortress-command-center"
                className="ios-glass-panel p-5 space-y-4"
              >
                <div className="border-b border-black/10 pb-3 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    Fortress 2FA &amp; Panic Kill-Switch
                  </h2>
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 font-mono text-[10px] font-semibold">
                    {securityTelemetry?.twoFactorEnabled ? '2FA ENFORCED' : '2FA READY'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-xl bg-white/80 border border-black/10">
                    <p className="text-[10px] font-mono uppercase text-[#71717A]">Active Dev / Hotel Sessions</p>
                    <p className="text-base font-mono font-bold text-[#09090B] tabular-nums">
                      {securityTelemetry?.activeDevSessionsCount ?? 1} / {securityTelemetry?.activeHotelSessionsCount ?? 0}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/80 border border-black/10">
                    <p className="text-[10px] font-mono uppercase text-[#71717A]">Recovery Codes Left</p>
                    <p className="text-base font-mono font-bold text-[#09090B] tabular-nums">
                      {securityTelemetry?.recoveryCodesRemaining ?? vaultStatus?.recoveryCodesRemaining ?? 0} / 8
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/80 border border-black/10">
                    <p className="text-[10px] font-mono uppercase text-[#71717A]">Key Derivation</p>
                    <p className="text-xs font-mono font-semibold text-emerald-800">
                      scrypt N={securityTelemetry?.scryptCostN ?? 32768}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/80 border border-black/10">
                    <p className="text-[10px] font-mono uppercase text-[#71717A]">Blocked IPs / Gen</p>
                    <p className="text-xs font-mono font-semibold text-[#09090B]">
                      {securityTelemetry?.lockedIpCount ?? 0} locked · Gen #{securityTelemetry?.sessionGeneration ?? 1}
                    </p>
                  </div>
                </div>

                {/* Master Password Confirmation for 2FA Rotate or Recovery Regeneration */}
                <form onSubmit={handleStart2faRotate} className="space-y-2.5 pt-2 border-t border-black/10 text-xs">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[#52525B]">
                      Confirm Master Password (to rotate 2FA or regenerate recovery codes)
                    </span>
                    <input
                      type="password"
                      data-testid="fortress-master-pwd-confirm"
                      value={fortressPwdConfirm}
                      onChange={(e) => setFortressPwdConfirm(e.target.value)}
                      placeholder="Enter current Developer Master Password"
                      className="w-full px-3 py-2 rounded-lg border border-[#D4D4D8] bg-white text-xs"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="submit"
                      data-testid="dev-rotate-2fa-btn"
                      disabled={fortressBusy || !fortressPwdConfirm}
                      className="py-2 px-3 rounded-lg bg-[#09090B] text-white text-[11px] font-semibold hover:bg-[#27272A] disabled:opacity-45 inline-flex items-center justify-center gap-1.5"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      {securityTelemetry?.twoFactorEnabled ? 'Rotate 2FA Key' : 'Enroll 2FA App'}
                    </button>
                    <button
                      type="button"
                      data-testid="dev-regen-recovery-btn"
                      disabled={fortressBusy || !fortressPwdConfirm}
                      onClick={() => void handleRegenerateRecoveryCodes()}
                      className="py-2 px-3 rounded-lg border border-[#09090B] bg-white text-[#09090B] text-[11px] font-semibold hover:bg-[#F4F4F5] disabled:opacity-45 inline-flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      New Recovery Codes
                    </button>
                  </div>
                </form>

                {pendingEnrollSecret && (
                  <form
                    onSubmit={handleConfirm2faRotate}
                    className="p-3.5 rounded-xl bg-[#09090B] text-white space-y-3 text-xs"
                  >
                    <div className="flex items-start gap-3">
                      <div className="p-1.5 bg-white rounded shrink-0">
                        <QrCodeSvg value={pendingEnrollSecret.otpAuthUri} size={84} />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <p className="font-semibold text-emerald-300">Scan New 2FA QR Code</p>
                        <p className="font-mono text-[10px] text-[#D4D4D8] break-all">
                          {pendingEnrollSecret.secretBase32}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={pendingEnrollCode}
                        onChange={(e) => setPendingEnrollCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="6-digit code"
                        required
                        className="flex-1 px-2.5 py-1.5 rounded bg-white text-[#09090B] font-mono text-sm tracking-widest"
                      />
                      <button
                        type="submit"
                        disabled={fortressBusy}
                        className="px-3 py-1.5 rounded bg-emerald-400 text-[#09090B] font-semibold"
                      >
                        Confirm 2FA
                      </button>
                    </div>
                  </form>
                )}

                {/* Emergency Kill-Switches */}
                <div className="pt-3 border-t border-black/10 space-y-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <select
                      aria-label="Select hotel to force logout"
                      value={revokeHotelTargetId}
                      onChange={(e) => setRevokeHotelTargetId(e.target.value)}
                      className="min-w-0 w-full flex-1 px-2.5 py-2 rounded-lg border border-[#D4D4D8] bg-white text-xs truncate"
                    >
                      {tenants.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.businessName} ({t.licenseKey})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      data-testid="dev-revoke-hotel-sessions-btn"
                      disabled={fortressBusy}
                      onClick={() => void handleRevokeHotelSessions()}
                      className="shrink-0 px-3 py-2 rounded-lg bg-amber-600 text-white text-[11px] font-semibold hover:bg-amber-700 whitespace-nowrap"
                    >
                      Kick Hotel Sessions
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="dev-panic-killswitch-btn"
                    disabled={fortressBusy}
                    onClick={() => void handlePanicRevokeAllDevSessions()}
                    className="w-full py-2.5 px-3 rounded-xl bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 inline-flex items-center justify-center gap-2"
                  >
                    <ShieldAlert className="w-4 h-4" />
                    Panic Kill-Switch: Revoke ALL Developer Sessions
                  </button>
                </div>
              </section>

              {/* Live Security & Intrusion Audit Feed */}
              <section className="ios-glass-panel p-5 space-y-3">
                <div className="border-b border-black/10 pb-2.5 flex items-center justify-between">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-[#09090B]" />
                    Live Security &amp; Intrusion Audit Feed
                  </h2>
                  <button
                    type="button"
                    onClick={() => devToken && void loadProtectedData(devToken)}
                    className="text-[11px] text-[#52525B] hover:text-[#09090B] inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Refresh
                  </button>
                </div>
                <div
                  data-testid="dev-security-intrusion-feed"
                  className="space-y-2 max-h-[240px] overflow-y-auto"
                >
                  {(securityTelemetry?.securityLog ?? []).length === 0 ? (
                    <p className="text-xs text-[#71717A] py-4 text-center">
                      No intrusion or vault security events recorded yet.
                    </p>
                  ) : (
                    (securityTelemetry?.securityLog ?? []).map((ev) => (
                      <div
                        key={ev.id}
                        className={`p-2.5 rounded-xl border text-xs space-y-0.5 ${
                          ev.severity === 'critical'
                            ? 'bg-rose-50 border-rose-200 text-rose-950'
                            : ev.severity === 'warning'
                              ? 'bg-amber-50 border-amber-200 text-amber-950'
                              : 'bg-white/80 border-black/10 text-[#09090B]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-black/5">
                            {ev.category}
                          </span>
                          <span className="font-mono text-[10px] text-[#71717A]">
                            {new Date(ev.timestamp).toLocaleTimeString('en-IN')}
                          </span>
                        </div>
                        <p className="text-[11px] font-medium leading-snug">{ev.summary}</p>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* SMS OTP Audit Log */}
              <section className="ios-glass-panel p-5 space-y-3">
                <div className="border-b border-black/10 pb-2.5 flex items-center justify-between">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <Server className="w-4 h-4" />
                    SMS OTP Password Change Audit Log
                  </h2>
                  <span className="font-mono text-[10px] text-[#71717A]">
                    {otpAuditLogs.length} events
                  </span>
                </div>
                {otpAuditLogs.length === 0 ? (
                  <p className="text-xs text-[#71717A] py-3 text-center">
                    No SMS OTP password resets recorded in this server session yet.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[180px] overflow-y-auto" data-testid="otp-audit-list">
                    {otpAuditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-2.5 rounded-xl bg-white/80 border border-black/10 text-xs space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#09090B] truncate">
                            {log.targetLabel}
                          </span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
                            {log.purpose === 'developer_password' ? 'DEV VAULT' : 'HOTEL ADMIN'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] font-mono text-[#71717A]">
                          <span>OTP Verified: {log.phoneMasked}</span>
                          <span>{new Date(log.timestamp).toLocaleTimeString('en-IN')}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
