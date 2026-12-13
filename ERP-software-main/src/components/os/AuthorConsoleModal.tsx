import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Bug,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  FileWarning,
  KeyRound,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Terminal,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { StaffRole } from '../../types/hotel';
import { useSecurityStore, AUTHOR_VERIFIED_EMAIL } from '../../store/useSecurityStore';
import { useAurestaStore } from '../../store/useAurestaStore';
import {
  SecuritySeverity,
  validatePasswordStrength,
} from '../../lib/securityEngine';
import { formatBytesCompact } from '../../lib/localDb';

interface BrowserPerfMetrics {
  ttfbMs: number | null;
  domInteractiveMs: number | null;
  loadCompleteMs: number | null;
  fcpMs: number | null;
  resourceCount: number;
  imageResources: number;
  scriptResources: number;
  swRegistrations: number;
  cacheBuckets: string[];
  deviceMemoryGb: number | null;
  hardwareThreads: number | null;
}

const STAFF_ROLES: StaffRole[] = [
  'GM / Owner',
  'Front Office',
  'POS Captain',
  'Housekeeping',
  'Night Auditor',
];

function collectBrowserMetrics(): Promise<BrowserPerfMetrics> {
  return new Promise((resolve) => {
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const nav = navEntries[0];
    const paintEntries = performance.getEntriesByType('paint');
    const fcp = paintEntries.find((p) => p.name === 'first-contentful-paint');
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];

    const imageResources = resources.filter((r) => r.initiatorType === 'img').length;
    const scriptResources = resources.filter((r) => r.initiatorType === 'script').length;

    const base: BrowserPerfMetrics = {
      ttfbMs: nav ? Math.max(0, Math.round(nav.responseStart - nav.requestStart)) : null,
      domInteractiveMs: nav ? Math.max(0, Math.round(nav.domInteractive)) : null,
      loadCompleteMs: nav ? Math.max(0, Math.round(nav.loadEventEnd || nav.domComplete)) : null,
      fcpMs: fcp ? Math.max(0, Math.round(fcp.startTime)) : null,
      resourceCount: resources.length,
      imageResources,
      scriptResources,
      swRegistrations: 0,
      cacheBuckets: [],
      deviceMemoryGb: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null,
      hardwareThreads: navigator.hardwareConcurrency ?? null,
    };

    const swPromise =
      'serviceWorker' in navigator
        ? navigator.serviceWorker.getRegistrations().then((r) => r.length).catch(() => 0)
        : Promise.resolve(0);
    const cachePromise =
      'caches' in window ? window.caches.keys().catch(() => [] as string[]) : Promise.resolve([] as string[]);

    void Promise.all([swPromise, cachePromise]).then(([swCount, buckets]) => {
      resolve({
        ...base,
        swRegistrations: swCount,
        cacheBuckets: buckets,
      });
    });
  });
}

