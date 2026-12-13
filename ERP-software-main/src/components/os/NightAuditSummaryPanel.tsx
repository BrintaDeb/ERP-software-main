import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  BedDouble,
  CheckCircle2,
  Clock,
  Download,
  Moon,
  ReceiptIndianRupee,
  UtensilsCrossed,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import { useSecurityStore } from '../../store/useSecurityStore';
import { advanceBusinessDate, formatINR } from '../../utils/hotelLogic';
import { buildDailyNightAuditSummary } from '../../utils/nightAuditEngine';
import {
  evaluateScheduledNightAuditRun,
  NightAuditScheduleConfig,
  normalizeScheduleTime24h,
} from '../../utils/multiPropAuditScheduler';
import {
  BILLING_TAP_SPRING,
  SettlementReceiptBanner,
  SpringCurrencyCounter,
} from '../ui/SpringCurrencyCounter';

interface NightAuditSummaryPanelProps {
  /** Indicates whether this shared tab is opened inside PMS or Finance for contextual copy */
  contextModule: 'pms' | 'finance';
  /** Optional callback to notify parent modules after a closeout completes */
  onAuditCompleted?: (message: string) => void;
}

/**
 * Shared, plain-English Night Audit Summary Tab mounted in BOTH Front Office PMS
 * and Finance modules. Automatically aggregates daily room revenues, POS sales,
 * banquet totals, and Indian GST splits (5%/12%/18% & CGST/SGST) for 1-click day closeout.
 */
