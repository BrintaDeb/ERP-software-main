import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import {
  buildExecutiveFlashReport,
  generateExecutiveFlashCsv,
} from '../../utils/erpIntelligenceEngine';
import { formatINR } from '../../utils/hotelLogic';

interface ExecutiveFlashReportModalProps {
  open: boolean;
  onClose: () => void;
}

export function ExecutiveFlashReportModal({
  open,
  onClose,
}: ExecutiveFlashReportModalProps) {
  const { state, kycVaultRecords } = useAurestaStore();
  const [exportedNote, setExportedNote] = useState(false);

  const report = useMemo(
    () => buildExecutiveFlashReport(state, kycVaultRecords),
    [state, kycVaultRecords]
  );

  if (!open) return null;

  const handleDownloadCsv = () => {
    const csv = generateExecutiveFlashCsv(
      report,
      state.propertyConfig.hotelName,
      state.propertyConfig.gstin
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `executive-flash-report-${report.businessDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExportedNote(true);
    window.setTimeout(() => setExportedNote(false), 3000);
  };

  return (
    <div
      data-testid="executive-flash-modal"
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Executive Daily Flash Report"
    >
      <div className="bg-white border border-[#D4D4D8] rounded-lg shadow-2xl w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <div className="px-5 py-3.5 border-b border-[#E4E4E7] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-[#09090B] text-white flex items-center justify-center">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#09090B]">
                Executive Daily Flash Report
              </h2>
              <p className="text-[11px] text-[#71717A] font-mono tabular-nums">
                {state.propertyConfig.hotelName} · GSTIN {state.propertyConfig.gstin} ·{' '}
                {report.businessDate}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {exportedNote && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 mr-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                CSV Downloaded
              </span>
            )}
            <button
              type="button"
              data-testid="flash-export-csv-btn"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white border border-[#D4D4D8] text-xs font-medium text-[#09090B] hover:border-[#09090B] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              data-testid="flash-close-btn"
              onClick={onClose}
              aria-label="Close Flash Report"
              className="p-1.5 rounded text-[#52525B] hover:bg-[#E4E4E7] hover:text-[#09090B] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Report Body */}
        <div className="p-4 overflow-y-auto space-y-3.5">
          {/* 4-Col Executive Performance KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#E4E4E7] rounded-md divide-y sm:divide-y-0 sm:divide-x divide-[#E4E4E7] overflow-hidden">
            <div className="p-3 bg-[#FAFAFA]">
              <div className="text-[11px] text-[#71717A] font-medium">Occupancy</div>
              <div className="mt-0.5 font-mono text-lg font-semibold text-[#09090B] tabular-nums">
                {report.occupancyPct}%
              </div>
              <div className="text-[10px] text-[#71717A] font-mono tabular-nums mt-0.5">
                {report.occupiedRooms} occ · {report.reservedRooms} res · {report.vacantCleanRooms} clean
              </div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-[#71717A] font-medium">ADR</div>
              <div className="mt-0.5 font-mono text-lg font-semibold text-[#09090B] tabular-nums">
                {formatINR(report.adr)}
              </div>
              <div className="text-[10px] text-[#71717A] mt-0.5">Average Daily Rate</div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-[#71717A] font-medium">RevPAR</div>
              <div className="mt-0.5 font-mono text-lg font-semibold text-[#09090B] tabular-nums">
                {formatINR(report.revpar)}
              </div>
              <div className="text-[10px] text-[#71717A] mt-0.5">Room Rev / Avail Room</div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-[#71717A] font-medium">TRevPAR</div>
              <div className="mt-0.5 font-mono text-lg font-semibold text-[#09090B] tabular-nums">
                {formatINR(report.trevpar)}
              </div>
              <div className="text-[10px] text-[#71717A] mt-0.5">Total Rev / Avail Room</div>
            </div>
          </div>

          {/* Departmental Revenue & GST Table */}
          <div className="border border-[#E4E4E7] rounded-md overflow-x-auto">
            <div className="px-4 py-2 bg-[#FAFAFA] border-b border-[#E4E4E7] flex items-center justify-between gap-2 min-w-[480px]">
              <h3 className="text-xs font-semibold text-[#09090B]">
                Departmental Revenue, GST &amp; Operating Surplus
              </h3>
              <span className="text-[11px] font-mono text-[#71717A] tabular-nums">
                INR (₹)
              </span>
            </div>
            <table className="w-full min-w-[480px] text-xs">
              <thead>
                <tr className="border-b border-[#E4E4E7] text-[11px] text-[#71717A] bg-white">
                  <th className="text-left font-medium px-4 py-1.5">Revenue Department</th>
                  <th className="text-right font-medium px-4 py-1.5">Net Taxable</th>
                  <th className="text-right font-medium px-4 py-1.5">GST Collected</th>
                  <th className="text-right font-medium px-4 py-1.5">Gross Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F4F5] font-mono tabular-nums">
                <tr>
                  <td className="px-4 py-1.5 font-sans text-[#09090B] font-medium">
                    Room Tariff &amp; Accommodations
                  </td>
                  <td className="px-4 py-1.5 text-right text-[#52525B]">
                    {formatINR(report.roomBase)}
                  </td>
                  <td className="px-4 py-1.5 text-right text-[#52525B]">
                    {formatINR(report.roomGst)}
                  </td>
                  <td className="px-4 py-1.5 text-right text-[#09090B] font-semibold">
                    {formatINR(report.roomTotal)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-1.5 font-sans text-[#09090B] font-medium">
                    Restaurant POS &amp; In-Room Dining
                  </td>
                  <td className="px-4 py-1.5 text-right text-[#52525B]">
                    {formatINR(report.fnbBase)}
                  </td>
                  <td className="px-4 py-1.5 text-right text-[#52525B]">
                    {formatINR(report.fnbGst)}
                  </td>
                  <td className="px-4 py-1.5 text-right text-[#09090B] font-semibold">
                    {formatINR(report.fnbTotal)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-1.5 font-sans text-[#09090B] font-medium">
                    Banquet Hall &amp; Events
                  </td>
                  <td className="px-4 py-1.5 text-right text-[#52525B]">
                    {formatINR(report.banquetBase)}
                  </td>
                  <td className="px-4 py-1.5 text-right text-[#52525B]">
                    {formatINR(report.banquetGst)}
                  </td>
                  <td className="px-4 py-1.5 text-right text-[#09090B] font-semibold">
                    {formatINR(report.banquetTotal)}
                  </td>
                </tr>
                <tr className="bg-[#FAFAFA] font-semibold">
                  <td className="px-4 py-2 font-sans text-[#09090B]">
                    Total Gross Operating Revenue
                  </td>
                  <td className="px-4 py-2 text-right text-[#09090B]">
                    {formatINR(report.totalGrossRevenue - report.totalGstLiability)}
                  </td>
                  <td className="px-4 py-2 text-right text-[#09090B]">
                    {formatINR(report.totalGstLiability)}
                  </td>
                  <td className="px-4 py-2 text-right text-[#09090B]">
                    {formatINR(report.totalGrossRevenue)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-1.5 font-sans text-[#52525B]">
                    Less: Posted Operating Expenses (AP / Utilities / Ops)
                  </td>
                  <td colSpan={2} />
                  <td className="px-4 py-1.5 text-right text-rose-700">
                    -{formatINR(report.totalExpenses)}
                  </td>
                </tr>
                <tr className="bg-[#09090B] text-white font-semibold">
                  <td className="px-4 py-2 font-sans">Net Operating Surplus</td>
                  <td colSpan={2} />
                  <td className="px-4 py-2 text-right">
                    {formatINR(report.netOperatingSurplus)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Receivables & Compliance Two-Column Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-[#E4E4E7] rounded-md p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-[#09090B] border-b border-[#E4E4E7] pb-2">
                Receivables &amp; Folio Settlement Health
              </h3>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#52525B]">In-House Folio Gross</span>
                  <span className="font-mono font-medium text-[#09090B] tabular-nums">
                    {formatINR(report.inHouseFolioGross)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#52525B]">Advances Received</span>
                  <span className="font-mono font-medium text-emerald-700 tabular-nums">
                    {formatINR(report.inHouseAdvances)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#52525B]">In-House Pending Balance</span>
                  <span className="font-mono font-semibold text-[#09090B] tabular-nums">
                    {formatINR(report.inHousePendingBalance)}
                  </span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-[#F4F4F5]">
                  <span className="text-[#52525B]">
                    Corporate AR Outstanding ({report.corporateAccountsActive} active)
                  </span>
                  <span className="font-mono font-semibold text-[#09090B] tabular-nums">
                    {formatINR(report.corporateArOutstanding)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#52525B]">Tax Invoices / POS Bills Settled</span>
                  <span className="font-mono text-[#09090B] tabular-nums">
                    {report.invoicesIssuedCount} / {report.settledPosOrdersCount}
                  </span>
                </div>
              </div>
            </div>

            <div className="border border-[#E4E4E7] rounded-md p-4 space-y-2.5">
              <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-2">
                <h3 className="text-xs font-semibold text-[#09090B]">
                  KYC Compliance &amp; Operations
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  AES-256-GCM
                </span>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#52525B]">Active Guest ID Compliance</span>
                  <span className="font-mono font-semibold text-[#09090B] tabular-nums">
                    {report.kycCompliancePct}% ({report.kycVerifiedGuests}/{report.kycTotalActiveGuests})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#52525B]">Encrypted KYC Vault Records</span>
                  <span className="font-mono text-[#09090B] tabular-nums">
                    {report.kycVaultSealedCount} sealed
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#52525B]">FRRO Form-C (International)</span>
                  <span className="font-mono text-[#09090B] tabular-nums">
                    {report.frroFiledCount} filed · {report.frroPendingCount} pending
                  </span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-[#F4F4F5]">
                  <span className="text-[#52525B]">Open Engineering / Low-Stock SKUs</span>
                  <span className="font-mono text-[#09090B] tabular-nums">
                    {report.openMaintenanceCount} / {report.lowStockCount}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#52525B]">Active QR Concierge Requests</span>
                  <span className="font-mono text-[#09090B] tabular-nums">
                    {report.activeConciergeCount}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 7-Day Forward Pickup Table */}
          <div className="border border-[#E4E4E7] rounded-md overflow-x-auto">
            <div className="px-4 py-2 bg-[#FAFAFA] border-b border-[#E4E4E7] text-xs font-semibold text-[#09090B] min-w-[560px]">
              7-Day Occupancy &amp; Room Revenue Pickup Forecast
            </div>
            <div className="grid grid-cols-7 min-w-[560px] divide-x divide-[#E4E4E7] text-center">
              {report.sevenDayForecast.map((day) => (
                <div
                  key={day.date}
                  className={`p-2.5 ${day.isToday ? 'bg-[#F4F4F5]' : 'bg-white'}`}
                >
                  <div className="text-[10px] font-semibold text-[#09090B]">
                    {day.dayShort} {day.dayNum}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-[#09090B] tabular-nums">
                    {day.occupancyPct}%
                  </div>
                  <div className="text-[10px] font-mono text-[#52525B] tabular-nums mt-0.5">
                    {formatINR(day.projectedRoomRevenue)}
                  </div>
                  <div className="text-[9px] font-mono text-[#71717A] tabular-nums mt-0.5">
                    +{day.arrivalsCount} / -{day.departuresCount}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
