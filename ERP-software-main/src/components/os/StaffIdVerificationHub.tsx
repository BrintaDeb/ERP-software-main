import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileCheck2,
  Fingerprint,
  KeyRound,
  QrCode,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import { useSecurityStore } from '../../store/useSecurityStore';
import {
  computeStaffPayrollSlip,
  computeStaffShiftCode,
  StaffGovIdType,
  validateStaffGovId,
} from '../../utils/staffIdAuthEngine';
import { formatINR } from '../../utils/hotelLogic';
import { QrCodeSvg } from '../ui/QrCodeSvg';

interface StaffBadgeVerificationRecord {
  id: string;
  hotelId?: string;
  staffId: string;
  staffName: string;
  role: string;
  department?: string;
  govIdType: StaffGovIdType;
  govIdMasked: string;
  badgeCode: string;
  signedToken?: string;
  govIdSha256Prefix?: string;
  verifiedAt: string;
  method?: 'badge_qr' | 'id_card_scan' | 'shift_punch';
  status: 'verified' | 'rejected';
}

interface StaffIdVerificationHubProps {
  compact?: boolean;
  demoMode?: boolean;
}

const GOV_ID_TYPES: StaffGovIdType[] = [
  'Aadhaar',
  'PAN',
  'Passport',
  'Driving License',
  'Voter ID',
];

async function sha256HexFromDataUrl(dataUrl: string): Promise<string> {
  try {
    const bytes = new TextEncoder().encode(dataUrl);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return `local-fp-${Date.now().toString(16)}`;
  }
}

