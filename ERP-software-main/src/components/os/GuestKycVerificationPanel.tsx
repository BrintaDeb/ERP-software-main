import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Globe,
  IdCard,
  KeyRound,
  Lock,
  ShieldCheck,
  ShieldX,
  X,
} from 'lucide-react';
import { IdProofType, Room } from '../../types/hotel';
import {
  CitizenCategory,
  INDIAN_PORTS_OF_ENTRY,
  INTERNATIONAL_COUNTRIES,
  KycVerificationInput,
  KycVerificationResult,
  verifyGuestIdentity,
  VisaCategory,
} from '../../utils/kycVerificationEngine';
import { EncryptedKycVaultRecord } from '../../lib/kycVault';
import { useAurestaStore } from '../../store/useAurestaStore';
import { useSecurityStore } from '../../store/useSecurityStore';

const INDIAN_DOC_TYPES: { id: IdProofType; label: string; placeholder: string }[] = [
  { id: 'Aadhaar Card', label: 'Aadhaar Card (UIDAI Verhoeff)', placeholder: '12-digit Aadhaar (e.g. 4829 1038 4712)' },
  { id: 'PAN Card', label: 'PAN Card (Income Tax)', placeholder: '10-char PAN (e.g. AFZPD9012K)' },
  { id: 'Passport', label: 'Indian Passport (MEA)', placeholder: '8-char Passport (e.g. Z4921803)' },
  { id: 'Driving License', label: 'Driving License (Parivahan)', placeholder: 'e.g. TR01 2018 0049182' },
  { id: 'Voter ID', label: 'Voter ID (ECI EPIC)', placeholder: 'e.g. TRW4910283' },
];

const VISA_CATEGORIES: VisaCategory[] = [
  'Tourist e-Visa',
  'Business Visa',
  'Medical Visa',
  'OCI Card',
  'Diplomatic / Official',
  'Employment / Student',
  'Nepal / Bhutan Treaty (Visa-Exempt)',
];

export interface KycFormState {
  citizenType: CitizenCategory;
  nationality: string;
  isoCountryCode: string;
  dateOfBirth: string;
  documentType: IdProofType;
  documentNumber: string;
  documentExpiry: string;
  visaCategory: VisaCategory;
  visaNumber: string;
  visaExpiry: string;
  portOfEntry: string;
  arrivalDateInIndia: string;
  mrzLine1: string;
  mrzLine2: string;
}

export function createInitialKycFormState(
  defaults?: Partial<KycFormState>
): KycFormState {
  return {
    citizenType: defaults?.citizenType ?? 'indian',
    nationality: defaults?.nationality ?? 'Indian',
    isoCountryCode: defaults?.isoCountryCode ?? 'IND',
    dateOfBirth: defaults?.dateOfBirth ?? '',
    documentType: defaults?.documentType ?? 'Aadhaar Card',
    documentNumber: defaults?.documentNumber ?? '',
    documentExpiry: defaults?.documentExpiry ?? '',
    visaCategory: defaults?.visaCategory ?? 'Tourist e-Visa',
    visaNumber: defaults?.visaNumber ?? '',
    visaExpiry: defaults?.visaExpiry ?? '',
    portOfEntry: defaults?.portOfEntry ?? INDIAN_PORTS_OF_ENTRY[0],
    arrivalDateInIndia: defaults?.arrivalDateInIndia ?? '',
    mrzLine1: defaults?.mrzLine1 ?? '',
    mrzLine2: defaults?.mrzLine2 ?? '',
  };
}

interface GuestKycVerificationFieldsProps {
  guestName: string;
  businessDate: string;
  checkOutDate?: string;
  form: KycFormState;
  onChange: (next: KycFormState) => void;
  verification: KycVerificationResult | null;
  onVerifiedResult: (result: KycVerificationResult, input: KycVerificationInput) => void;
}

