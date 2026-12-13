import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
  Timer,
  UserCheck,
  Zap,
} from 'lucide-react';
import { AurestaCrest } from '../AurestaLogo';
import { useAurestaStore } from '../../store/useAurestaStore';
import { useSecurityStore } from '../../store/useSecurityStore';
import { validatePasswordStrength } from '../../lib/securityEngine';

interface AdminAuthGateProps {
  onBackToGuest?: () => void;
}

export function AdminAuthGate({ onBackToGuest }: AdminAuthGateProps) {
  const { state, isOnline } = useAurestaStore();
  const {
    vaultReady,
    vault,
    isVaultInitialized,
    isUsingTemporaryDemoAdmin,
    hotelDirectory,
    activeHotel,
    hotelAutoLoginEnabled,
    autoLoginStatus,
    setHotelAutoLoginEnabled,
    autoLoginHotel,
    refreshHotelDirectory,
    loginWithHotelIdPassword,
    claimMasterAdmin,
    quickLoginTemporaryAdmin,
    loginWithPin,
    loginErpWithGoogle,
    openAuthorConsole,
  } = useSecurityStore();

  const [authTab, setAuthTab] = useState<'password' | 'pin'>('password');

  const [setupName, setSetupName] = useState('Vikramaditya Roy');
  const [setupUser, setSetupUser] = useState('gm@grandheritage.com');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupPin, setSetupPin] = useState('');

  const [selectedHotelId, setSelectedHotelId] = useState<string>(() => activeHotel?.id || '');
  const [username, setUsername] = useState(() => vault.credentials[0]?.username || '');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [honeypot, setHoneypot] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  const authorClicksRef = useRef<number[]>([]);

  useEffect(() => {
    void refreshHotelDirectory();
  }, [refreshHotelDirectory]);

  useEffect(() => {
    if (!selectedHotelId && (activeHotel?.id || hotelDirectory[0]?.id)) {
      const nextId = activeHotel?.id || hotelDirectory[0].id;
      setSelectedHotelId(nextId);
      const matched = hotelDirectory.find((h) => h.id === nextId);
      if (matched?.adminUsername) {
        setUsername(matched.adminUsername);
      }
    }
  }, [activeHotel, hotelDirectory, selectedHotelId]);

  useEffect(() => {
    if (!username && vault.credentials[0]?.username) {
      setUsername(vault.credentials[0].username);
    }
  }, [vault.credentials, username]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const t = window.setInterval(() => {
      setLockoutSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [lockoutSeconds]);

  const pwStrength = validatePasswordStrength(setupPassword, vault.policy.enforceStrongPasswords);

  const handleAuthorSecretTap = () => {
    const now = Date.now();
    authorClicksRef.current = [...authorClicksRef.current.filter((t) => now - t < 1800), now];
    if (authorClicksRef.current.length >= 3) {
      authorClicksRef.current = [];
      openAuthorConsole();
    }
  };

  const handleClaimSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupPassword !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await claimMasterAdmin({
        displayName: setupName,
        username: setupUser,
        password: setupPassword,
        pin: setupPin || undefined,
        honeypot,
      });
      if (!res.ok) {
        setError(res.error || 'Unable to initialize admin vault.');
        if (res.retryAfterSeconds) setLockoutSeconds(res.retryAfterSeconds);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutSeconds > 0) return;
    setError(null);
    setBusy(true);
    try {
      const trimmedUser = username.trim();
      const explicitHotelId = trimmedUser.toUpperCase().startsWith('ERP-LIC-')
        ? trimmedUser
        : undefined;
      const res =
        authTab === 'password'
          ? await loginWithHotelIdPassword({
              hotelId: explicitHotelId,
              username: trimmedUser,
              password,
              honeypot,
            })
          : await loginWithPin({ username: trimmedUser, pin, honeypot });
      if (!res.ok) {
        setError(res.error || 'Authentication failed.');
        if (res.retryAfterSeconds) setLockoutSeconds(res.retryAfterSeconds);
        setPassword('');
        setPin('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleHotelAutoLogin = async () => {
    if (lockoutSeconds > 0) return;
    setError(null);
    setBusy(true);
    try {
      const boundId = activeHotel?.id || hotelDirectory[0]?.id || undefined;
      const res = await autoLoginHotel(boundId, true);
      if (!res.ok) {
        setError(res.error || 'Property auto-login failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await loginErpWithGoogle();
      if (!res.ok) {
        setError(res.error || 'Google Sign-In did not complete.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOneClickDemoLogin = async () => {
    if (lockoutSeconds > 0) return;
    setError(null);
    setBusy(true);
    try {
      const res = await quickLoginTemporaryAdmin();
      if (!res.ok) {
        setError(res.error || 'Unable to unlock with temporary staging credentials.');
        if (res.retryAfterSeconds) setLockoutSeconds(res.retryAfterSeconds);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!vaultReady || autoLoginStatus === 'authenticating') {
    return (
      <div className="min-h-dvh erp-workspace-bg flex items-center justify-center p-4 sm:p-6 text-[#09090B]">
        <div className="ios-glass-panel px-8 py-6 text-center space-y-2">
          <AurestaCrest monochrome className="w-7 h-9 mx-auto animate-pulse" />
          <p className="text-xs font-medium text-[#52525B]">
            {autoLoginStatus === 'authenticating'
              ? 'Signing in automatically with Hotel ID…'
              : 'Loading security vault…'}
          </p>
        </div>
      </div>
    );
  }

  const selectedHotelEntry =
    hotelDirectory.find((h) => h.id === selectedHotelId) || activeHotel || hotelDirectory[0] || null;

  return (
    <div
      data-testid="admin-auth-gate"
      className="erp-mono-shell erp-workspace-bg min-h-dvh overflow-x-clip text-[#09090B] flex flex-col justify-between p-3.5 sm:p-6"
    >
      {/* Top Minimal Software Header */}
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <AurestaCrest
            monochrome
            monogram={state.propertyConfig.brandMonogram}
            className="w-5 h-7 shrink-0"
          />
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-[#09090B]">
              {state.propertyConfig.hotelName}
            </span>
            <span className="font-mono text-[10px] font-medium px-1.5 py-0.5 rounded bg-white border border-[#E4E4E7] text-[#52525B]">
              {state.propertyConfig.softwareBadge || 'ERP'}
            </span>
          </div>
        </div>
        {onBackToGuest && (
          <button
            type="button"
            onClick={onBackToGuest}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-[#E4E4E7] text-xs font-medium text-[#27272A] hover:border-[#09090B] hover:text-[#09090B] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Guest Website
          </button>
        )}
      </div>

      {/* Center Frosted Glass Sign-In Card */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="max-w-md w-full mx-auto my-4 sm:my-6 ios-glass-panel overflow-hidden"
      >
        <div className="px-4 sm:px-6 py-4 border-b border-black/[0.06] bg-white/45 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[#09090B]">
              {isVaultInitialized
                ? `${state.propertyConfig.softwareName || 'HotelOS Enterprise'} Sign-In`
                : 'Initialize Admin Vault'}
            </h1>
            <p className="text-xs text-[#52525B] mt-0.5">
              {isVaultInitialized
                ? 'Sign in with Developer-Assigned Hotel ID & Password'
                : 'Set master administrator credentials'}
            </p>
          </div>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-mono border shrink-0 ${
              isOnline
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            {isOnline ? 'Online' : 'Offline'}
          </span>
        </div>

        <div className="p-6 space-y-4">
          {lockoutSeconds > 0 && (
            <div
              role="alert"
              data-testid="auth-lockout-banner"
              className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2"
            >
              <Timer className="w-4 h-4 text-rose-700 shrink-0" />
              <span>
                Too many attempts. Retry in{' '}
                <strong className="font-mono tabular-nums">{lockoutSeconds}s</strong>.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              data-testid="auth-error-alert"
              className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!isVaultInitialized ? (
            <form onSubmit={handleClaimSubmit} className="space-y-3.5 text-xs">
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="hp-company-url">Company Website</label>
                <input
                  id="hp-company-url"
                  name="website_url"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="claim-name" className="block font-medium text-[#3F3F46] mb-1">
                    Full Name
                  </label>
                  <input
                    id="claim-name"
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#D4D4D8] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="claim-user" className="block font-medium text-[#3F3F46] mb-1">
                    Admin ID
                  </label>
                  <input
                    id="claim-user"
                    type="text"
                    required
                    value={setupUser}
                    onChange={(e) => setSetupUser(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#D4D4D8] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="claim-password" className="block font-medium text-[#3F3F46] mb-1">
                  Master Password
                </label>
                <div className="relative">
                  <input
                    id="claim-password"
                    data-testid="claim-admin-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Min 8 chars, upper, lower, digit & symbol"
                    className="w-full pl-3 pr-9 py-2 bg-white border border-[#D4D4D8] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#09090B]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {setupPassword.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#71717A]">Strength</span>
                      <span
                        className={
                          pwStrength.valid
                            ? 'text-emerald-700 font-semibold'
                            : 'text-amber-800 font-semibold'
                        }
                      >
                        {pwStrength.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1 h-1">
                      {[1, 2, 3, 4].map((bar) => (
                        <div
                          key={bar}
                          className={`rounded-full ${
                            pwStrength.score >= bar
                              ? pwStrength.valid
                                ? 'bg-emerald-500'
                                : 'bg-amber-400'
                              : 'bg-[#E4E4E7]'
                          }`}
                        />
                      ))}
                    </div>
                    {pwStrength.issues.length > 0 && (
                      <p className="text-[10px] text-amber-800">{pwStrength.issues[0]}</p>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="claim-confirm" className="block font-medium text-[#3F3F46] mb-1">
                    Confirm Password
                  </label>
                  <input
                    id="claim-confirm"
                    data-testid="claim-admin-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#D4D4D8] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="claim-pin" className="block font-medium text-[#3F3F46] mb-1">
                    6-Digit PIN (Optional)
                  </label>
                  <input
                    id="claim-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={setupPin}
                    onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6 digits"
                    className="w-full px-3 py-2 bg-white border border-[#D4D4D8] text-[#09090B] font-mono tracking-[0.2em] placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:border-[#09090B]"
                  />
                </div>
              </div>

              <button
                type="submit"
                data-testid="claim-admin-submit-btn"
                disabled={busy || lockoutSeconds > 0}
                className="w-full py-2.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45"
              >
                <ShieldCheck className="w-4 h-4" />
                {busy ? 'Encrypting Vault…' : 'Set Master Password & Open ERP'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Single-Property Bound Auto-Login (Never lists other hotels) */}
              <div
                data-testid="hotel-id-autologin-box"
                className="p-4 rounded-2xl bg-white/75 border border-emerald-200/80 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#09090B] inline-flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-emerald-700" />
                    Property Quick Access
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#52525B] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="hotel-auto-login-toggle"
                      checked={hotelAutoLoginEnabled}
                      onChange={(e) => void setHotelAutoLoginEnabled(e.target.checked)}
                      className="rounded border-black/25 text-[#09090B] focus:ring-0"
                    />
                    Auto-login on boot
                  </label>
                </div>

                {selectedHotelEntry && (
                  <div
                    data-testid="login-selected-hotel-model"
                    className="px-3 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/70 space-y-0.5"
                  >
                    <p className="text-xs font-semibold text-[#09090B] truncate">
                      {selectedHotelEntry.businessName}
                    </p>
                    <p className="text-[11px] text-[#52525B] font-mono">
                      {selectedHotelEntry.licenseKey} · {selectedHotelEntry.erpModelLabel || 'Front Office PMS Base'}
                    </p>
                    <p className="text-[10px] text-emerald-800">
                      Private property workspace · Front Office PMS always unlocked
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  data-testid="hotel-id-auto-login-btn"
                  disabled={busy || lockoutSeconds > 0}
                  onClick={() => void handleHotelAutoLogin()}
                  className="w-full py-2.5 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45"
                >
                  <Zap className="w-3.5 h-3.5 text-emerald-400" />
                  {busy ? 'Opening Property Workspace…' : 'Continue to This Property'}
                </button>
              </div>

              {/* Local Staging Access Notice (never exposes plaintext credentials in the UI) */}
              {isUsingTemporaryDemoAdmin && (
                <div
                  data-testid="staging-demo-login-box"
                  className="p-3 rounded-xl bg-amber-50/90 border border-amber-200 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold text-amber-950 inline-flex items-center gap-1.5">
                      <Lock className="w-3 h-3 text-amber-700 shrink-0" />
                      Local Staging Vault Active
                    </span>
                    <p className="text-[10px] text-amber-800 mt-0.5">
                      Rotate to private hotel credentials inside Security Settings before handover.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="erp-one-click-demo-login-btn"
                    disabled={busy || lockoutSeconds > 0}
                    onClick={() => void handleOneClickDemoLogin()}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-900 text-white text-[11px] font-semibold hover:bg-amber-950 whitespace-nowrap shrink-0"
                  >
                    Open Staging
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-[#F4F4F5] border border-[#E4E4E7] text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('password');
                    setError(null);
                  }}
                  className={`py-1.5 rounded font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    authTab === 'password'
                      ? 'bg-white text-[#09090B] shadow-2xs'
                      : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('pin');
                    setError(null);
                  }}
                  className={`py-1.5 rounded font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    authTab === 'pin'
                      ? 'bg-white text-[#09090B] shadow-2xs'
                      : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Quick-PIN
                </button>
              </div>

              <form onSubmit={handleLoginSubmit} className="space-y-3.5 text-xs">
                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="hp-login-fax">Fax Number</label>
                  <input
                    id="hp-login-fax"
                    name="fax_ext"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="erp-login-user" className="block font-medium text-[#3F3F46] mb-1">
                    Hotel License ID or Admin Email
                  </label>
                  <input
                    id="erp-login-user"
                    data-testid="erp-login-username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ERP-LIC-2026-101 or gm@yourhotel.com"
                    className="w-full px-3 py-2 rounded-xl bg-white/90 border border-black/15 text-[#09090B] focus:outline-none focus:border-[#09090B]"
                  />
                </div>

                {authTab === 'password' ? (
                  <div>
                    <label htmlFor="erp-login-pw" className="block font-medium text-[#3F3F46] mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="erp-login-pw"
                        data-testid="erp-login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full pl-3 pr-9 py-2 bg-white border border-[#D4D4D8] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#09090B]"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label htmlFor="erp-login-pin" className="block font-medium text-[#3F3F46] mb-1">
                      6-Digit Shift PIN
                    </label>
                    <input
                      id="erp-login-pin"
                      data-testid="erp-login-pin"
                      type="password"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="••••••"
                      className="w-full px-3 py-2 bg-white border border-[#D4D4D8] text-[#09090B] font-mono text-base tracking-[0.4em] text-center focus:outline-none focus:border-[#09090B]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  data-testid="erp-login-submit-btn"
                  disabled={busy || lockoutSeconds > 0}
                  className="w-full py-2.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45"
                >
                  <UserCheck className="w-4 h-4" />
                  {busy ? 'Verifying…' : 'Sign In'}
                </button>
              </form>
            </div>
          )}

          <div className="pt-3 border-t border-[#E4E4E7] space-y-2.5">
            <button
              type="button"
              data-testid="erp-google-signin-btn"
              disabled={busy || !isOnline}
              onClick={() => void handleGoogleSignIn()}
              className="w-full py-2 px-3 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B] text-[#09090B] text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-40"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#09090B]" />
              Sign In with Google (Firebase Cloud)
            </button>

            <p className="text-[10px] text-[#71717A] text-center">
              AES-256-GCM Local DB · scrypt + HMAC Bearer Auth · Exponential Lockout Shield ({vault.policy.idleLockMinutes}m idle lock)
            </p>
          </div>
        </div>
      </motion.div>

      {/* Minimal Software Footer */}
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between text-[11px] text-[#71717A]">
        <span>
          {state.propertyConfig.softwareName || 'HotelOS Enterprise'} ·{' '}
          {state.propertyConfig.vendorName || 'Hospitality Cloud Systems'}
        </span>
        <button
          type="button"
          data-testid="hidden-author-gate-trigger"
          onClick={handleAuthorSecretTap}
          className="text-[#71717A] hover:text-[#52525B] transition-colors select-none cursor-default"
          title="Software Build Metadata"
        >
          v5.0 · White-Label
        </button>
      </div>
    </div>
  );
}
