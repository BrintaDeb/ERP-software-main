import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  Globe,
  IdCard,
  Lock,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import { useSecurityStore } from '../../store/useSecurityStore';
import { EncryptedKycVaultRecord, SensitiveKycPlaintext } from '../../lib/kycVault';

export function KycVaultPanel() {
  const {
    activeOperator,
    kycVaultRecords,
    unsealGuestKycRecord,
    markFrroFormCFiled,
    cloudSyncState,
  } = useAurestaStore();
  const { recordSecurityAuditEvent } = useSecurityStore();

  const [filter, setFilter] = useState<'all' | 'indian' | 'international'>('all');
  const [search, setSearch] = useState('');
  const [unsealedMap, setUnsealedMap] = useState<
    Record<string, { data: SensitiveKycPlaintext; expiresAt: number }>
  >({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState<string | null>(null);

  const canDecrypt =
    activeOperator.role === 'GM / Owner' || activeOperator.role === 'Front Office';

  // Auto re-mask timer for temporarily decrypted records (20s window)
  useEffect(() => {
    if (Object.keys(unsealedMap).length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      setUnsealedMap((prev) => {
        const next: Record<string, { data: SensitiveKycPlaintext; expiresAt: number }> = {};
        let changed = false;
        for (const [id, entry] of Object.entries(prev)) {
          if (entry.expiresAt > now) {
            next[id] = entry;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [unsealedMap]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return kycVaultRecords.filter((rec) => {
      if (filter !== 'all' && rec.citizenType !== filter) return false;
      if (
        q &&
        !rec.guestName.toLowerCase().includes(q) &&
        !rec.bookingId.toLowerCase().includes(q) &&
        !rec.roomNumber.toLowerCase().includes(q) &&
        !rec.nationality.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [kycVaultRecords, filter, search]);

  const stats = useMemo(() => {
    const indianCount = kycVaultRecords.filter((r) => r.citizenType === 'indian').length;
    const intlCount = kycVaultRecords.filter((r) => r.citizenType === 'international').length;
    const frroPending = kycVaultRecords.filter(
      (r) => r.frroRequired && r.frroStatus !== 'filed'
    ).length;
    return {
      total: kycVaultRecords.length,
      indianCount,
      intlCount,
      frroPending,
    };
  }, [kycVaultRecords]);

  const handleToggleDecrypt = async (rec: EncryptedKycVaultRecord) => {
    if (unsealedMap[rec.id]) {
      setUnsealedMap((prev) => {
        const copy = { ...prev };
        delete copy[rec.id];
        return copy;
      });
      return;
    }
    if (!canDecrypt) {
      setToast('Access restricted: only GM / Owner or Front Office operators can decrypt KYC records.');
      return;
    }
    try {
      const plaintext = await unsealGuestKycRecord(rec.id);
      if (!plaintext) {
        setToast('Unable to decrypt record with this terminal keystore.');
        return;
      }
      setUnsealedMap((prev) => ({
        ...prev,
        [rec.id]: { data: plaintext, expiresAt: Date.now() + 20_000 },
      }));
      setNowMs(Date.now());
      await recordSecurityAuditEvent({
        type: 'KYC_VAULT_UNMASKED',
        severity: 'warning',
        actor: activeOperator.fullName,
        scope: 'staff',
        summary: `Temporary 20s KYC decrypt · Room ${rec.roomNumber} (${rec.guestName} · ${rec.documentType})`,
        details: `Record ${rec.id} unmasked in memory by ${activeOperator.role}`,
      });
    } catch {
      setToast('GCM authentication failed — record integrity mismatch or wrong keystore.');
    }
  };

  const handleMarkFrroFiled = async (rec: EncryptedKycVaultRecord) => {
    await markFrroFormCFiled(rec.id);
    await recordSecurityAuditEvent({
      type: 'KYC_FRRO_FILED',
      severity: 'info',
      actor: activeOperator.fullName,
      scope: 'staff',
      summary: `FRRO Form C marked filed · Room ${rec.roomNumber} (${rec.guestName} · ${rec.nationality})`,
    });
    setToast(`FRRO Form C marked filed for ${rec.guestName} (Room ${rec.roomNumber}).`);
  };

  return (
    <div className="space-y-4">
      {/* Vault Security Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E4E4E7] rounded-lg p-3.5">
          <p className="text-[11px] text-[#71717A]">Sealed KYC Records</p>
          <p className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] rounded-lg p-3.5">
          <p className="text-[11px] text-[#71717A]">Indian Citizen IDs</p>
          <p className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums">
            {stats.indianCount}
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] rounded-lg p-3.5">
          <p className="text-[11px] text-[#71717A]">International / FRRO</p>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="font-mono text-xl font-semibold text-[#09090B] tabular-nums">
              {stats.intlCount}
            </span>
            {stats.frroPending > 0 && (
              <span className="text-[11px] font-medium text-amber-800">
                {stats.frroPending} FRRO pending
              </span>
            )}
          </div>
        </div>
        <div className="bg-white border border-[#E4E4E7] rounded-lg p-3.5">
          <p className="text-[11px] text-[#71717A]">Vault Cipher &amp; Storage</p>
          <div className="flex items-center gap-1.5 mt-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span className="font-mono text-xs font-semibold text-[#09090B] truncate">
              AES-256-GCM · {cloudSyncState === 'synced' ? 'Cloud + Local' : 'Isolated DB'}
            </span>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All (${stats.total})` },
            { id: 'indian', label: `Indian Citizens (${stats.indianCount})` },
            { id: 'international', label: `International Guests (${stats.intlCount})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id as 'all' | 'indian' | 'international')}
              className={`px-3 py-1.5 rounded-md text-xs border transition-colors ${
                filter === item.id
                  ? 'bg-[#09090B] text-white border-[#09090B] font-medium'
                  : 'bg-white text-[#52525B] border-[#E4E4E7] hover:border-[#09090B]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search encrypted KYC records"
            placeholder="Search guest, room, booking..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 rounded-md bg-white border border-[#D4D4D8] text-xs text-[#09090B]"
          />
        </div>
      </div>

      {toast && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {toast}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-emerald-800/70 hover:text-[#09090B] text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sealed Records List */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-[#E4E4E7] rounded-lg p-8 text-center space-y-2">
          <ShieldCheck className="w-6 h-6 text-[#71717A] mx-auto" />
          <p className="text-sm font-medium text-[#09090B]">No encrypted KYC records yet</p>
          <p className="text-xs text-[#71717A] max-w-md mx-auto">
            Verify an Indian ID or International Passport during Walk-In registration or Reserved Guest Check-In to seal an AES-256-GCM record into the vault.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5" data-testid="kyc-vault-records-list">
          {filtered.map((rec) => {
            const unsealed = unsealedMap[rec.id];
            const secondsLeft = unsealed
              ? Math.max(0, Math.ceil((unsealed.expiresAt - nowMs) / 1000))
              : 0;

            return (
              <div
                key={rec.id}
                data-testid={`kyc-vault-row-${rec.roomNumber}`}
                className="bg-white border border-[#E4E4E7] rounded-lg p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-[#09090B]">
                        {rec.guestName}
                      </span>
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#F4F4F5] border border-[#E4E4E7] text-[#09090B]">
                        Room {rec.roomNumber}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border ${
                          rec.citizenType === 'international'
                            ? 'bg-sky-50 border-sky-200 text-sky-900'
                            : 'bg-[#F4F4F5] border-[#D4D4D8] text-[#09090B]'
                        }`}
                      >
                        {rec.citizenType === 'international' ? (
                          <Globe className="w-3 h-3" />
                        ) : (
                          <IdCard className="w-3 h-3" />
                        )}
                        {rec.citizenType === 'international'
                          ? `${rec.nationality} (${rec.isoCountryCode})`
                          : 'Indian Citizen'}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10px] font-mono">
                        <CheckCircle2 className="w-3 h-3" />
                        {rec.verificationScore}/100
                      </span>
                      {rec.mrzVerified && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10px] font-mono">
                          ICAO MRZ
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52525B] font-mono">
                      <span>
                        {rec.documentType}: <strong className="text-[#09090B]">{rec.maskedNumber}</strong>
                      </span>
                      {rec.maskedVisaNumber && (
                        <span>
                          {rec.visaCategory}: <strong className="text-[#09090B]">{rec.maskedVisaNumber}</strong>
                        </span>
                      )}
                      {rec.documentExpiry && <span>Exp: {rec.documentExpiry}</span>}
                      <span>Booking: {rec.bookingId}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#71717A] font-mono">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" />
                        {rec.algorithm} · IV {rec.ivHex.slice(0, 8)}… · SHA256 {rec.documentFingerprint.slice(0, 12)}…
                      </span>
                      <span>Verified by {rec.verifiedBy}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {rec.frroRequired && (
                      rec.frroStatus === 'filed' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-medium">
                          <FileCheck2 className="w-3.5 h-3.5" />
                          FRRO Filed
                        </span>
                      ) : (
                        <button
                          type="button"
                          data-testid={`mark-frro-filed-${rec.roomNumber}`}
                          onClick={() => void handleMarkFrroFiled(rec)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100 text-[11px] font-medium"
                        >
                          <FileCheck2 className="w-3.5 h-3.5" />
                          Mark FRRO Filed
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      data-testid={`decrypt-kyc-${rec.roomNumber}`}
                      disabled={!canDecrypt}
                      onClick={() => void handleToggleDecrypt(rec)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#D4D4D8] bg-white text-[#09090B] hover:border-[#09090B] text-[11px] font-medium disabled:opacity-40"
                    >
                      {unsealed ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          Re-Mask ({secondsLeft}s)
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          Decrypt (20s)
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Temporary In-Memory Decrypted View (Auto re-masks after 20s) */}
                {unsealed && (
                  <div
                    data-testid={`kyc-unsealed-box-${rec.roomNumber}`}
                    className="p-3 rounded-md bg-[#FAFAFA] border border-[#09090B]/30 grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-[11px]"
                  >
                    <div>
                      <span className="text-[10px] text-[#71717A] block">Decrypted ID / Passport</span>
                      <span className="font-semibold text-[#09090B]">
                        {unsealed.data.documentNumber}
                      </span>
                    </div>
                    {unsealed.data.dateOfBirth && (
                      <div>
                        <span className="text-[10px] text-[#71717A] block">Date of Birth</span>
                        <span className="text-[#09090B]">{unsealed.data.dateOfBirth}</span>
                      </div>
                    )}
                    {unsealed.data.visaNumber && (
                      <div>
                        <span className="text-[10px] text-[#71717A] block">Visa / OCI Number</span>
                        <span className="text-[#09090B]">{unsealed.data.visaNumber}</span>
                      </div>
                    )}
                    {unsealed.data.portOfEntry && (
                      <div>
                        <span className="text-[10px] text-[#71717A] block">FRRO Port of Entry</span>
                        <span className="text-[#09090B] font-sans">{unsealed.data.portOfEntry}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