export function GuestKycVerificationFields({
  guestName,
  businessDate,
  checkOutDate,
  form,
  onChange,
  verification,
  onVerifiedResult,
}: GuestKycVerificationFieldsProps) {
  const { recordSecurityAuditEvent } = useSecurityStore();
  const [showMrz, setShowMrz] = useState(false);

  const patchForm = (patch: Partial<KycFormState>) => {
    onChange({ ...form, ...patch });
  };

  const handleCitizenSwitch = (nextCitizen: CitizenCategory) => {
    if (nextCitizen === 'indian') {
      patchForm({
        citizenType: 'indian',
        nationality: 'Indian',
        isoCountryCode: 'IND',
        documentType: 'Aadhaar Card',
        documentNumber: '',
        documentExpiry: '',
        mrzLine1: '',
        mrzLine2: '',
      });
    } else {
      const defaultCountry = INTERNATIONAL_COUNTRIES[0];
      patchForm({
        citizenType: 'international',
        nationality: defaultCountry.name,
        isoCountryCode: defaultCountry.code,
        documentType: 'Passport',
        documentNumber: '',
        visaCategory: 'Tourist e-Visa',
      });
    }
  };

  const handleCountryChange = (isoCode: string) => {
    const found = INTERNATIONAL_COUNTRIES.find((c) => c.code === isoCode);
    patchForm({
      isoCountryCode: isoCode,
      nationality: found ? found.name : 'Foreign National',
      visaCategory: found?.visaExempt
        ? 'Nepal / Bhutan Treaty (Visa-Exempt)'
        : form.visaCategory === 'Nepal / Bhutan Treaty (Visa-Exempt)'
          ? 'Tourist e-Visa'
          : form.visaCategory,
    });
  };

  const runVerification = () => {
    const input: KycVerificationInput = {
      citizenType: form.citizenType,
      guestName,
      nationality: form.nationality,
      isoCountryCode: form.isoCountryCode,
      dateOfBirth: form.dateOfBirth || undefined,
      documentType: form.citizenType === 'international' ? 'Passport' : form.documentType,
      documentNumber: form.documentNumber,
      documentExpiry: form.documentExpiry || undefined,
      visaCategory: form.citizenType === 'international' ? form.visaCategory : undefined,
      visaNumber: form.citizenType === 'international' ? form.visaNumber : undefined,
      visaExpiry: form.citizenType === 'international' ? form.visaExpiry : undefined,
      portOfEntry: form.citizenType === 'international' ? form.portOfEntry : undefined,
      arrivalDateInIndia: form.citizenType === 'international' ? form.arrivalDateInIndia : undefined,
      mrzLine1: form.mrzLine1 || undefined,
      mrzLine2: form.mrzLine2 || undefined,
      businessDate,
      checkOutDate,
    };

    const result = verifyGuestIdentity(input);
    onVerifiedResult(result, input);

    void recordSecurityAuditEvent({
      type: result.passed ? 'KYC_VERIFIED' : 'KYC_REJECTED',
      severity: result.passed ? 'info' : 'warning',
      scope: 'staff',
      summary: result.passed
        ? `ID Verified (${result.score}/100): ${guestName.trim() || 'Guest'} · ${result.documentType} (${result.maskedNumber})`
        : `ID Verification Blocked: ${guestName.trim() || 'Guest'} · ${result.documentType} (${result.blockingErrors[0] ?? 'Failed checks'})`,
    });
  };

  const activeDocMeta =
    INDIAN_DOC_TYPES.find((d) => d.id === form.documentType) ?? INDIAN_DOC_TYPES[0];
  const isTreatyExempt =
    form.visaCategory === 'Nepal / Bhutan Treaty (Visa-Exempt)' ||
    form.isoCountryCode === 'NPL' ||
    form.isoCountryCode === 'BTN';
  const isOciCard = form.visaCategory === 'OCI Card';

  return (
    <div className="rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] p-4 space-y-3.5 text-xs">
      {/* Header & Citizen Type Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E4E4E7]">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#09090B]" />
          <span className="font-semibold text-[#09090B]">
            Pre-Onboarding ID &amp; Passport Verification
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-[#E4E4E7] font-mono text-[10px] text-[#52525B]">
            <Lock className="w-2.5 h-2.5" />
            AES-256-GCM
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-md bg-white p-0.5 border border-[#D4D4D8]">
          <button
            type="button"
            data-testid="kyc-citizen-indian"
            onClick={() => handleCitizenSwitch('indian')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors ${
              form.citizenType === 'indian'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B]'
            }`}
          >
            <IdCard className="w-3 h-3" />
            Indian Citizen
          </button>
          <button
            type="button"
            data-testid="kyc-citizen-international"
            onClick={() => handleCitizenSwitch('international')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors ${
              form.citizenType === 'international'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B]'
            }`}
          >
            <Globe className="w-3 h-3" />
            International Guest
          </button>
        </div>
      </div>

      {/* INDIAN CITIZEN FIELDS */}
      {form.citizenType === 'indian' ? (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-4">
            <label className="block text-[#52525B] mb-1">Indian Government ID *</label>
            <select
              aria-label="Indian Government ID Type"
              data-testid="kyc-doc-type-select"
              value={form.documentType}
              onChange={(e) => patchForm({ documentType: e.target.value as IdProofType })}
              className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B]"
            >
              {INDIAN_DOC_TYPES.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-5">
            <label className="block text-[#52525B] mb-1">ID Document Number *</label>
            <input
              type="text"
              aria-label="KYC Document Number"
              data-testid="kyc-doc-number-input"
              placeholder={activeDocMeta.placeholder}
              value={form.documentNumber}
              onChange={(e) => patchForm({ documentNumber: e.target.value })}
              className="w-full px-3 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B] font-mono"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[#52525B] mb-1">
              {form.documentType === 'Passport' ? 'Expiry Date *' : 'Date of Birth (Opt.)'}
            </label>
            {form.documentType === 'Passport' ? (
              <input
                type="date"
                aria-label="Passport Expiry Date"
                data-testid="kyc-doc-expiry-input"
                value={form.documentExpiry}
                onChange={(e) => patchForm({ documentExpiry: e.target.value })}
                className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B] font-mono"
              />
            ) : (
              <input
                type="date"
                aria-label="Guest Date of Birth"
                data-testid="kyc-dob-input"
                value={form.dateOfBirth}
                onChange={(e) => patchForm({ dateOfBirth: e.target.value })}
                className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B] font-mono"
              />
            )}
          </div>
        </div>
      ) : (
        /* INTERNATIONAL GUEST — PASSPORT + VISA + FRRO FORM C FIELDS */
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#52525B] mb-1">Country / Nationality *</label>
              <select
                aria-label="Foreign Country / Nationality"
                data-testid="kyc-country-select"
                value={form.isoCountryCode}
                onChange={(e) => handleCountryChange(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B]"
              >
                {INTERNATIONAL_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[#52525B] mb-1">Foreign Passport Number *</label>
              <input
                type="text"
                aria-label="Foreign Passport Number"
                data-testid="kyc-doc-number-input"
                placeholder="e.g. 538910472"
                value={form.documentNumber}
                onChange={(e) => patchForm({ documentNumber: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B] font-mono uppercase"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[#52525B] mb-1">Passport Expiry *</label>
              <input
                type="date"
                aria-label="Passport Expiry Date"
                data-testid="kyc-doc-expiry-input"
                value={form.documentExpiry}
                onChange={(e) => patchForm({ documentExpiry: e.target.value })}
                className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B] font-mono"
              />
            </div>

            <div>
              <label className="block text-[#52525B] mb-1">Date of Birth *</label>
              <input
                type="date"
                aria-label="Guest Date of Birth"
                data-testid="kyc-dob-input"
                value={form.dateOfBirth}
                onChange={(e) => patchForm({ dateOfBirth: e.target.value })}
                className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B] font-mono"
              />
            </div>

            <div>
              <label className="block text-[#52525B] mb-1">Indian Visa / OCI Category *</label>
              <select
                aria-label="Indian Visa Category"
                data-testid="kyc-visa-category-select"
                value={form.visaCategory}
                onChange={(e) => patchForm({ visaCategory: e.target.value as VisaCategory })}
                className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B]"
              >
                {VISA_CATEGORIES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 gap-3 ${
              isTreatyExempt ? 'sm:grid-cols-1' : isOciCard ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
            }`}
          >
            {!isTreatyExempt && (
              <>
                <div>
                  <label className="block text-[#52525B] mb-1">Visa / OCI Number *</label>
                  <input
                    type="text"
                    aria-label="Indian Visa Number"
                    data-testid="kyc-visa-number-input"
                    placeholder="e.g. IN90482173"
                    value={form.visaNumber}
                    onChange={(e) => patchForm({ visaNumber: e.target.value.toUpperCase() })}
                    className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B] font-mono uppercase"
                  />
                </div>
                {!isOciCard && (
                  <div>
                    <label className="block text-[#52525B] mb-1">Visa Expiry *</label>
                    <input
                      type="date"
                      aria-label="Indian Visa Expiry Date"
                      data-testid="kyc-visa-expiry-input"
                      value={form.visaExpiry}
                      onChange={(e) => patchForm({ visaExpiry: e.target.value })}
                      className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B] font-mono"
                    />
                  </div>
                )}
              </>
            )}

            <div>
              <label className="block text-[#52525B] mb-1">FRRO Port of Entry *</label>
              <select
                aria-label="FRRO Port of Entry"
                data-testid="kyc-port-entry-select"
                value={form.portOfEntry}
                onChange={(e) => patchForm({ portOfEntry: e.target.value })}
                className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] rounded-md text-[#09090B]"
              >
                {INDIAN_PORTS_OF_ENTRY.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Optional ICAO 9303 MRZ 2-Line Verifier */}
          <div className="pt-1">
            <button
              type="button"
              data-testid="toggle-mrz-btn"
              onClick={() => setShowMrz((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#52525B] hover:text-[#09090B]"
            >
              {showMrz ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              ICAO Doc 9303 Passport MRZ Checksum (Optional High-Assurance)
            </button>
            {showMrz && (
              <div className="mt-2 grid grid-cols-1 gap-2 p-3 rounded-md bg-white border border-[#E4E4E7]">
                <input
                  type="text"
                  aria-label="Passport MRZ Line 1"
                  data-testid="kyc-mrz-line1"
                  maxLength={44}
                  placeholder="MRZ Line 1 (44 chars): P<GBRWHITAKER<<CLAIRE<<<<<<<<<<<<<<<<<<<<<<<"
                  value={form.mrzLine1}
                  onChange={(e) => patchForm({ mrzLine1: e.target.value.toUpperCase() })}
                  className="w-full px-2.5 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] rounded font-mono text-[11px] text-[#09090B]"
                />
                <input
                  type="text"
                  aria-label="Passport MRZ Line 2"
                  data-testid="kyc-mrz-line2"
                  maxLength={44}
                  placeholder="MRZ Line 2 (44 chars): 5389104724GBR8904189F3108203<<<<<<<<<<<<<<00"
                  value={form.mrzLine2}
                  onChange={(e) => patchForm({ mrzLine2: e.target.value.toUpperCase() })}
                  className="w-full px-2.5 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] rounded font-mono text-[11px] text-[#09090B]"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Verify Trigger Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-[11px] text-[#71717A]">
          Masked preview only in PMS · Full ID sealed in AES-256-GCM vault.
        </p>
        <button
          type="button"
          data-testid="run-kyc-verify-btn"
          onClick={runVerification}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium whitespace-nowrap"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          {form.citizenType === 'indian' ? 'Verify Indian ID' : 'Verify Passport & Visa'}
        </button>
      </div>

      {/* Deterministic Verification Audit Breakdown */}
      {verification && (
        <div
          data-testid="kyc-verification-result"
          className={`rounded-md border p-3.5 space-y-2.5 ${
            verification.passed
              ? 'bg-emerald-50/70 border-emerald-300'
              : 'bg-rose-50/80 border-rose-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {verification.passed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <ShieldX className="w-4 h-4 text-rose-700 shrink-0" />
              )}
              <span
                className={`font-semibold text-xs ${
                  verification.passed ? 'text-emerald-900' : 'text-rose-900'
                }`}
              >
                {verification.passed
                  ? `VERIFIED · Score ${verification.score}/100`
                  : `VERIFICATION BLOCKED · ${verification.blockingErrors.length} issue(s)`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
              <span className="px-2 py-0.5 rounded bg-white border border-[#D4D4D8] text-[#09090B]">
                Masked: {verification.maskedNumber}
              </span>
              {verification.mrzVerified && (
                <span className="px-2 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-emerald-900">
                  ICAO MRZ OK
                </span>
              )}
              {verification.frroRequired && (
                <span
                  className={`px-2 py-0.5 rounded border ${
                    verification.frroReady
                      ? 'bg-sky-50 border-sky-300 text-sky-900'
                      : 'bg-rose-100 border-rose-300 text-rose-900'
                  }`}
                >
                  {verification.frroReady ? 'FRRO Form C Ready' : 'FRRO Incomplete'}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {verification.checks.map((chk) => (
              <div
                key={chk.id}
                className="flex items-start gap-1.5 px-2.5 py-1.5 rounded bg-white/85 border border-[#E4E4E7] text-[11px]"
              >
                {chk.status === 'pass' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                ) : chk.status === 'warn' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <ShieldX className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-medium text-[#09090B]">{chk.label}</p>
                  <p className="text-[#52525B] leading-snug">{chk.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// STANDALONE PRE-CHECK-IN KYC GATE MODAL (FOR RESERVED ROOMS)
// ============================================================================

interface PreCheckInKycModalProps {
  room: Room | null;
  onClose: () => void;
  onCompleted: (record: EncryptedKycVaultRecord, roomNumber: string) => void;
}

export function PreCheckInKycModal({ room, onClose, onCompleted }: PreCheckInKycModalProps) {
  const { state, sealGuestKycRecord, checkInRoom } = useAurestaStore();
  const { recordSecurityAuditEvent } = useSecurityStore();

  const guest = room?.currentGuest;
  const [form, setForm] = useState<KycFormState>(() =>
    createInitialKycFormState({
      citizenType: guest?.citizenType === 'international' ? 'international' : 'indian',
      nationality: guest?.nationality || 'Indian',
      isoCountryCode: guest?.isoCountryCode || (guest?.citizenType === 'international' ? 'USA' : 'IND'),
      documentType: guest?.citizenType === 'international' ? 'Passport' : guest?.idProofType || 'Aadhaar Card',
    })
  );
  const [verification, setVerification] = useState<KycVerificationResult | null>(null);
  const [lastInput, setLastInput] = useState<KycVerificationInput | null>(null);
  const [sealing, setSealing] = useState(false);
  const [sealError, setSealError] = useState<string | null>(null);

  useEffect(() => {
    if (!guest) return;
    const isIntl =
      guest.citizenType === 'international' ||
      (guest.nationality ? guest.nationality.toLowerCase() !== 'indian' && guest.nationality.toLowerCase() !== 'india' : false);
    setForm(
      createInitialKycFormState({
        citizenType: isIntl ? 'international' : 'indian',
        nationality: isIntl ? guest.nationality || 'United States' : 'Indian',
        isoCountryCode: isIntl ? guest.isoCountryCode || 'USA' : 'IND',
        documentType: isIntl ? 'Passport' : guest.idProofType || 'Aadhaar Card',
      })
    );
    setVerification(null);
    setLastInput(null);
    setSealError(null);
  }, [room?.number, guest?.bookingId]);

  if (!room || !guest) return null;

  const handleFormChange = (next: KycFormState) => {
    setForm(next);
    setVerification(null); // Require re-verification whenever document fields change
    setLastInput(null);
  };

  const handleSealAndCheckIn = async () => {
    if (!verification?.passed || !lastInput) {
      setSealError('Run and pass ID / Passport verification before issuing room keys.');
      return;
    }
    setSealing(true);
    setSealError(null);
    try {
      const sealed = await sealGuestKycRecord({
        bookingId: guest.bookingId,
        roomNumber: room.number,
        input: lastInput,
        result: verification,
        attachToRoom: false,
      });
      checkInRoom(room.number, sealed);
      await recordSecurityAuditEvent({
        type: 'KYC_VAULT_SEALED',
        severity: 'info',
        scope: 'staff',
        summary: `Guest Checked In & KYC Sealed · Room ${room.number} (${sealed.documentType} ${sealed.maskedNumber})`,
        details: `Cipher: AES-256-GCM · Fingerprint: ${sealed.documentFingerprint.slice(0, 12)}…`,
      });
      onCompleted(sealed, room.number);
    } catch (err) {
      setSealError(err instanceof Error ? err.message : 'Failed to encrypt and seal KYC record.');
    } finally {
      setSealing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pre-checkin-kyc-title"
    >
      <div className="w-full max-w-3xl bg-white text-[#09090B] rounded-lg border border-[#D4D4D8] max-h-[92vh] overflow-y-auto shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-3.5 bg-[#FAFAFA] border-b border-[#E4E4E7]">
          <div>
            <p className="text-[11px] font-medium text-[#71717A]">
              Mandatory Pre-Onboarding Security Gate · Room {room.number}
            </p>
            <h3 id="pre-checkin-kyc-title" className="text-base font-semibold text-[#09090B]">
              Verify Guest Identity Before Issuing Keys
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close identity verification gate"
            className="p-1.5 rounded-md text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Reservation summary strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-md bg-[#F4F4F5] border border-[#E4E4E7]">
            <div>
              <span className="text-[11px] text-[#71717A] block">Guest Name</span>
              <span className="font-semibold text-[#09090B]">{guest.guestName}</span>
            </div>
            <div>
              <span className="text-[11px] text-[#71717A] block">Booking Ref</span>
              <span className="font-mono text-[#09090B]">{guest.bookingId}</span>
            </div>
            <div>
              <span className="text-[11px] text-[#71717A] block">Stay Dates</span>
              <span className="font-mono text-[#09090B] tabular-nums">
                {guest.checkIn} → {guest.checkOut}
              </span>
            </div>
          </div>

          <GuestKycVerificationFields
            guestName={guest.guestName}
            businessDate={state.businessDate}
            checkOutDate={guest.checkOut}
            form={form}
            onChange={handleFormChange}
            verification={verification}
            onVerifiedResult={(res, inp) => {
              setVerification(res);
              setLastInput(inp);
            }}
          />

          {sealError && (
            <p className="p-3 rounded-md bg-rose-50 border border-rose-300 text-rose-800">
              {sealError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E4E4E7]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-md border border-[#E4E4E7] text-[#52525B] hover:text-[#09090B]"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="confirm-kyc-checkin-btn"
              disabled={!verification?.passed || sealing}
              onClick={() => void handleSealAndCheckIn()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#09090B] text-white font-medium hover:bg-[#27272A] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {sealing ? 'Encrypting & Sealing...' : 'Seal to Encrypted Vault & Issue Key'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