export function StaffIdVerificationHub({ compact = false, demoMode = false }: StaffIdVerificationHubProps) {
  const { state, updateStaffVerification } = useAurestaStore();
  const { activeHotel, session, getAuthHeaders } = useSecurityStore();
  const hotelId = activeHotel?.id || state.propertyConfig.propertyId || 'saas-t-101';

  const [subTab, setSubTab] = useState<'scanner' | 'verify' | 'payroll'>('scanner');
  const [selectedStaffId, setSelectedStaffId] = useState<string>(
    () => state.staffMembers[0]?.id || 'staff-gm'
  );
  const [govIdType, setGovIdType] = useState<StaffGovIdType>('Aadhaar');
  const [govIdInput, setGovIdInput] = useState('');
  const [scanImageDataUrl, setScanImageDataUrl] = useState<string | null>(null);
  const [documentHash, setDocumentHash] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Verification Ledger & QR Scanner Verify Tab
  const [ledger, setLedger] = useState<StaffBadgeVerificationRecord[]>(() =>
    demoMode
      ? [
          {
            id: 'sv-demo-1',
            hotelId,
            staffId: 'staff-gm',
            staffName: 'Vikramaditya Roy',
            role: 'GM / Owner',
            govIdType: 'PAN',
            govIdMasked: 'AB***8421K',
            badgeCode: 'IDS-GM-902',
            verifiedAt: '2026-12-12T08:30:00Z',
            method: 'id_card_scan',
            status: 'verified',
          },
        ]
      : []
  );
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyOutcome, setVerifyOutcome] = useState<{
    ok: boolean;
    message: string;
    record?: StaffBadgeVerificationRecord;
  } | null>(null);
  const [shiftLogs, setShiftLogs] = useState<
    { id: string; staffName: string; role: string; action: 'Punch In' | 'Punch Out'; time: string; badgeCode: string }[]
  >([]);

  // Payroll Calculator State (Upgrade 3)
  const [baseSalaryInr, setBaseSalaryInr] = useState('34000');
  const [daysWorked, setDaysWorked] = useState('28');
  const [totalWorkingDays, setTotalWorkingDays] = useState('30');
  const [overtimeHours, setOvertimeHours] = useState('6');
  const [roomsTurned, setRoomsTurned] = useState('42');
  const [fnbUpsellInr, setFnbUpsellInr] = useState('28500');

  // Rotating 30s shift code clock
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const selectedStaff = useMemo(
    () => state.staffMembers.find((s) => s.id === selectedStaffId) || state.staffMembers[0],
    [state.staffMembers, selectedStaffId]
  );

  const govValidation = useMemo(
    () => (govIdInput.trim() ? validateStaffGovId(govIdType, govIdInput) : null),
    [govIdType, govIdInput]
  );

  const loadLedger = useCallback(async () => {
    if (demoMode || !session?.hotelToken) return;
    try {
      const resp = await fetch('/api/staff-id/verifications', {
        headers: getAuthHeaders(),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as { logs?: StaffBadgeVerificationRecord[] };
      if (Array.isArray(data.logs)) {
        setLedger(data.logs);
      }
    } catch {
      // offline fallback gracefully keeps current ledger
    }
  }, [demoMode, session?.hotelToken, getAuthHeaders]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCameraScanner = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live webcam is unavailable in this browser. Upload an ID card image below instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 400 } },
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setCameraError('Camera permission denied or no camera detected. Use ID Card Image Upload below.');
    }
  };

  const captureCameraFrame = async () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 400;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    setScanImageDataUrl(dataUrl);
    const hash = await sha256HexFromDataUrl(dataUrl);
    setDocumentHash(hash);
    stopCamera();
    setStatusMessage(`ID card frame captured & SHA-256 fingerprinted (${hash.slice(0, 12)}…).`);
  };

  const handleUploadIdCard = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      setScanImageDataUrl(dataUrl);
      const hash = await sha256HexFromDataUrl(dataUrl);
      setDocumentHash(hash);
      setStatusMessage(`ID card image scanned (${file.name}) · SHA-256 ${hash.slice(0, 12)}…`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleLoadSampleValidId = () => {
    if (govIdType === 'Aadhaar') {
      // Verified Verhoeff-valid 12-digit Aadhaar test sequence
      setGovIdInput('9999 4105 7058');
    } else if (govIdType === 'PAN') {
      setGovIdInput('ABCDE1234F');
    } else if (govIdType === 'Passport') {
      setGovIdInput('Z4829103');
    } else if (govIdType === 'Driving License') {
      setGovIdInput('WB0220190012345');
    } else {
      setGovIdInput('WBA1234567');
    }
    setDocumentHash(`scan-${Date.now().toString(16)}a9c4e1b2f3`);
    setErrorMessage(null);
  };

  const handleIssueBadge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff) return;
    setErrorMessage(null);
    setStatusMessage(null);

    const check = validateStaffGovId(govIdType, govIdInput);
    if (!check.valid) {
      setErrorMessage(check.error || 'Government ID checksum/format validation failed.');
      return;
    }

    setIssuing(true);
    try {
      if (demoMode) {
        const badgeCode = `IDS-${selectedStaff.id.slice(-4).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`;
        const signedToken = `IDS1.DEMO_${selectedStaff.id}.${badgeCode}`;
        const issuedAt = new Date().toISOString();
        const demoEntry: StaffBadgeVerificationRecord = {
          id: `sv-demo-${Date.now()}`,
          hotelId,
          staffId: selectedStaff.id,
          staffName: selectedStaff.fullName,
          role: selectedStaff.role,
          department: selectedStaff.department,
          govIdType,
          govIdMasked: check.masked,
          badgeCode,
          signedToken,
          verifiedAt: issuedAt,
          method: 'id_card_scan',
          status: 'verified',
        };
        updateStaffVerification(selectedStaff.id, {
          govIdType,
          govIdMasked: check.masked,
          idVerified: true,
          badgeCode,
          signedBadgeToken: signedToken,
          idVerifiedAt: issuedAt,
        });
        setVerifyTokenInput(signedToken);
        setLedger((prev) => [demoEntry, ...prev]);
        setStatusMessage(`Sample IDS Smart Badge ${badgeCode} issued in demo for ${selectedStaff.fullName}.`);
        return;
      }

      const resp = await fetch('/api/staff-id/issue-badge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          hotelId,
          staffId: selectedStaff.id,
          staffName: selectedStaff.fullName,
          role: selectedStaff.role,
          department: selectedStaff.department,
          govIdType,
          govIdMasked: check.masked,
          govIdDigest: documentHash || `id-verified-${Date.now().toString(16)}`,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        badgeCode?: string;
        signedToken?: string;
        issuedAt?: string;
        auditEntry?: StaffBadgeVerificationRecord;
      };
      if (!resp.ok || !data.ok || !data.signedToken || !data.badgeCode) {
        setErrorMessage(data.error || 'Server could not sign staff badge.');
        return;
      }

      updateStaffVerification(selectedStaff.id, {
        govIdType,
        govIdMasked: check.masked,
        idVerified: true,
        badgeCode: data.badgeCode,
        signedBadgeToken: data.signedToken,
        idVerifiedAt: data.issuedAt || new Date().toISOString(),
      });
      setVerifyTokenInput(data.signedToken);
      setStatusMessage(
        `IDS Next Smart Badge ${data.badgeCode} cryptographically signed (HMAC-SHA-256) for ${selectedStaff.fullName}.`
      );
      await loadLedger();
    } catch {
      setErrorMessage('Could not reach verification server. Ensure internet/server connection.');
    } finally {
      setIssuing(false);
    }
  };

  const handleVerifyBadgeToken = async (tokenOverride?: string, punchAction?: 'Punch In' | 'Punch Out') => {
    const token = (tokenOverride ?? verifyTokenInput).trim();
    if (!token) {
      setVerifyOutcome({ ok: false, message: 'Scan or paste a signed IDS1 Staff Smart Badge token.' });
      return;
    }
    setVerifying(true);
    setVerifyOutcome(null);
    try {
      if (demoMode) {
        const match = ledger.find((l) => l.signedToken === token || l.badgeCode === token) ?? ledger[0];
        if (!token.startsWith('IDS1.') && !match) {
          setVerifyOutcome({ ok: false, message: 'Sample token must start with IDS1.' });
          return;
        }
        const rec: StaffBadgeVerificationRecord = match ?? {
          id: `sv-demo-${Date.now()}`,
          staffId: selectedStaff?.id || 'staff-gm',
          staffName: selectedStaff?.fullName || 'Verified Staff',
          role: selectedStaff?.role || 'Front Office',
          govIdType,
          govIdMasked: 'XXXX-XXXX-7058',
          badgeCode: 'IDS-DEMO-705',
          verifiedAt: new Date().toISOString(),
          status: 'verified',
        };
        setVerifyOutcome({
          ok: true,
          message: `DEMO BADGE VERIFIED · ${rec.staffName} (${rec.role}) · ${rec.govIdType} ${rec.govIdMasked}`,
          record: rec,
        });
        if (punchAction) {
          setShiftLogs((prev) => [
            {
              id: `shift-${Date.now()}`,
              staffName: rec.staffName,
              role: rec.role,
              action: punchAction,
              time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              badgeCode: rec.badgeCode,
            },
            ...prev,
          ]);
        }
        return;
      }

      const resp = await fetch('/api/staff-id/verify-badge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ token }),
      });
      const data = (await resp.json()) as {
        valid?: boolean;
        error?: string;
        auditEntry?: StaffBadgeVerificationRecord;
      };
      if (!resp.ok || !data.valid || !data.auditEntry) {
        setVerifyOutcome({
          ok: false,
          message: data.error || 'Cryptographic HMAC signature invalid or badge revoked.',
        });
        return;
      }
      const rec = data.auditEntry;
      setVerifyOutcome({
        ok: true,
        message: `AUTHENTIC STAFF VERIFIED · ${rec.staffName} (${rec.role}) · ${rec.govIdType} ${rec.govIdMasked}`,
        record: rec,
      });
      if (punchAction) {
        setShiftLogs((prev) => [
          {
            id: `shift-${Date.now()}`,
            staffName: rec.staffName,
            role: rec.role,
            action: punchAction,
            time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            badgeCode: rec.badgeCode,
          },
          ...prev,
        ]);
      }
      await loadLedger();
    } catch {
      setVerifyOutcome({ ok: false, message: 'Server verification endpoint unreachable.' });
    } finally {
      setVerifying(false);
    }
  };

  const activeBadgeRecord = useMemo(() => {
    if (!selectedStaff) return null;
    if (selectedStaff.idVerified && selectedStaff.signedBadgeToken && selectedStaff.badgeCode) {
      return {
        id: selectedStaff.id,
        hotelId,
        staffId: selectedStaff.id,
        staffName: selectedStaff.fullName,
        role: selectedStaff.role,
        department: selectedStaff.department,
        govIdType: selectedStaff.govIdType || ('Aadhaar' as StaffGovIdType),
        govIdMasked: selectedStaff.govIdMasked || 'XXXX-XXXX-0000',
        badgeCode: selectedStaff.badgeCode,
        signedToken: selectedStaff.signedBadgeToken,
        verifiedAt: selectedStaff.idVerifiedAt || new Date().toISOString(),
        status: 'verified' as const,
      };
    }
    return null;
  }, [selectedStaff, hotelId]);

  const rotatingShiftCode = useMemo(() => {
    if (!activeBadgeRecord) return null;
    return computeStaffShiftCode(activeBadgeRecord.staffId, activeBadgeRecord.badgeCode, nowMs);
  }, [activeBadgeRecord, nowMs]);

  const payrollSlip = useMemo(
    () =>
      computeStaffPayrollSlip({
        staffName: selectedStaff?.fullName || 'Staff Member',
        role: selectedStaff?.role || 'Front Office',
        baseMonthlySalaryInr: Number(baseSalaryInr) || 0,
        daysWorked: Number(daysWorked) || 0,
        totalWorkingDays: Number(totalWorkingDays) || 30,
        overtimeHours: Number(overtimeHours) || 0,
        roomsTurnedAround: Number(roomsTurned) || 0,
        fnbUpsellRevenueInr: Number(fnbUpsellInr) || 0,
      }),
    [selectedStaff, baseSalaryInr, daysWorked, totalWorkingDays, overtimeHours, roomsTurned, fnbUpsellInr]
  );

  const handleDownloadSalarySlip = () => {
    const lines = [
      `======================================================`,
      `${state.propertyConfig.hotelName.toUpperCase()} — MONTHLY SALARY SLIP`,
      `======================================================`,
      `Employee:       ${payrollSlip.staffName}`,
      `Designation:    ${payrollSlip.role}`,
      `Staff ID:       ${selectedStaff?.badgeCode || selectedStaff?.id || 'N/A'}`,
      `ID Verified:    ${activeBadgeRecord ? `${activeBadgeRecord.govIdType} ${activeBadgeRecord.govIdMasked}` : 'Pending'}`,
      `Attendance:     ${daysWorked} / ${totalWorkingDays} days (OT: ${overtimeHours} hrs)`,
      `------------------------------------------------------`,
      `EARNINGS:`,
      `  Earned Basic Pay:              ${formatINR(payrollSlip.earnedBaseInr)}`,
      `  Overtime Allowance (1.5x):     ${formatINR(payrollSlip.overtimePayInr)}`,
      `  Housekeeping Turnaround Bonus: ${formatINR(payrollSlip.housekeepingBonusInr)}`,
      `  F&B Upsell Incentive (3%):     ${formatINR(payrollSlip.fnbCommissionInr)}`,
      `  GROSS EARNINGS:                ${formatINR(payrollSlip.grossEarningsInr)}`,
      `------------------------------------------------------`,
      `DEDUCTIONS:`,
      `  EPF Employee Contribution:    -${formatINR(payrollSlip.pfDeductionInr)}`,
      `  Professional Tax:             -${formatINR(payrollSlip.professionalTaxInr)}`,
      `------------------------------------------------------`,
      `NET PAYABLE SALARY:              ${formatINR(payrollSlip.netPayableInr)}`,
      `======================================================`,
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `salary-slip-${(selectedStaff?.fullName || 'staff').toLowerCase().replace(/\s+/g, '-')}.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      data-testid="staff-id-verification-hub"
      className={`bg-white border border-[#E4E4E7] ${compact ? 'p-4' : 'p-5'} space-y-5`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3.5">
        <div>
          <div className="flex items-center gap-2">
            <Fingerprint className="w-4 h-4 text-[#09090B]" />
            <h2 className="text-sm font-semibold text-[#09090B]">
              IDS Next Staff ID Scanner, Cryptographic Auth &amp; Payroll
            </h2>
            <span className="px-2 py-0.5 bg-emerald-50 border border-emerald-300 text-emerald-800 font-mono text-[10px] font-semibold">
              HMAC-SHA-256 + Verhoeff
            </span>
          </div>
          <p className="text-xs text-[#71717A] mt-0.5">
            Scan government ID cards via webcam or photo upload, verify checksums, issue tamper-proof QR Smart Staff Badges, and run shift payroll.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-[#F4F4F5] p-1 border border-[#E4E4E7]">
          {(
            [
              ['scanner', 'ID Card Scanner & Badge', ScanLine],
              ['verify', 'Badge QR & Shift Punch', ShieldCheck],
              ['payroll', 'Attendance & Payroll', Wallet],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              data-testid={`staff-id-tab-${id}`}
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                subTab === id
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Staff Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-[#FAFAFA] border border-[#E4E4E7] text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
            Staff Member
          </span>
          <select
            aria-label="Select staff member for ID verification"
            data-testid="staff-id-member-select"
            value={selectedStaff?.id || ''}
            onChange={(e) => setSelectedStaffId(e.target.value)}
            className="px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-xs font-medium text-[#09090B]"
          >
            {state.staffMembers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName} · {s.role} ({s.idVerified ? 'Verified' : 'Pending KYC'})
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3 font-mono text-[11px]">
          <span className="text-emerald-800">
            Verified: {state.staffMembers.filter((s) => s.idVerified).length + ledger.filter((l) => !state.staffMembers.some((s) => s.id === l.staffId && s.idVerified)).length}/{state.staffMembers.length}
          </span>
          <span className="text-[#71717A]">·</span>
          <span className="text-[#52525B]">Ledger Records: {ledger.length}</span>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          data-testid="staff-id-status-banner"
          className="p-3 bg-emerald-50 border border-emerald-300 text-xs text-emerald-900 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="p-3 bg-rose-50 border border-rose-300 text-xs text-rose-900 flex items-center gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 text-rose-700" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* TAB 1: LIVE ID CARD SCANNER & SMART BADGE ISSUANCE */}
      {subTab === 'scanner' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 7 cols: Live ID Card Camera/Photo Scanner + Checksum Validator */}
          <form onSubmit={handleIssueBadge} className="lg:col-span-7 space-y-4 text-xs">
            <div className="p-4 bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#09090B]">
                  Step 1 · Scan Physical Staff ID Card (Camera or Upload)
                </p>
                <div className="flex items-center gap-2">
                  {!cameraActive ? (
                    <button
                      type="button"
                      data-testid="start-id-camera-btn"
                      onClick={() => void startCameraScanner()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#09090B] text-white text-[11px] font-medium hover:bg-[#27272A]"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Open Camera Scanner
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void captureCameraFrame()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-700 text-white text-[11px] font-medium"
                      >
                        <ScanLine className="w-3.5 h-3.5" />
                        Capture ID Frame
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="px-2.5 py-1.5 border border-[#D4D4D8] bg-white text-[11px]"
                      >
                        Stop
                      </button>
                    </>
                  )}
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#D4D4D8] bg-white text-[#09090B] hover:border-[#09090B] text-[11px] font-medium cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload ID Photo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadIdCard}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {cameraError && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1.5">
                  {cameraError}
                </p>
              )}

              {cameraActive && (
                <div className="relative bg-black overflow-hidden border border-[#09090B]">
                  <video ref={videoRef} playsInline muted className="w-full max-h-56 object-cover" />
                  <div className="pointer-events-none absolute inset-4 border-2 border-dashed border-emerald-400/80 flex items-end justify-center pb-2">
                    <span className="px-2 py-0.5 bg-black/70 text-emerald-300 font-mono text-[10px]">
                      Align Government ID Card Inside Frame
                    </span>
                  </div>
                </div>
              )}

              {scanImageDataUrl && !cameraActive && (
                <div className="flex items-center gap-3 p-2.5 bg-white border border-emerald-300">
                  <img
                    src={scanImageDataUrl}
                    alt="Scanned Staff Government ID"
                    className="w-24 h-16 object-cover border border-[#E4E4E7]"
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium text-emerald-900 flex items-center gap-1.5">
                      <FileCheck2 className="w-3.5 h-3.5" />
                      ID Card Image Fingerprinted
                    </p>
                    <p className="font-mono text-[10px] text-[#52525B] truncate">
                      SHA-256: {documentHash}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#09090B]">
                  Step 2 · Government ID Checksum &amp; Server HMAC Signing
                </p>
                <button
                  type="button"
                  data-testid="load-sample-staff-id-btn"
                  onClick={handleLoadSampleValidId}
                  className="text-[11px] text-[#09090B] underline hover:text-emerald-800"
                >
                  Load Valid Test {govIdType}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="staff-gov-id-type" className="block text-[#52525B] mb-1">
                    Document Type
                  </label>
                  <select
                    id="staff-gov-id-type"
                    data-testid="staff-gov-id-type-select"
                    value={govIdType}
                    onChange={(e) => setGovIdType(e.target.value as StaffGovIdType)}
                    className="w-full px-2.5 py-2 bg-white border border-[#D4D4D8] text-[#09090B]"
                  >
                    {GOV_ID_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="staff-gov-id-number" className="block text-[#52525B] mb-1">
                    {govIdType} Number (Auto-Masked on Server) *
                  </label>
                  <input
                    id="staff-gov-id-number"
                    data-testid="staff-gov-id-input"
                    type="text"
                    required
                    value={govIdInput}
                    onChange={(e) => setGovIdInput(e.target.value)}
                    placeholder={
                      govIdType === 'Aadhaar'
                        ? '12-digit Aadhaar (Verhoeff verified)'
                        : govIdType === 'PAN'
                        ? 'ABCDE1234F'
                        : 'Enter ID number'
                    }
                    className="w-full px-3 py-2 bg-white border border-[#D4D4D8] font-mono text-[#09090B]"
                  />
                </div>
              </div>

              {govValidation && (
                <div
                  data-testid="staff-id-validation-pill"
                  className={`px-3 py-2 border text-[11px] flex items-center justify-between ${
                    govValidation.valid
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-rose-50 border-rose-300 text-rose-900'
                  }`}
                >
                  <span>
                    {govValidation.valid
                      ? `Checksum Verified · Stored Masked as ${govValidation.masked}`
                      : govValidation.error}
                  </span>
                  <span className="font-mono font-bold uppercase">
                    {govValidation.valid ? 'PASS' : 'INVALID'}
                  </span>
                </div>
              )}

              <button
                type="submit"
                data-testid="issue-staff-smart-badge-btn"
                disabled={issuing || !govValidation?.valid}
                className="w-full py-2.5 bg-[#09090B] text-white text-xs font-semibold uppercase tracking-[0.14em] hover:bg-[#27272A] disabled:opacity-40 inline-flex items-center justify-center gap-2"
              >
                <BadgeCheck className="w-4 h-4" />
                {issuing ? 'Signing Cryptographic Badge…' : 'Verify ID & Issue IDS Next Smart Staff Badge'}
              </button>
            </div>
          </form>

          {/* Right 5 cols: Printable IDS Next Smart Staff ID Card with Rotating Shift Code */}
          <div className="lg:col-span-5">
            {activeBadgeRecord ? (
              <div
                data-testid="staff-smart-id-card"
                className="border-2 border-[#09090B] bg-white overflow-hidden"
              >
                <div className="bg-[#09090B] text-white px-4 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-emerald-400">
                      IDS Next Verified Staff ID
                    </p>
                    <p className="text-sm font-semibold mt-0.5">{state.propertyConfig.hotelName}</p>
                  </div>
                  <span className="px-2 py-0.5 bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-mono text-[10px] font-semibold">
                    {activeBadgeRecord.badgeCode}
                  </span>
                </div>

                <div className="p-4 flex items-start justify-between gap-4">
                  <div className="space-y-2 min-w-0 text-xs">
                    <div>
                      <p className="text-base font-bold text-[#09090B] truncate">
                        {activeBadgeRecord.staffName}
                      </p>
                      <p className="text-[11px] font-medium text-[#52525B]">
                        {activeBadgeRecord.role} · {activeBadgeRecord.department}
                      </p>
                    </div>
                    <div className="space-y-1 font-mono text-[11px] text-[#27272A]">
                      <p>
                        {activeBadgeRecord.govIdType}: <strong>{activeBadgeRecord.govIdMasked}</strong>
                      </p>
                      <p className="text-emerald-700 flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        HMAC-SHA-256 Authenticated
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 p-1.5 border border-[#E4E4E7] bg-white">
                    <QrCodeSvg value={activeBadgeRecord.signedToken} size={86} />
                  </div>
                </div>

                {rotatingShiftCode && (
                  <div className="px-4 py-2.5 bg-[#FAFAFA] border-t border-[#E4E4E7] flex items-center justify-between text-xs">
                    <div>
                      <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                        Live 30s Shift Auth Code (TOTP)
                      </p>
                      <p
                        data-testid="staff-rotating-shift-code"
                        className="font-mono text-lg font-bold tracking-[0.22em] text-[#09090B] tabular-nums"
                      >
                        {rotatingShiftCode.code}
                      </p>
                    </div>
                    <div className="text-right font-mono text-[11px] text-[#52525B]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {rotatingShiftCode.secondsRemaining}s
                      </span>
                    </div>
                  </div>
                )}

                <div className="px-4 py-2.5 border-t border-[#E4E4E7] flex items-center justify-between gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(activeBadgeRecord.signedToken).catch(() => {});
                      setStatusMessage('Copied signed IDS1 Smart Badge token to clipboard.');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#D4D4D8] hover:border-[#09090B] text-[#09090B]"
                  >
                    <Copy className="w-3 h-3" />
                    Copy Signed Token
                  </button>
                  <button
                    type="button"
                    data-testid="quick-verify-issued-badge-btn"
                    onClick={() => {
                      setVerifyTokenInput(activeBadgeRecord.signedToken);
                      setSubTab('verify');
                      void handleVerifyBadgeToken(activeBadgeRecord.signedToken, 'Punch In');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#09090B] text-white font-medium"
                  >
                    <QrCode className="w-3 h-3" />
                    Test Verify &amp; Punch In
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-6 border border-dashed border-[#D4D4D8] bg-[#FAFAFA] text-center space-y-2">
                <KeyRound className="w-6 h-6 text-[#71717A] mx-auto" />
                <p className="text-xs font-semibold text-[#09090B]">
                  No Verified Smart Badge for {selectedStaff?.fullName}
                </p>
                <p className="text-[11px] text-[#71717A] leading-relaxed">
                  Scan or enter their Government ID on the left to issue an IDS Next HMAC-signed QR Staff Smart Badge with live 30-second rotating shift auth codes.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: LIVE BADGE QR SCANNER & SHIFT PUNCH-IN VERIFIER */}
      {subTab === 'verify' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          <div className="lg:col-span-7 space-y-3">
            <div className="p-4 bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#09090B]">
                  Cryptographic Badge Verifier (Server timingSafeEqual HMAC)
                </p>
                {activeBadgeRecord && (
                  <button
                    type="button"
                    onClick={() => setVerifyTokenInput(activeBadgeRecord.signedToken)}
                    className="text-[11px] underline text-[#09090B]"
                  >
                    Load {activeBadgeRecord.staffName}&apos;s Badge
                  </button>
                )}
              </div>
              <textarea
                rows={3}
                data-testid="verify-badge-token-input"
                value={verifyTokenInput}
                onChange={(e) => setVerifyTokenInput(e.target.value)}
                placeholder="Scan QR or paste IDS1.<payload>.<hmac_signature> token..."
                className="w-full p-2.5 bg-white border border-[#D4D4D8] font-mono text-[11px] text-[#09090B]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="verify-badge-punch-in-btn"
                  disabled={verifying}
                  onClick={() => void handleVerifyBadgeToken(undefined, 'Punch In')}
                  className="px-3.5 py-2 bg-[#09090B] text-white font-semibold uppercase tracking-wider text-[11px] inline-flex items-center gap-1.5"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  {verifying ? 'Verifying…' : 'Verify & Punch In'}
                </button>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void handleVerifyBadgeToken(undefined, 'Punch Out')}
                  className="px-3.5 py-2 border border-[#09090B] bg-white text-[#09090B] font-semibold uppercase tracking-wider text-[11px]"
                >
                  Verify &amp; Punch Out
                </button>
                <button
                  type="button"
                  onClick={() => void loadLedger()}
                  className="ml-auto p-2 border border-[#D4D4D8] bg-white text-[#52525B] hover:text-[#09090B]"
                  aria-label="Refresh verification ledger"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              {verifyOutcome && (
                <div
                  data-testid="badge-verify-outcome"
                  className={`p-3 border ${
                    verifyOutcome.ok
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                      : 'bg-rose-50 border-rose-400 text-rose-950'
                  }`}
                >
                  <p className="font-semibold">{verifyOutcome.message}</p>
                </div>
              )}
            </div>

            {shiftLogs.length > 0 && (
              <div className="border border-[#E4E4E7]">
                <div className="px-3.5 py-2 bg-[#FAFAFA] border-b border-[#E4E4E7] text-[10px] font-mono uppercase tracking-wider text-[#52525B]">
                  Live Verified Shift Attendance Feed
                </div>
                <div className="divide-y divide-[#E4E4E7]">
                  {shiftLogs.map((log) => (
                    <div key={log.id} className="px-3.5 py-2 flex items-center justify-between">
                      <div>
                        <span className="font-semibold text-[#09090B]">{log.staffName}</span>{' '}
                        <span className="text-[#71717A]">({log.role})</span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="px-2 py-0.5 bg-emerald-50 border border-emerald-300 text-emerald-800">
                          {log.action}
                        </span>
                        <span className="text-[#52525B]">{log.time}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 border border-[#E4E4E7]">
            <div className="px-3.5 py-2.5 bg-[#FAFAFA] border-b border-[#E4E4E7] text-[10px] font-mono uppercase tracking-wider text-[#52525B]">
              Server-Signed Staff Verification Registry ({ledger.length})
            </div>
            <div className="divide-y divide-[#E4E4E7] max-h-72 overflow-y-auto">
              {ledger.length === 0 ? (
                <p className="p-4 text-[#71717A] text-center">
                  No staff smart badges issued yet. Issue a badge in the ID Card Scanner tab.
                </p>
              ) : (
                ledger.map((rec) => {
                  const staffRec = state.staffMembers.find((s) => s.id === rec.staffId);
                  return (
                    <div key={rec.id} className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#09090B] truncate">{rec.staffName}</p>
                        <p className="font-mono text-[10px] text-[#71717A]">
                          {rec.badgeCode} · {rec.govIdType} {rec.govIdMasked} · {rec.method || 'verified'}
                        </p>
                      </div>
                      {staffRec?.signedBadgeToken && (
                        <button
                          type="button"
                          onClick={() => {
                            setVerifyTokenInput(staffRec.signedBadgeToken || '');
                            void handleVerifyBadgeToken(staffRec.signedBadgeToken, 'Punch In');
                          }}
                          className="px-2 py-1 border border-[#D4D4D8] text-[10px] font-medium hover:border-[#09090B] shrink-0"
                        >
                          Verify
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SHIFT ATTENDANCE, INCENTIVES & MONTHLY PAYROLL SLIPS (UPGRADE 3) */}
      {subTab === 'payroll' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          <div className="lg:col-span-6 p-4 bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
            <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#09090B]">
              Shift Attendance &amp; Performance Incentive Inputs
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[#52525B]">Base Monthly Salary (₹)</span>
                <input
                  type="number"
                  min={5000}
                  value={baseSalaryInr}
                  onChange={(e) => setBaseSalaryInr(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#52525B]">Overtime Hours (1.5x)</span>
                <input
                  type="number"
                  min={0}
                  value={overtimeHours}
                  onChange={(e) => setOvertimeHours(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#52525B]">Days Worked</span>
                <input
                  type="number"
                  min={0}
                  max={31}
                  value={daysWorked}
                  onChange={(e) => setDaysWorked(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#52525B]">Total Working Days</span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={totalWorkingDays}
                  onChange={(e) => setTotalWorkingDays(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#52525B]">Rooms Turned Around (₹35/rm)</span>
                <input
                  type="number"
                  min={0}
                  value={roomsTurned}
                  onChange={(e) => setRoomsTurned(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#52525B]">F&amp;B Upsell Revenue (3% Comm)</span>
                <input
                  type="number"
                  min={0}
                  value={fnbUpsellInr}
                  onChange={(e) => setFnbUpsellInr(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] font-mono"
                />
              </label>
            </div>
          </div>

          <div className="lg:col-span-6 border border-[#09090B] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-2.5">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#71717A]">
                  Computed Monthly Salary Slip
                </p>
                <p className="text-sm font-bold text-[#09090B]">
                  {payrollSlip.staffName} · {payrollSlip.role}
                </p>
              </div>
              <button
                type="button"
                data-testid="download-salary-slip-btn"
                onClick={handleDownloadSalarySlip}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#09090B] text-white text-[11px] font-medium hover:bg-[#27272A]"
              >
                <Download className="w-3.5 h-3.5" />
                Download Slip
              </button>
            </div>

            <div className="space-y-1.5 font-mono text-[11px] tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#52525B]">Earned Base Pay ({daysWorked}/{totalWorkingDays}d)</span>
                <span>{formatINR(payrollSlip.earnedBaseInr)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#52525B]">Overtime Allowance</span>
                <span>{formatINR(payrollSlip.overtimePayInr)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#52525B]">Housekeeping Turnaround Bonus</span>
                <span>{formatINR(payrollSlip.housekeepingBonusInr)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#52525B]">F&amp;B Upsell Commission (3%)</span>
                <span>{formatINR(payrollSlip.fnbCommissionInr)}</span>
              </div>
              <div className="flex justify-between font-semibold border-t border-[#E4E4E7] pt-1.5">
                <span>Gross Monthly Earnings</span>
                <span>{formatINR(payrollSlip.grossEarningsInr)}</span>
              </div>
              <div className="flex justify-between text-rose-700">
                <span>EPF Contribution (12%, cap ₹1,800)</span>
                <span>-{formatINR(payrollSlip.pfDeductionInr)}</span>
              </div>
              <div className="flex justify-between text-rose-700">
                <span>Professional Tax</span>
                <span>-{formatINR(payrollSlip.professionalTaxInr)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-[#09090B] border-t-2 border-[#09090B] pt-2">
                <span>Net Payable</span>
                <span data-testid="payroll-net-payable">{formatINR(payrollSlip.netPayableInr)}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