export function AuthorConsoleModal() {
  const {
    state,
    localDbStats,
    localCheckpoints,
    cloudSyncState,
    lastCloudLatencyMs,
    isOnline,
  } = useAurestaStore();

  const {
    vault,
    isAuthorInitialized,
    posture,
    authorSession,
    authorModalOpen,
    runtimeErrors,
    closeAuthorConsole,
    claimAuthorVault,
    authenticateAuthor,
    authenticateAuthorWithGoogle,
    lockAuthorSession,
    updateSecurityPolicy,
    clearRateLimitBucket,
    verifySecurityLedger,
    simulateSecurityProbe,
    upsertStaffCredential,
    toggleStaffCredentialActive,
    clearRuntimeErrors,
  } = useSecurityStore();

  const [activeTab, setActiveTab] = useState<'security' | 'analysis' | 'policy'>('security');
  const [severityFilter, setSeverityFilter] = useState<'all' | SecuritySeverity>('all');

  // Author Auth State
  const [authorEmail, setAuthorEmail] = useState(AUTHOR_VERIFIED_EMAIL);
  const [authorName, setAuthorName] = useState('Software Author');
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Chain verification & perf state
  const [chainResult, setChainResult] = useState<{
    intact: boolean;
    checkedCount: number;
    brokenEventId: string | null;
  } | null>(null);
  const [perfMetrics, setPerfMetrics] = useState<BrowserPerfMetrics | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Staff Credential Provisioning State
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffUser, setNewStaffUser] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('Front Office');
  const [newStaffPass, setNewStaffPass] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [staffError, setStaffError] = useState<string | null>(null);

  useEffect(() => {
    if (authorModalOpen && authorSession) {
      void collectBrowserMetrics().then(setPerfMetrics);
    }
  }, [authorModalOpen, authorSession, activeTab]);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    if (!authorModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAuthorConsole();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authorModalOpen, closeAuthorConsole]);

  const filteredEvents = useMemo(() => {
    if (severityFilter === 'all') return vault.events;
    return vault.events.filter((e) => e.severity === severityFilter);
  }, [vault.events, severityFilter]);

  const rateLimitList = useMemo(() => Object.values(vault.rateLimits), [vault.rateLimits]);

  const passStrength = validatePasswordStrength(passphrase, true);

  const handleClaimAuthor = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (passphrase !== confirmPassphrase) {
      setAuthError('Passphrases do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await claimAuthorVault({
        email: authorEmail,
        displayName: authorName,
        passphrase,
        honeypot,
      });
      if (!res.ok) {
        setAuthError(res.error || 'Could not initialize Author vault.');
      } else {
        setPassphrase('');
        setConfirmPassphrase('');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAuthorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await authenticateAuthor({ passphrase, honeypot });
      if (!res.ok) {
        setAuthError(res.error || 'Invalid Author passphrase.');
        setPassphrase('');
      } else {
        setPassphrase('');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAuthorGoogle = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await authenticateAuthorWithGoogle();
      if (!res.ok) setAuthError(res.error || 'Google author check failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleVerifyChain = async () => {
    const res = await verifySecurityLedger();
    setChainResult(res);
    notify(
      res.intact
        ? `SHA-256 hash chain verified intact across ${res.checkedCount} security records.`
        : `Tampering detected at record ${res.brokenEventId}!`
    );
  };

  const handleExportForensics = () => {
    const report = {
      exportedAt: new Date().toISOString(),
      property: state.propertyConfig.hotelName,
      posture,
      policy: vault.policy,
      activeRateLimits: rateLimitList,
      securityEvents: vault.events,
      runtimeErrors,
      localDbStats,
      browserPerf: perfMetrics,
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `erp-author-forensics-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported Author security & software diagnostic report (.json).');
  };

  const handleProvisionStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError(null);
    const res = await upsertStaffCredential({
      username: newStaffUser,
      displayName: newStaffName,
      role: newStaffRole,
      password: newStaffPass,
      pin: newStaffPin || undefined,
    });
    if (!res.ok) {
      setStaffError(res.error || 'Failed to save staff credential.');
      return;
    }
    setNewStaffName('');
    setNewStaffUser('');
    setNewStaffPass('');
    setNewStaffPin('');
    notify(`Encrypted vault account updated for ${newStaffName || newStaffUser}.`);
  };

  return (
    <AnimatePresence>
      {authorModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="author-console-title"
          data-testid="author-console-modal"
          className="fixed inset-0 z-[70] bg-black/84 backdrop-blur-lg flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAuthorConsole();
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="erp-mono-shell w-full max-w-5xl max-h-[90vh] flex flex-col bg-white border border-[#09090B]/45 text-[#09090B] shadow-[0_24px_60px_rgba(9,9,11,0.18)] overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[#E4E4E7] bg-[#F7F7F8] flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-[#F4F4F5] border border-[#09090B]/45 text-[#09090B] shrink-0">
                  <Terminal className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-[0.24em] text-[#09090B]">
                    Hidden Developer Layer · Author Console
                  </p>
                  <h2 id="author-console-title" className="font-serif text-xl sm:text-2xl text-[#09090B] truncate">
                    Security Breach Forensics &amp; Software Analysis
                  </h2>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {authorSession && (
                  <button
                    type="button"
                    onClick={lockAuthorSession}
                    className="glass-hover-btn px-3 py-1.5 border border-[#E4E4E7] text-[10px] uppercase tracking-[0.14em] text-[#27272A] hover:text-[#09090B] inline-flex items-center gap-1.5"
                  >
                    <Lock className="w-3 h-3" />
                    Lock
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeAuthorConsole}
                  aria-label="Close Author Console"
                  className="glass-hover-btn p-2 border border-[#E4E4E7] text-[#52525B] hover:text-[#09090B]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {!authorSession ? (
              /* AUTHOR AUTHENTICATION GATE */
              <div className="p-6 sm:p-8 max-w-lg mx-auto w-full space-y-5 text-xs overflow-y-auto">
                <div className="p-4 bg-white border border-[#D4D4D8] space-y-1.5">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B] font-semibold flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5" />
                    {isAuthorInitialized ? 'Author Identity Verification' : 'First-Run Author Claim'}
                  </p>
                  <p className="text-[#52525B] leading-relaxed">
                    {isAuthorInitialized
                      ? 'Enter your cryptographic Author passphrase (3-attempt strict lockout) or verify with the registered Developer Google account.'
                      : 'Claim this hidden Author Developer Console with a strong passphrase (150k-iteration PBKDF2-SHA-256). No default developer passwords exist in source code.'}
                  </p>
                </div>

                {authError && (
                  <div
                    role="alert"
                    data-testid="author-auth-error"
                    className="p-3 bg-rose-50 border border-rose-300 text-rose-800 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                )}

                {!isAuthorInitialized ? (
                  <form onSubmit={handleClaimAuthor} className="space-y-3.5">
                    <div className="sr-only" aria-hidden="true">
                      <label htmlFor="hp-author-claim">Internal Token</label>
                      <input
                        id="hp-author-claim"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={honeypot}
                        onChange={(e) => setHoneypot(e.target.value)}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="author-name" className="block text-[#52525B] mb-1">
                          Author Name *
                        </label>
                        <input
                          id="author-name"
                          type="text"
                          required
                          value={authorName}
                          onChange={(e) => setAuthorName(e.target.value)}
                          className="w-full px-3 py-2 bg-[#F7F7F8] border border-[#E4E4E7] text-[#09090B]"
                        />
                      </div>
                      <div>
                        <label htmlFor="author-email" className="block text-[#52525B] mb-1">
                          Developer Email *
                        </label>
                        <input
                          id="author-email"
                          type="email"
                          required
                          value={authorEmail}
                          onChange={(e) => setAuthorEmail(e.target.value)}
                          className="w-full px-3 py-2 bg-[#F7F7F8] border border-[#E4E4E7] text-[#09090B]"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="author-pass-claim" className="block text-[#52525B] mb-1">
                        Author Master Passphrase *
                      </label>
                      <div className="relative">
                        <input
                          id="author-pass-claim"
                          data-testid="author-passphrase-input"
                          type={showPass ? 'text' : 'password'}
                          required
                          value={passphrase}
                          onChange={(e) => setPassphrase(e.target.value)}
                          placeholder="Min 8 chars, upper, lower, digit & symbol"
                          className="w-full pl-3 pr-10 py-2.5 bg-[#F7F7F8] border border-[#09090B]/45 text-[#09090B]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPass((s) => !s)}
                          aria-label={showPass ? 'Hide passphrase' : 'Show passphrase'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#52525B]"
                        >
                          {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {passphrase.length > 0 && (
                        <p
                          className={`text-[10px] mt-1 ${
                            passStrength.valid ? 'text-emerald-800' : 'text-amber-900'
                          }`}
                        >
                          Strength: {passStrength.label}
                          {passStrength.issues[0] ? ` · ${passStrength.issues[0]}` : ' · Verified'}
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="author-pass-confirm" className="block text-[#52525B] mb-1">
                        Confirm Author Passphrase *
                      </label>
                      <input
                        id="author-pass-confirm"
                        data-testid="author-passphrase-confirm"
                        type={showPass ? 'text' : 'password'}
                        required
                        value={confirmPassphrase}
                        onChange={(e) => setConfirmPassphrase(e.target.value)}
                        className="w-full px-3 py-2.5 bg-[#F7F7F8] border border-[#E4E4E7] text-[#09090B]"
                      />
                    </div>
                    <button
                      type="submit"
                      data-testid="author-claim-submit-btn"
                      disabled={authBusy}
                      className="btn-luxury-gold w-full py-2.5 text-[11px] font-semibold uppercase tracking-[0.16em]"
                    >
                      {authBusy ? 'Deriving PBKDF2 Key…' : 'Claim & Open Author Console'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleAuthorLogin} className="space-y-3.5">
                    <div className="sr-only" aria-hidden="true">
                      <label htmlFor="hp-author-login">Internal Token</label>
                      <input
                        id="hp-author-login"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={honeypot}
                        onChange={(e) => setHoneypot(e.target.value)}
                      />
                    </div>
                    <div>
                      <label htmlFor="author-pass-login" className="block text-[#52525B] mb-1">
                        Author Passphrase
                      </label>
                      <input
                        id="author-pass-login"
                        data-testid="author-login-passphrase"
                        type={showPass ? 'text' : 'password'}
                        required
                        value={passphrase}
                        onChange={(e) => setPassphrase(e.target.value)}
                        placeholder="Enter encrypted author passphrase"
                        className="w-full px-3 py-2.5 bg-[#F7F7F8] border border-[#09090B]/45 text-[#09090B]"
                      />
                    </div>
                    <button
                      type="submit"
                      data-testid="author-login-submit-btn"
                      disabled={authBusy}
                      className="btn-luxury-gold w-full py-2.5 text-[11px] font-semibold uppercase tracking-[0.16em]"
                    >
                      {authBusy ? 'Verifying…' : 'Unlock Author Console'}
                    </button>
                  </form>
                )}

                <div className="pt-3 border-t border-[#E4E4E7]">
                  <button
                    type="button"
                    disabled={authBusy || !isOnline}
                    onClick={() => void handleAuthorGoogle()}
                    className="glass-hover-btn w-full py-2.5 px-4 bg-[#F7F7F8] border border-[#E4E4E7] text-[#09090B] text-[11px] uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 disabled:opacity-40"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#09090B]" />
                    Verify Author via Google ({AUTHOR_VERIFIED_EMAIL})
                  </button>
                </div>
              </div>
            ) : (
              /* AUTHENTICATED AUTHOR CONSOLE BODY */
              <>
                {/* Navigation Tabs */}
                <div className="px-5 py-2.5 bg-[#0A0A0E] border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3 shrink-0">
                  <div className="flex flex-wrap items-center gap-1.5" role="tablist">
                    {(
                      [
                        ['security', 'Security Breaches & Shield', ShieldAlert],
                        ['analysis', 'Software & Website Analysis', Activity],
                        ['policy', 'Auth Policy & Staff Vault', Sliders],
                      ] as const
                    ).map(([id, label, Icon]) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === id}
                        data-testid={`author-tab-${id}`}
                        onClick={() => setActiveTab(id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-[11px] uppercase tracking-[0.12em] font-medium transition-colors ${
                          activeTab === id
                            ? 'bg-[#09090B] text-white font-semibold'
                            : 'text-[#52525B] hover:text-[#09090B] border border-[#E4E4E7]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleExportForensics}
                    className="glass-hover-btn px-3 py-1.5 border border-[#09090B]/45 text-[#09090B] text-[10px] uppercase tracking-[0.14em] inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Forensics JSON
                  </button>
                </div>

                {toast && (
                  <div
                    role="status"
                    className="mx-5 mt-4 p-3 bg-emerald-50 border border-emerald-300 text-xs text-emerald-800 flex items-center gap-2 shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>{toast}</span>
                  </div>
                )}

                <div className="p-5 overflow-y-auto flex-1 space-y-6 text-xs">
                  {/* TAB 1: SECURITY BREACHES & THREAT MONITOR */}
                  {activeTab === 'security' && (
                    <div className="space-y-6">
                      {/* KPI Strip */}
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="glass-hover-panel p-4 bg-white border border-[#D4D4D8]">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-[#52525B]">
                            Security Posture
                          </p>
                          <p className="font-mono text-2xl font-semibold text-[#09090B] mt-1 tabular-nums">
                            {posture.score}/100
                          </p>
                          <p className="text-[10px] text-emerald-800 mt-0.5">{posture.status}</p>
                        </div>

                        <div className="glass-hover-panel p-4 bg-white border border-[#E4E4E7]">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-[#52525B]">
                            Critical Breaches (24h)
                          </p>
                          <p
                            className={`font-mono text-2xl font-semibold mt-1 tabular-nums ${
                              posture.criticalCount > 0 ? 'text-rose-700' : 'text-emerald-800'
                            }`}
                          >
                            {posture.criticalCount}
                          </p>
                          <p className="text-[10px] text-[#71717A] mt-0.5">
                            High alerts: {posture.highCount}
                          </p>
                        </div>

                        <div className="glass-hover-panel p-4 bg-white border border-[#E4E4E7]">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-[#52525B]">
                            Active Rate Lockouts
                          </p>
                          <p
                            className={`font-mono text-2xl font-semibold mt-1 tabular-nums ${
                              posture.activeLockouts > 0 ? 'text-amber-900' : 'text-[#09090B]'
                            }`}
                          >
                            {posture.activeLockouts}
                          </p>
                          <p className="text-[10px] text-[#71717A] mt-0.5">
                            Failed logins (24h): {posture.failedLogins24h}
                          </p>
                        </div>

                        <div className="glass-hover-panel p-4 bg-white border border-[#E4E4E7]">
                          <p className="text-[10px] uppercase tracking-[0.16em] text-[#52525B]">
                            Hash Chain Audit
                          </p>
                          <p className="font-mono text-sm font-semibold text-[#09090B] mt-1.5">
                            {chainResult
                              ? chainResult.intact
                                ? `INTACT (${chainResult.checkedCount})`
                                : `BROKEN (${chainResult.brokenEventId})`
                              : `${vault.events.length} Chained Logs`}
                          </p>
                          <button
                            type="button"
                            data-testid="verify-hash-chain-btn"
                            onClick={() => void handleVerifyChain()}
                            className="text-[10px] text-[#09090B] underline underline-offset-4 mt-1 hover:text-[#09090B]"
                          >
                            Verify SHA-256 Chain →
                          </button>
                        </div>
                      </div>

                      {/* Defense Checklist + Active Rate Limits */}
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                        <div className="lg:col-span-6 p-4 bg-white border border-[#E4E4E7] space-y-2.5">
                          <div className="flex items-center justify-between">
                            <p className="text-[10px] uppercase tracking-[0.18em] text-[#09090B]">
                              Active Safeguard Verification
                            </p>
                            <button
                              type="button"
                              data-testid="simulate-probe-btn"
                              onClick={() =>
                                void simulateSecurityProbe().then(() =>
                                  notify('Synthetic security probe blocked and recorded in hash chain.')
                                )
                              }
                              className="glass-hover-btn px-2.5 py-1 border border-amber-300 text-amber-900 text-[10px] uppercase tracking-wider"
                            >
                              Run Probe Self-Test
                            </button>
                          </div>
                          {posture.checks.map((chk) => (
                            <div
                              key={chk.label}
                              className="flex items-start justify-between gap-3 py-1.5 border-b border-[#E4E4E7] last:border-0"
                            >
                              <div className="flex items-start gap-2">
                                {chk.passed ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                                ) : (
                                  <FileWarning className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                                )}
                                <div>
                                  <p className="text-[#09090B] font-medium">{chk.label}</p>
                                  <p className="text-[10px] text-[#71717A]">{chk.detail}</p>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="lg:col-span-6 p-4 bg-white border border-[#E4E4E7] space-y-3">
                          <p className="text-[10px] uppercase tracking-[0.18em] text-[#09090B]">
                            Rate-Limit Buckets &amp; Lockout Shield
                          </p>
                          {rateLimitList.length === 0 ? (
                            <div className="py-8 text-center text-[#71717A]">
                              No rate-limited identifiers or active lockouts.
                            </div>
                          ) : (
                            <div className="space-y-2 max-h-56 overflow-y-auto">
                              {rateLimitList.map((b) => {
                                const isLocked = Boolean(b.lockedUntil && b.lockedUntil > Date.now());
                                const secsLeft = isLocked && b.lockedUntil
                                  ? Math.max(0, Math.ceil((b.lockedUntil - Date.now()) / 1000))
                                  : 0;
                                return (
                                  <div
                                    key={b.key}
                                    className="p-2.5 bg-white border border-[#E4E4E7] flex items-center justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="font-mono text-[#09090B] truncate">{b.key}</p>
                                      <p className="text-[10px] text-[#52525B] tabular-nums">
                                        {b.totalFailures} failures · {b.lockoutCount} lockouts
                                        {isLocked ? ` · Locked (${secsLeft}s left)` : ''}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void clearRateLimitBucket(b.key).then(() =>
                                          notify(`Released rate-limit bucket ${b.key}.`)
                                        )
                                      }
                                      className="glass-hover-btn px-2.5 py-1 border border-emerald-300 text-emerald-800 text-[10px] uppercase tracking-wider inline-flex items-center gap-1 shrink-0"
                                    >
                                      <Unlock className="w-3 h-3" />
                                      Release
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Tamper-Evident Security Event Stream */}
                      <div className="p-4 bg-white border border-[#E4E4E7] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[10px] uppercase tracking-[0.18em] text-[#09090B]">
                            Tamper-Evident Security &amp; Breach Ledger ({filteredEvents.length})
                          </p>
                          <div className="flex items-center gap-1">
                            {(['all', 'critical', 'high', 'warning', 'info'] as const).map((sev) => (
                              <button
                                key={sev}
                                type="button"
                                onClick={() => setSeverityFilter(sev)}
                                className={`px-2.5 py-1 text-[10px] uppercase tracking-wider border ${
                                  severityFilter === sev
                                    ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                                    : 'border-[#E4E4E7] text-[#52525B] hover:text-[#09090B]'
                                }`}
                              >
                                {sev}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5 max-h-64 overflow-y-auto">
                          {filteredEvents.length === 0 ? (
                            <p className="py-6 text-center text-[#71717A]">
                              No security events match this severity filter.
                            </p>
                          ) : (
                            filteredEvents.map((ev) => (
                              <div
                                key={ev.id}
                                className="p-2.5 bg-white border border-[#E4E4E7] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                                    <span
                                      className={
                                        ev.severity === 'critical'
                                          ? 'text-rose-700 font-semibold uppercase'
                                          : ev.severity === 'high'
                                          ? 'text-amber-900 font-semibold uppercase'
                                          : ev.severity === 'warning'
                                          ? 'text-yellow-200 uppercase'
                                          : 'text-emerald-800 uppercase'
                                      }
                                    >
                                      [{ev.severity}]
                                    </span>
                                    <span className="text-[#09090B]">{ev.type}</span>
                                    <span className="text-[#71717A]">· {ev.actor}</span>
                                    <span className="text-[#71717A]">
                                      · {new Date(ev.timestamp).toLocaleTimeString('en-IN')}
                                    </span>
                                  </div>
                                  <p className="text-[#27272A] mt-0.5">{ev.summary}</p>
                                  {ev.details && (
                                    <p className="text-[10px] text-[#71717A] mt-0.5">
                                      {ev.details}
                                    </p>
                                  )}
                                </div>
                                <span
                                  className="font-mono text-[9px] text-[#71717A] shrink-0"
                                  title={`SHA-256: ${ev.entryHash}`}
                                >
                                  #{ev.entryHash.slice(0, 10)}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: SOFTWARE & WEBSITE ANALYSIS */}
                  {activeTab === 'analysis' && (
                    <div className="space-y-5">
                      <div className="flex items-center justify-between">
                        <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B]">
                          Live Browser Performance, PWA Health &amp; ERP Data Telemetry
                        </p>
                        <button
                          type="button"
                          onClick={() => void collectBrowserMetrics().then(setPerfMetrics)}
                          className="glass-hover-btn px-3 py-1 border border-[#E4E4E7] text-[10px] uppercase tracking-wider inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Refresh Probe
                        </button>
                      </div>

                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="p-4 bg-white border border-[#E4E4E7]">
                          <p className="text-[10px] uppercase tracking-[0.14em] text-[#52525B]">
                            First Contentful Paint
                          </p>
                          <p className="font-mono text-2xl text-[#09090B] mt-1 tabular-nums">
                            {perfMetrics?.fcpMs !== null && perfMetrics?.fcpMs !== undefined
                              ? `${perfMetrics.fcpMs} ms`
                              : '—'}
                          </p>
                          <p className="text-[10px] text-[#71717A] mt-0.5">
                            TTFB: {perfMetrics?.ttfbMs ?? '—'} ms
                          </p>
                        </div>

                        <div className="p-4 bg-white border border-[#E4E4E7]">
                          <p className="text-[10px] uppercase tracking-[0.14em] text-[#52525B]">
                            DOM Interactive
                          </p>
                          <p className="font-mono text-2xl text-[#09090B] mt-1 tabular-nums">
                            {perfMetrics?.domInteractiveMs ?? '—'} ms
                          </p>
                          <p className="text-[10px] text-[#71717A] mt-0.5">
                            Resources: {perfMetrics?.resourceCount ?? 0} loaded
                          </p>
                        </div>

                        <div className="p-4 bg-white border border-[#E4E4E7]">
                          <p className="text-[10px] uppercase tracking-[0.14em] text-[#52525B]">
                            Offline PWA &amp; Cache
                          </p>
                          <p className="font-mono text-lg text-emerald-800 mt-1">
                            {perfMetrics && perfMetrics.swRegistrations > 0
                              ? `${perfMetrics.swRegistrations} SW Active`
                              : 'SW Registering'}
                          </p>
                          <p className="text-[10px] text-[#71717A] mt-0.5">
                            {perfMetrics?.cacheBuckets.length ?? 0} cache buckets ·{' '}
                            {isOnline ? 'Online' : 'Offline'}
                          </p>
                        </div>

                        <div className="p-4 bg-white border border-[#E4E4E7]">
                          <p className="text-[10px] uppercase tracking-[0.14em] text-[#52525B]">
                            Local IndexedDB
                          </p>
                          <p className="font-mono text-xl text-[#09090B] mt-1 tabular-nums">
                            {formatBytesCompact(localDbStats.estimatedUsageBytes)}
                          </p>
                          <p className="text-[10px] text-[#71717A] mt-0.5">
                            {localDbStats.totalRecords} records · {localCheckpoints.length} snapshots
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                        {/* ERP Collection Density */}
                        <div className="lg:col-span-7 p-4 bg-white border border-[#E4E4E7] space-y-3">
                          <p className="text-[10px] uppercase tracking-[0.18em] text-[#09090B] flex items-center gap-1.5">
                            <Database className="w-3.5 h-3.5" />
                            Software Data Density &amp; Sync Status
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[11px]">
                            {[
                              ['Rooms / Inventory', state.rooms.length],
                              ['Menu Dishes', state.menuItems.length],
                              ['Active KOTs', state.kots.length],
                              ['Banquet Events', state.banquetEvents.length],
                              ['Guest CRM Profiles', state.guestProfiles.length],
                              ['GST Tax Invoices', state.issuedInvoices.length],
                              ['Ledger Vouchers', state.ledgerEntries.length],
                              ['Vault Accounts', vault.credentials.length],
                              ['Security Logs', vault.events.length],
                            ].map(([label, val]) => (
                              <div
                                key={String(label)}
                                className="p-2.5 bg-white border border-[#E4E4E7] flex items-center justify-between"
                              >
                                <span className="text-[#52525B]">{label}</span>
                                <span className="font-mono font-semibold text-[#09090B] tabular-nums">
                                  {val}
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="pt-2 border-t border-[#E4E4E7] flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#52525B]">
                            <span>
                              Firebase Cloud: <strong className="text-[#09090B]">{cloudSyncState}</strong>
                              {lastCloudLatencyMs ? ` (${lastCloudLatencyMs}ms)` : ''}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Cpu className="w-3 h-3 text-[#09090B]" />
                              {perfMetrics?.hardwareThreads ?? '?'} CPU Threads
                              {perfMetrics?.deviceMemoryGb ? ` · ${perfMetrics.deviceMemoryGb}GB RAM` : ''}
                            </span>
                          </div>
                        </div>

                        {/* Runtime Error Capture */}
                        <div className="lg:col-span-5 p-4 bg-white border border-[#E4E4E7] space-y-3">
                          <div className="flex items-center justify-between">
                            <p className="text-[10px] uppercase tracking-[0.18em] text-[#09090B] flex items-center gap-1.5">
                              <Bug className="w-3.5 h-3.5" />
                              Runtime Exceptions ({runtimeErrors.length})
                            </p>
                            {runtimeErrors.length > 0 && (
                              <button
                                type="button"
                                onClick={clearRuntimeErrors}
                                className="text-[10px] text-[#52525B] hover:text-[#09090B] underline"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                          {runtimeErrors.length === 0 ? (
                            <div className="py-8 text-center text-emerald-800/85 space-y-1">
                              <CheckCircle2 className="w-5 h-5 mx-auto" />
                              <p>Zero uncaught JS errors or rejected promises in this session.</p>
                            </div>
                          ) : (
                            <div className="space-y-2 max-h-48 overflow-y-auto">
                              {runtimeErrors.map((err) => (
                                <div
                                  key={err.id}
                                  className="p-2.5 bg-rose-50 border border-rose-300 text-[10px]"
                                >
                                  <p className="font-mono text-rose-800">{err.source}</p>
                                  <p className="text-[#09090B] mt-0.5">{err.message}</p>
                                  {err.location && (
                                    <p className="text-[#71717A] mt-0.5 truncate">{err.location}</p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: AUTH POLICY & STAFF VAULT MANAGER */}
                  {activeTab === 'policy' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                      {/* Policy Knobs */}
                      <div className="lg:col-span-5 p-4 bg-white border border-[#E4E4E7] space-y-4">
                        <p className="text-[10px] uppercase tracking-[0.18em] text-[#09090B]">
                          Rate-Limit &amp; Session Hardening Policy
                        </p>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="pol-max-attempts" className="block text-[#52525B] mb-1">
                              Max Failed Tries
                            </label>
                            <input
                              id="pol-max-attempts"
                              type="number"
                              min={3}
                              max={10}
                              value={vault.policy.maxAttemptsPerWindow}
                              onChange={(e) =>
                                void updateSecurityPolicy({
                                  maxAttemptsPerWindow: Math.max(3, Math.min(10, Number(e.target.value) || 5)),
                                })
                              }
                              className="w-full px-3 py-2 bg-white border border-[#E4E4E7] font-mono text-[#09090B]"
                            />
                          </div>
                          <div>
                            <label htmlFor="pol-window" className="block text-[#52525B] mb-1">
                              Window (Mins)
                            </label>
                            <input
                              id="pol-window"
                              type="number"
                              min={1}
                              max={30}
                              value={vault.policy.windowMinutes}
                              onChange={(e) =>
                                void updateSecurityPolicy({
                                  windowMinutes: Math.max(1, Math.min(30, Number(e.target.value) || 5)),
                                })
                              }
                              className="w-full px-3 py-2 bg-white border border-[#E4E4E7] font-mono text-[#09090B]"
                            />
                          </div>
                          <div>
                            <label htmlFor="pol-lockout" className="block text-[#52525B] mb-1">
                              Base Lockout (Sec)
                            </label>
                            <input
                              id="pol-lockout"
                              type="number"
                              min={15}
                              max={600}
                              value={vault.policy.baseLockoutSeconds}
                              onChange={(e) =>
                                void updateSecurityPolicy({
                                  baseLockoutSeconds: Math.max(15, Math.min(600, Number(e.target.value) || 30)),
                                })
                              }
                              className="w-full px-3 py-2 bg-white border border-[#E4E4E7] font-mono text-[#09090B]"
                            />
                          </div>
                          <div>
                            <label htmlFor="pol-idle" className="block text-[#52525B] mb-1">
                              Idle Lock (Mins)
                            </label>
                            <input
                              id="pol-idle"
                              type="number"
                              min={2}
                              max={120}
                              value={vault.policy.idleLockMinutes}
                              onChange={(e) =>
                                void updateSecurityPolicy({
                                  idleLockMinutes: Math.max(2, Math.min(120, Number(e.target.value) || 15)),
                                })
                              }
                              className="w-full px-3 py-2 bg-white border border-[#E4E4E7] font-mono text-[#09090B]"
                            />
                          </div>
                        </div>

                        <div className="space-y-2 pt-2 border-t border-[#E4E4E7]">
                          {(
                            [
                              ['enforceStrongPasswords', 'Enforce Strong Password & Breach List'],
                              ['honeypotEnabled', 'Enable Invisible Bot Honeypot Trap'],
                              ['payloadGuardEnabled', 'Block XSS / SQL / NoSQL Payloads'],
                            ] as const
                          ).map(([key, label]) => (
                            <label
                              key={key}
                              className="flex items-center justify-between gap-2 py-1.5 cursor-pointer"
                            >
                              <span className="text-[#27272A]">{label}</span>
                              <input
                                type="checkbox"
                                checked={vault.policy[key]}
                                onChange={(e) => void updateSecurityPolicy({ [key]: e.target.checked })}
                                className="accent-[#09090B] w-4 h-4"
                              />
                            </label>
                          ))}
                        </div>
                      </div>

                      {/* Staff Credential Vault Provisioning */}
                      <div className="lg:col-span-7 space-y-4">
                        <form
                          onSubmit={handleProvisionStaff}
                          className="p-4 bg-white border border-[#E4E4E7] space-y-3"
                        >
                          <p className="text-[10px] uppercase tracking-[0.18em] text-[#09090B] flex items-center gap-1.5">
                            <UserPlus className="w-3.5 h-3.5" />
                            Provision or Rotate Encrypted Staff Login
                          </p>
                          {staffError && (
                            <p className="p-2.5 bg-rose-50 border border-rose-300 text-rose-800">
                              {staffError}
                            </p>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              required
                              placeholder="Staff Full Name"
                              value={newStaffName}
                              onChange={(e) => setNewStaffName(e.target.value)}
                              className="px-3 py-2 bg-white border border-[#E4E4E7] text-[#09090B]"
                            />
                            <input
                              type="text"
                              required
                              placeholder="Login Email / ID"
                              value={newStaffUser}
                              onChange={(e) => setNewStaffUser(e.target.value)}
                              className="px-3 py-2 bg-white border border-[#E4E4E7] text-[#09090B]"
                            />
                            <select
                              value={newStaffRole}
                              onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                              className="px-3 py-2 bg-white border border-[#E4E4E7] text-[#09090B]"
                            >
                              {STAFF_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                            <input
                              type="password"
                              required
                              placeholder="Strong Password"
                              value={newStaffPass}
                              onChange={(e) => setNewStaffPass(e.target.value)}
                              className="px-3 py-2 bg-white border border-[#E4E4E7] text-[#09090B]"
                            />
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              placeholder="Optional 6-Digit PIN"
                              value={newStaffPin}
                              onChange={(e) =>
                                setNewStaffPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              className="px-3 py-2 bg-white border border-[#E4E4E7] text-[#09090B] font-mono"
                            />
                            <button
                              type="submit"
                              className="btn-luxury-gold py-2 px-4 text-[10px] font-semibold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-1.5"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              Save Encrypted Login
                            </button>
                          </div>
                        </form>

                        <div className="p-4 bg-white border border-[#E4E4E7] space-y-2.5">
                          <p className="text-[10px] uppercase tracking-[0.18em] text-[#09090B] flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" />
                            Registered Vault Accounts ({vault.credentials.length})
                          </p>
                          {vault.credentials.length === 0 ? (
                            <p className="text-[#71717A] py-3">
                              No local staff credentials provisioned yet. Claim Master Admin from the ERP Gate or add one above.
                            </p>
                          ) : (
                            <div className="space-y-1.5 max-h-48 overflow-y-auto">
                              {vault.credentials.map((c) => (
                                <div
                                  key={c.id}
                                  className="p-2.5 bg-white border border-[#E4E4E7] flex items-center justify-between gap-3"
                                >
                                  <div className="min-w-0">
                                    <p className="text-[#09090B] font-medium truncate">
                                      {c.displayName}{' '}
                                      <span className="text-[#09090B] font-mono text-[10px]">
                                        ({c.role})
                                      </span>
                                    </p>
                                    <p className="text-[10px] text-[#71717A] font-mono truncate">
                                      {c.username} · {c.pinHashHex ? 'PW + PIN' : 'PW Only'} ·{' '}
                                      {c.failedAttempts} fails
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => void toggleStaffCredentialActive(c.id)}
                                    className={`px-2.5 py-1 text-[10px] uppercase tracking-wider border shrink-0 ${
                                      c.active
                                        ? 'border-emerald-300 text-emerald-800'
                                        : 'border-rose-300 text-rose-800'
                                    }`}
                                  >
                                    {c.active ? 'Active' : 'Suspended'}
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
