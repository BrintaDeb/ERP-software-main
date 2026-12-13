import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Eye, EyeOff, KeyRound, ShieldCheck, X } from 'lucide-react';
import { useSecurityStore } from '../../store/useSecurityStore';
import { TEMP_STAGING_ADMIN, validatePasswordStrength } from '../../lib/securityEngine';

interface ClientHandoverModalProps {
  open: boolean;
  onClose: () => void;
  onRotated: (newUsername: string) => void;
}

/**
 * Allows the developer to replace the temporary staging Admin ID & Password with
 * permanent client credentials prior to handing over AurestaOS to a hotel.
 */
export function ClientHandoverModal({ open, onClose, onRotated }: ClientHandoverModalProps) {
  const { rotateTemporaryAdminToClient } = useSecurityStore();

  const [displayName, setDisplayName] = useState('Vikramaditya Roy');
  const [username, setUsername] = useState('gm@grandheritage.com');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pin, setPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pwStrength = validatePasswordStrength(password, true);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await rotateTemporaryAdminToClient({
        displayName,
        username,
        password,
        pin: pin || undefined,
      });
      if (!res.ok) {
        setError(res.error || 'Unable to update client administrator credentials.');
        return;
      }
      const finalUser = username.trim().toLowerCase();
      setPassword('');
      setConfirmPassword('');
      setPin('');
      onRotated(finalUser);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="client-handover-modal-title"
            data-testid="client-handover-modal"
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="erp-mono-shell w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white border border-[#09090B]/45 shadow-[0_24px_60px_rgba(9,9,11,0.16)] text-[#09090B]"
          >
            <div className="px-6 py-4 border-b border-[#E4E4E7] bg-white flex items-center justify-between gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-[0.22em] text-amber-900 flex items-center gap-1.5">
                  <KeyRound className="w-3 h-3" />
                  Client Handover Security Step
                </p>
                <h2
                  id="client-handover-modal-title"
                  className="font-serif text-2xl text-[#09090B] mt-0.5"
                >
                  Set Production Admin ID &amp; Password
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close credential rotation dialog"
                className="p-1.5 text-[#52525B] hover:text-[#09090B] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
              <div className="p-3 bg-amber-50 border border-amber-300 text-amber-900 leading-relaxed">
                This permanently replaces temporary ID{' '}
                <span className="font-mono text-amber-900">{TEMP_STAGING_ADMIN.username}</span>,
                encrypts the client&rsquo;s new password using 120,000-round PBKDF2-SHA-256, and{' '}
                <strong className="text-amber-950">automatically disables one-click login</strong> on
                the ERP lock screen.
              </div>

              {error && (
                <div
                  role="alert"
                  data-testid="handover-rotate-error"
                  className="p-3 bg-rose-50 border border-rose-300 text-rose-800 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="handover-name" className="block text-[#52525B] mb-1">
                    Client GM / Owner Name *
                  </label>
                  <input
                    id="handover-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3 py-2.5 bg-white border border-[#E4E4E7] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="handover-user" className="block text-[#52525B] mb-1">
                    New Client Admin ID / Email *
                  </label>
                  <input
                    id="handover-user"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="gm@clienthotel.com"
                    className="w-full px-3 py-2.5 bg-white border border-[#E4E4E7] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="handover-password" className="block text-[#52525B] mb-1">
                  New Production Master Password *
                </label>
                <div className="relative">
                  <input
                    id="handover-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 8 chars, upper, lower, digit & symbol"
                    className="w-full pl-3 pr-10 py-2.5 bg-white border border-[#D4D4D8] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#52525B] hover:text-[#09090B]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {password.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#52525B]">Vault Strength</span>
                      <span
                        className={
                          pwStrength.valid
                            ? 'text-emerald-800 font-semibold'
                            : 'text-amber-900 font-semibold'
                        }
                      >
                        {pwStrength.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1 h-1">
                      {[1, 2, 3, 4].map((bar) => (
                        <div
                          key={bar}
                          className={
                            pwStrength.score >= bar
                              ? pwStrength.valid
                                ? 'bg-emerald-400'
                                : 'bg-amber-400'
                              : 'bg-[#F4F4F5]'
                          }
                        />
                      ))}
                    </div>
                    {pwStrength.issues.length > 0 && (
                      <p className="text-[10px] text-amber-900">{pwStrength.issues[0]}</p>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="handover-confirm" className="block text-[#52525B] mb-1">
                    Confirm New Password *
                  </label>
                  <input
                    id="handover-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2.5 bg-white border border-[#E4E4E7] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="handover-pin" className="block text-[#52525B] mb-1">
                    New 6-Digit Quick-PIN (Optional)
                  </label>
                  <input
                    id="handover-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6 digits (optional)"
                    className="w-full px-3 py-2.5 bg-white border border-[#E4E4E7] text-[#09090B] font-mono tracking-[0.2em] placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:border-[#09090B]"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 border border-[#E4E4E7] text-[#27272A] hover:text-[#09090B] text-[11px] uppercase tracking-[0.14em]"
                >
                  Keep Staging ID for Now
                </button>
                <button
                  type="submit"
                  data-testid="confirm-handover-rotate-btn"
                  disabled={busy}
                  className="btn-luxury-gold px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.16em] inline-flex items-center gap-2 disabled:opacity-45"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {busy ? 'Encrypting Vault…' : 'Lock In Client Credentials'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