export function NightAuditSummaryPanel({
  contextModule,
  onAuditCompleted,
}: NightAuditSummaryPanelProps) {
  const { state, activeOperator, runNightAudit } = useAurestaStore();
  const { activeHotel, session, getAuthHeaders } = useSecurityStore();
  const hotelId = activeHotel?.id || state.propertyConfig.propertyId || 'saas-t-101';
  const prop = state.propertyConfig;

  const [autoSettleOpenKots, setAutoSettleOpenKots] = useState(true);
  const [detailTab, setDetailTab] = useState<'rooms' | 'pos' | 'taxes'>('rooms');
  const [auditorName, setAuditorName] = useState(
    `${activeOperator.fullName} · ${activeOperator.role}`
  );
  const [auditNotes, setAuditNotes] = useState('');
  const [lastClosedSummary, setLastClosedSummary] = useState<{
    closedDate: string;
    nextDate: string;
    totalRevenue: number;
    details: string;
  } | null>(null);
  const [scheduleCfg, setScheduleCfg] = useState<NightAuditScheduleConfig>({
    enabled: true,
    scheduledTime24h: '23:55',
    autoSettleZeroBalanceKots: true,
    notifyOwnerWhatsApp: false,
    lastAutoCheckAtIso: null,
  });
  const [scheduleSavedMsg, setScheduleSavedMsg] = useState('');

  useEffect(() => {
    if (!session?.hotelToken) return;
    let cancelled = false;
    void fetch(`/api/night-audit/schedule?hotelId=${encodeURIComponent(hotelId)}`, {
      cache: 'no-store',
      headers: getAuthHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { schedule?: NightAuditScheduleConfig } | null) => {
        if (!cancelled && data?.schedule) {
          setScheduleCfg(data.schedule);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [hotelId, session?.hotelToken, getAuthHeaders]);

  const scheduleEval = useMemo(
    () => evaluateScheduledNightAuditRun(state, scheduleCfg),
    [state, scheduleCfg]
  );

  const handleSaveSchedule = async (override?: Partial<NightAuditScheduleConfig>) => {
    const nextCfg: NightAuditScheduleConfig = {
      ...scheduleCfg,
      ...override,
      scheduledTime24h: normalizeScheduleTime24h(
        override?.scheduledTime24h ?? scheduleCfg.scheduledTime24h
      ),
      lastAutoCheckAtIso: override?.lastAutoCheckAtIso ?? new Date().toISOString(),
    };
    setScheduleCfg(nextCfg);
    if (!session?.hotelToken) {
      setScheduleSavedMsg(
        `Pre-flight run (${scheduleEval.status}) · Watchdog armed for ${nextCfg.scheduledTime24h}.`
      );
      return;
    }
    try {
      const resp = await fetch('/api/night-audit/schedule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ hotelId, ...nextCfg }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { schedule?: NightAuditScheduleConfig };
        if (data.schedule) setScheduleCfg(data.schedule);
        setScheduleSavedMsg(
          `Saved midnight schedule (${nextCfg.scheduledTime24h}) · ${scheduleEval.status}`
        );
      }
    } catch {
      setScheduleSavedMsg(`Updated locally for ${nextCfg.scheduledTime24h}.`);
    }
  };

  const summary = useMemo(
    () => buildDailyNightAuditSummary(state, autoSettleOpenKots),
    [state, autoSettleOpenKots]
  );

  const nextBusinessDate = useMemo(
    () => advanceBusinessDate(state.businessDate, 1),
    [state.businessDate]
  );

  const handleCloseDay = () => {
    const prevDate = state.businessDate;
    const snap = runNightAudit(auditorName, auditNotes, { autoSettleOpenKots });
    const nextDate = advanceBusinessDate(prevDate, 1);
    const detailLine = `${snap.occupiedRooms} rooms billed · ${
      snap.posTicketsClosed ?? 0
    } open POS bills closed · GST ${formatINR(snap.totalGstCollected)} · Date rolled to ${nextDate}`;

    setLastClosedSummary({
      closedDate: snap.businessDate,
      nextDate,
      totalRevenue: snap.totalRevenue,
      details: detailLine,
    });
    setAuditNotes('');
    onAuditCompleted?.(
      `Night Audit completed for ${snap.businessDate}: Closed ${formatINR(
        snap.totalRevenue
      )} total revenue & rolled Business Date to ${nextDate}.`
    );
  };

  const handleExportAuditCsv = () => {
    const headers = [
      'Business Date',
      'Executed At',
      'Auditor',
      'Occupied Rooms',
      'Occupancy %',
      'ADR (INR)',
      'RevPAR (INR)',
      'Room Base (INR)',
      'POS Sales (INR)',
      'Banquet (INR)',
      'Total GST (INR)',
      'CGST (INR)',
      'SGST (INR)',
      'Grand Revenue (INR)',
      'Notes',
    ];
    const rows = state.nightAudits.map((snap) => [
      snap.businessDate,
      snap.executedAt,
      snap.executedBy,
      snap.occupiedRooms,
      snap.occupancyPct,
      snap.adr,
      snap.revpar,
      snap.roomTariffPosted,
      snap.fnbRevenue,
      snap.banquetRevenue,
      snap.totalGstCollected,
      snap.cgstTotal ?? Math.floor(snap.totalGstCollected / 2),
      snap.sgstTotal ?? snap.totalGstCollected - Math.floor(snap.totalGstCollected / 2),
      snap.totalRevenue,
      `"${(snap.notes || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeHotel = prop.hotelName.replace(/[^A-Za-z0-9]+/g, '_');
    link.download = `${safeHotel}_NightAudit_Summary_${state.businessDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div data-testid={`night-audit-summary-${contextModule}`} className="space-y-6">
      {/* Spring Receipt Banner after closing the day */}
      <SettlementReceiptBanner
        visible={lastClosedSummary !== null}
        testId="night-audit-receipt-banner"
        title={
          lastClosedSummary
            ? `Day Closed Successfully · ${lastClosedSummary.closedDate}`
            : ''
        }
        reference={lastClosedSummary ? `Next Day: ${lastClosedSummary.nextDate}` : undefined}
        subtitle={lastClosedSummary?.details ?? ''}
        amount={lastClosedSummary?.totalRevenue ?? 0}
        onDismiss={() => setLastClosedSummary(null)}
      />

      {/* Compact Night Audit Closeout Bar */}
      <div className="erp-panel px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <Moon className="w-4 h-4 text-[#09090B] shrink-0" />
          <h3 className="text-sm font-semibold text-[#09090B]">Daily Closeout Summary</h3>
          <span
            data-testid="night-audit-active-date"
            className="font-mono text-[#52525B] tabular-nums"
          >
            {state.businessDate} → {nextBusinessDate}
          </span>
        </div>
        <button
          type="button"
          onClick={handleExportAuditCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-[#D4D4D8] text-[#09090B] hover:border-[#09090B] text-xs font-medium transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
      </div>

      {/* 4 Clear Hero KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E4E4E7] p-4 space-y-1">
          <p className="text-[11px] text-[#52525B] flex items-center justify-between">
            <span>Today&rsquo;s Room Revenue</span>
            <BedDouble className="w-3.5 h-3.5 text-[#09090B]" />
          </p>
          <p className="font-serif text-2xl sm:text-3xl text-[#09090B] tabular-nums">
            <SpringCurrencyCounter
              value={summary.roomGrossTotal}
              testId="na-room-revenue-total"
            />
          </p>
          <p className="text-[11px] text-[#71717A] tabular-nums">
            {summary.occupiedCount} of {summary.totalRooms} rooms ({summary.occupancyPct}%) · Base{' '}
            {formatINR(summary.roomBaseTotal)}
          </p>
        </div>

        <div className="bg-white border border-[#E4E4E7] p-4 space-y-1">
          <p className="text-[11px] text-[#52525B] flex items-center justify-between">
            <span>POS &amp; Restaurant Sales</span>
            <UtensilsCrossed className="w-3.5 h-3.5 text-[#09090B]" />
          </p>
          <p className="font-serif text-2xl sm:text-3xl text-[#09090B] tabular-nums">
            <SpringCurrencyCounter
              value={summary.posGrossTotal}
              testId="na-pos-sales-total"
            />
          </p>
          <p className="text-[11px] text-[#71717A] tabular-nums">
            {summary.settledPosCount} paid · {summary.openPosCount} open bill
            {summary.openPosCount === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white border border-[#E4E4E7] p-4 space-y-1">
          <p className="text-[11px] text-[#52525B] flex items-center justify-between">
            <span>Auto-Calculated GST Tax</span>
            <ReceiptIndianRupee className="w-3.5 h-3.5 text-emerald-700" />
          </p>
          <p className="font-serif text-2xl sm:text-3xl text-emerald-800 tabular-nums">
            <SpringCurrencyCounter
              value={summary.grandTotalGst}
              testId="na-tax-total"
            />
          </p>
          <p className="text-[11px] text-[#71717A] tabular-nums">
            CGST {formatINR(summary.taxes.cgstHalf)} + SGST {formatINR(summary.taxes.sgstHalf)}
          </p>
        </div>

        <div className="bg-white border border-[#09090B]/45 p-4 space-y-1">
          <p className="text-[11px] text-[#09090B] font-medium">
            Total Day Closeout (All Depts)
          </p>
          <p className="font-serif text-2xl sm:text-3xl text-gold-gradient tabular-nums">
            <SpringCurrencyCounter
              value={summary.grandTotalCloseout}
              showDelta
              testId="na-grand-closeout-total"
            />
          </p>
          <p className="text-[11px] text-[#52525B] tabular-nums">
            Avg Room {formatINR(summary.adr)} · RevPAR {formatINR(summary.revpar)}
          </p>
        </div>
      </div>

      {/* Main Two-Column Closeout Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: 4-Step Guided Closeout & Detailed Line Inspector */}
        <div className="lg:col-span-7 space-y-5">
          {/* Guided Checklist Card */}
          <div className="bg-white border border-[#D4D4D8] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-3">
              <div>
                <h4 className="font-serif text-xl text-[#09090B]">
                  Simple 4-Step Night Closing Checklist
                </h4>
                <p className="text-xs text-[#52525B] mt-0.5">
                  Everything is calculated automatically — just review and click Close Day below.
                </p>
              </div>
              <span className="font-mono text-xs text-[#09090B] tabular-nums">
                {state.businessDate} → {nextBusinessDate}
              </span>
            </div>

            <div className="space-y-2.5 text-xs">
              {summary.checklist.map((step) => (
                <div
                  key={step.id}
                  className="p-3.5 bg-[#FAFAFA] border border-[#E4E4E7] flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`w-6 h-6 shrink-0 flex items-center justify-center font-mono text-[11px] font-semibold border ${
                        step.status === 'ready'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-amber-50 border-amber-300 text-amber-900'
                      }`}
                    >
                      {step.stepNumber}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[#09090B] font-medium flex items-center gap-2">
                        <span>{step.title}</span>
                      </p>
                      <p className="text-[#52525B] mt-0.5 leading-relaxed">
                        {step.plainSummary}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 font-mono text-[11px] whitespace-nowrap ${
                      step.status === 'ready' ? 'text-emerald-800' : 'text-amber-900'
                    }`}
                  >
                    {step.status === 'ready' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5" />
                    )}
                    {step.badgeText}
                  </span>
                </div>
              ))}
            </div>

            {/* Automated Midnight Scheduler & Pre-Flight Watchdog (#8) */}
            <div
              data-testid="night-audit-scheduler-card"
              className="p-3.5 rounded bg-[#FAFAFA] border border-[#D4D4D8] space-y-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#09090B]">
                  <Clock className="w-3.5 h-3.5 text-[#09090B]" />
                  Automated Midnight Watchdog &amp; Scheduler
                </span>
                <span
                  data-testid="night-audit-scheduler-status"
                  className={`px-2 py-0.5 font-mono text-[10px] font-semibold border ${
                    scheduleEval.status === 'On Track'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : scheduleEval.status === 'Due Now'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {scheduleEval.status} · Readiness {scheduleEval.readiness.readinessScore}%
                </span>
              </div>
              <p className="text-[11px] text-[#52525B]">{scheduleEval.headline}</p>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-[#09090B]">
                  <input
                    type="checkbox"
                    checked={scheduleCfg.enabled}
                    onChange={(e) => void handleSaveSchedule({ enabled: e.target.checked })}
                    className="accent-[#09090B] w-3.5 h-3.5"
                  />
                  Enable Nightly Pre-Check
                </label>
                <div className="inline-flex items-center gap-1.5">
                  <span className="text-[11px] text-[#52525B]">Run at:</span>
                  <input
                    type="time"
                    value={scheduleCfg.scheduledTime24h}
                    onChange={(e) =>
                      setScheduleCfg((prev) => ({
                        ...prev,
                        scheduledTime24h: e.target.value,
                      }))
                    }
                    className="px-2 py-1 bg-white border border-[#D4D4D8] font-mono text-[11px]"
                  />
                </div>
                <button
                  type="button"
                  data-testid="night-audit-save-schedule-btn"
                  onClick={() => void handleSaveSchedule()}
                  className="px-2.5 py-1 bg-[#09090B] text-white text-[10px] font-semibold uppercase tracking-wider"
                >
                  Run Pre-Audit &amp; Save
                </button>
              </div>
              {scheduleSavedMsg && (
                <p className="text-[10px] font-mono text-emerald-800">{scheduleSavedMsg}</p>
              )}
            </div>

            {/* Auto-Settle Open POS Bills Option */}
            <label className="flex items-start gap-3 p-3.5 rounded bg-[#FAFAFA] border border-[#D4D4D8] cursor-pointer text-xs">
              <input
                type="checkbox"
                data-testid="night-audit-auto-pos-toggle"
                checked={autoSettleOpenKots}
                onChange={(e) => setAutoSettleOpenKots(e.target.checked)}
                className="mt-0.5 accent-[#09090B] w-4 h-4 shrink-0"
              />
              <div>
                <p className="text-[#09090B] font-medium">
                  Automatically close open restaurant &amp; room-service bills ({summary.openPosCount}{' '}
                  open · {formatINR(summary.openPosGrossTotal)})
                </p>
                <p className="text-[#52525B] mt-0.5">
                  Room-service bills are automatically added to the guest&rsquo;s room folio.
                  Unpaid dining table bills close straight into today&rsquo;s POS sales ledger.
                </p>
              </div>
            </label>

            {/* Auditor Sign-off & Primary Action Button */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
              <div>
                <label
                  htmlFor={`na-auditor-${contextModule}`}
                  className="block text-[#52525B] mb-1"
                >
                  Who is closing today? (Duty Manager)
                </label>
                <input
                  id={`na-auditor-${contextModule}`}
                  type="text"
                  value={auditorName}
                  onChange={(e) => setAuditorName(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                />
              </div>
              <div>
                <label
                  htmlFor={`na-notes-${contextModule}`}
                  className="block text-[#52525B] mb-1"
                >
                  Short Note for Morning Staff (Optional)
                </label>
                <input
                  id={`na-notes-${contextModule}`}
                  type="text"
                  placeholder="e.g. All rooms & cash checked, ready for morning shift"
                  value={auditNotes}
                  onChange={(e) => setAuditNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] focus:outline-none focus:border-[#09090B]"
                />
              </div>
            </div>

            <motion.button
              type="button"
              data-testid="run-night-audit-btn"
              whileTap={BILLING_TAP_SPRING}
              onClick={handleCloseDay}
              className="btn-luxury-gold w-full py-3.5 text-xs font-semibold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2"
            >
              <Moon className="w-4 h-4" />
              Close Today ({state.businessDate}) &amp; Start {nextBusinessDate}
            </motion.button>
          </div>

          {/* Transparent Live Breakdown Tabs: Rooms | POS Sales | GST Taxes */}
          <div className="bg-white border border-[#E4E4E7] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3">
              <h4 className="font-serif text-lg text-[#09090B]">
                Exact Breakdown of Today&rsquo;s Numbers
              </h4>
              <div className="flex items-center gap-1 bg-[#FAFAFA] p-1 border border-[#E4E4E7] text-xs">
                <button
                  type="button"
                  data-testid="na-detail-tab-rooms"
                  onClick={() => setDetailTab('rooms')}
                  className={`px-3 py-1.5 transition-colors whitespace-nowrap ${
                    detailTab === 'rooms'
                      ? 'bg-[#09090B] text-white font-semibold'
                      : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  Rooms ({summary.roomLines.length})
                </button>
                <button
                  type="button"
                  data-testid="na-detail-tab-pos"
                  onClick={() => setDetailTab('pos')}
                  className={`px-3 py-1.5 transition-colors whitespace-nowrap ${
                    detailTab === 'pos'
                      ? 'bg-[#09090B] text-white font-semibold'
                      : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  POS Bills ({summary.posLines.length})
                </button>
                <button
                  type="button"
                  data-testid="na-detail-tab-taxes"
                  onClick={() => setDetailTab('taxes')}
                  className={`px-3 py-1.5 transition-colors whitespace-nowrap ${
                    detailTab === 'taxes'
                      ? 'bg-[#09090B] text-white font-semibold'
                      : 'text-[#52525B] hover:text-[#09090B]'
                  }`}
                >
                  GST Taxes
                </button>
              </div>
            </div>

            {detailTab === 'rooms' && (
              <div className="overflow-x-auto">
                {summary.roomLines.length === 0 ? (
                  <p className="text-xs text-[#52525B] py-6 text-center">
                    No rooms are currently occupied for {state.businessDate}.
                  </p>
                ) : (
                  <table className="w-full text-xs text-left tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E4E4E7] text-[#52525B]">
                        <th className="py-2 pr-3 font-medium">Room &amp; Guest</th>
                        <th className="py-2 px-2 font-medium">Plan</th>
                        <th className="py-2 px-2 text-right font-medium">Night Rent</th>
                        <th className="py-2 px-2 text-right font-medium">GST Tax</th>
                        <th className="py-2 pl-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]">
                      {summary.roomLines.map((line) => (
                        <tr key={line.roomNumber}>
                          <td className="py-2.5 pr-3">
                            <span className="font-mono text-[#09090B] font-semibold">
                              Rm {line.roomNumber}
                            </span>
                            <span className="text-[#71717A] mx-1.5">·</span>
                            <span className="text-[#09090B]">{line.guestName}</span>
                          </td>
                          <td className="py-2.5 px-2 text-[#52525B]">{line.mealPlan}</td>
                          <td className="py-2.5 px-2 text-right font-mono text-[#09090B]">
                            {formatINR(line.nightlyRate)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-[#52525B]">
                            {line.gstRate}% ({formatINR(line.gstAmount)})
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono font-semibold text-[#09090B]">
                            {formatINR(line.totalWithGst)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {detailTab === 'pos' && (
              <div className="overflow-x-auto">
                {summary.posLines.length === 0 ? (
                  <p className="text-xs text-[#52525B] py-6 text-center">
                    No restaurant or room-service bills recorded yet today.
                  </p>
                ) : (
                  <table className="w-full text-xs text-left tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E4E4E7] text-[#52525B]">
                        <th className="py-2 pr-3 font-medium">Bill &amp; Location</th>
                        <th className="py-2 px-2 font-medium">Status</th>
                        <th className="py-2 px-2 text-right font-medium">Food Subtotal</th>
                        <th className="py-2 px-2 text-right font-medium">5% GST</th>
                        <th className="py-2 pl-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]">
                      {summary.posLines.map((line) => (
                        <tr key={line.kotId}>
                          <td className="py-2.5 pr-3">
                            <span className="font-mono text-[#09090B] font-semibold">
                              {line.kotNumber}
                            </span>
                            <span className="text-[#71717A] mx-1.5">·</span>
                            <span className="text-[#09090B]">{line.targetLabel}</span>
                          </td>
                          <td className="py-2.5 px-2">
                            <span
                              className={
                                line.settled
                                  ? 'text-emerald-700'
                                  : autoSettleOpenKots
                                  ? 'text-amber-900'
                                  : 'text-[#71717A]'
                              }
                            >
                              {line.settled
                                ? `Paid (${line.settlementMethod || 'Settled'})`
                                : autoSettleOpenKots
                                ? line.targetType === 'room'
                                  ? 'Auto-Post to Room'
                                  : 'Auto-Close POS'
                                : 'Carry Forward'}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-[#09090B]">
                            {formatINR(line.subtotal)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-[#52525B]">
                            {formatINR(line.gstAmount)}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono font-semibold text-[#09090B]">
                            {formatINR(line.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {detailTab === 'taxes' && (
              <div className="space-y-3 text-xs tabular-nums">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 bg-[#FAFAFA] border border-[#E4E4E7]">
                    <p className="text-[#52525B]">5% Food &amp; Dining GST</p>
                    <p className="font-mono text-lg text-[#09090B] mt-1">
                      {formatINR(summary.taxes.slab5Gst)}
                    </p>
                    <p className="text-[11px] text-[#71717A]">
                      On {formatINR(summary.taxes.slab5Base)} food sales
                    </p>
                  </div>
                  <div className="p-3.5 bg-[#FAFAFA] border border-[#E4E4E7]">
                    <p className="text-[#52525B]">12% Standard Room GST</p>
                    <p className="font-mono text-lg text-[#09090B] mt-1">
                      {formatINR(summary.taxes.slab12Gst)}
                    </p>
                    <p className="text-[11px] text-[#71717A]">
                      On {formatINR(summary.taxes.slab12Base)} room/banquet
                    </p>
                  </div>
                  <div className="p-3.5 bg-[#FAFAFA] border border-[#E4E4E7]">
                    <p className="text-[#52525B]">18% Luxury Suite GST</p>
                    <p className="font-mono text-lg text-[#09090B] mt-1">
                      {formatINR(summary.taxes.slab18Gst)}
                    </p>
                    <p className="text-[11px] text-[#71717A]">
                      On {formatINR(summary.taxes.slab18Base)} luxury rooms
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-[#FAFAFA] border border-emerald-300 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-emerald-800 font-medium">
                      Automatic Central + State GST Split ({prop.state})
                    </p>
                    <p className="text-[#52525B] text-[11px] mt-0.5">
                      Taxable Revenue: {formatINR(summary.taxes.totalTaxableBase)} · GSTIN:{' '}
                      {prop.gstin}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 font-mono">
                    <div>
                      <span className="block text-[10px] text-[#71717A]">CGST (50%)</span>
                      <span className="text-sm text-[#09090B]">
                        {formatINR(summary.taxes.cgstHalf)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-[#71717A]">SGST (50%)</span>
                      <span className="text-sm text-[#09090B]">
                        {formatINR(summary.taxes.sgstHalf)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-emerald-800">Total GST</span>
                      <span className="text-sm font-semibold text-emerald-800">
                        {formatINR(summary.taxes.totalOutputGst)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right 5 Cols: Completed Night Audits Archive */}
        <div className="lg:col-span-5 bg-white border border-[#E4E4E7] p-5 sm:p-6 space-y-4">
          <div className="border-b border-[#E4E4E7] pb-3 flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B]">
                Saved Daily Closeout History
              </p>
              <h4 className="font-serif text-xl text-[#09090B] mt-0.5">
                Completed Night Audits ({state.nightAudits.length})
              </h4>
            </div>
          </div>

          {state.nightAudits.length === 0 ? (
            <p className="text-xs text-[#52525B] py-8 text-center bg-[#FAFAFA] border border-dashed border-[#E4E4E7]">
              No days closed yet. Run your first Night Audit on the left to save a permanent daily
              revenue &amp; tax report here.
            </p>
          ) : (
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {state.nightAudits.map((snap) => (
                <div
                  key={snap.id}
                  data-testid="completed-night-audit-card"
                  className="p-4 bg-[#FAFAFA] border border-[#D4D4D8] space-y-2.5 text-xs tabular-nums"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#09090B]">
                      {snap.businessDate}
                    </span>
                    <span className="text-[10px] text-[#71717A]">{snap.executedAt}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <div>
                      <span className="text-[10px] text-[#71717A] block">Rooms Posted</span>
                      <span className="font-mono text-[#09090B]">
                        {formatINR(snap.roomTariffPosted)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[#71717A] block">POS Sales</span>
                      <span className="font-mono text-[#09090B]">
                        {formatINR(snap.fnbRevenue)}
                      </span>
                    </div>
                    <div className="sm:text-right">
                      <span className="text-[10px] text-[#71717A] block">GST Collected</span>
                      <span className="font-mono text-emerald-700">
                        {formatINR(snap.totalGstCollected)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#E4E4E7] text-[11px]">
                    <span className="text-[#52525B]">
                      {snap.occupancyPct}% Full · ADR {formatINR(snap.adr)}
                    </span>
                    <span className="font-mono font-semibold text-[#09090B]">
                      Total {formatINR(snap.totalRevenue)}
                    </span>
                  </div>

                  <p className="text-[11px] text-[#52525B] leading-relaxed">
                    {snap.executedBy} — {snap.notes}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
