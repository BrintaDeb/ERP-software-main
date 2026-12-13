import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileCheck2,
  Moon,
  PlusCircle,
  ReceiptIndianRupee,
  Wallet,
} from 'lucide-react';
import {
  CashierShiftRecord,
  LedgerEntry,
  LedgerEntryType,
  PaymentMethod,
} from '../../types/hotel';
import { useAurestaStore } from '../../store/useAurestaStore';
import {
  calculateGstLiabilitySummary,
  computeCashierShiftSummary,
  formatINR,
  generateLedgerCsv,
} from '../../utils/hotelLogic';
import {
  computeSacGstSummary,
  generateGstr1SacCsv,
} from '../../utils/whiteLabelEngine';
import {
  buildEinvoiceIrnPayload,
  computeCorporateAgingReport,
  EinvoiceIrnResult,
  generateTallyPrimeXml,
} from '../../utils/enterpriseUpgradeEngine';
import { QrCodeSvg } from '../ui/QrCodeSvg';
import { NightAuditSummaryPanel } from './NightAuditSummaryPanel';
import { GstEInvoiceTallyPanel } from './GstEInvoiceTallyPanel';

const LEDGER_CATEGORIES: LedgerEntry['category'][] = [
  'Room Revenue',
  'F&B POS',
  'Banquet',
  'Procurement / AP',
  'Payroll',
  'Utilities',
  'Maintenance',
  'Marketing / OTA',
];

export function NightAuditFinance() {
  const { state, activeOperator, addLedgerEntry, closeCashierShift } = useAurestaStore();
  const prop = state.propertyConfig;

  const [tab, setTab] = useState<'audit' | 'cashier' | 'ledger' | 'gst' | 'ar'>('audit');
  const [auditSuccess, setAuditSuccess] = useState<string | null>(null);
  const [activeIrn, setActiveIrn] = useState<{ invoiceNo: string; data: EinvoiceIrnResult } | null>(
    null
  );

  // Cashier Shift Handover Form
  const [shiftName, setShiftName] = useState<CashierShiftRecord['shiftName']>('Morning Shift');
  const [cashierName, setCashierName] = useState(activeOperator.fullName);
  const [countedCashInput, setCountedCashInput] = useState('');
  const [shiftNotes, setShiftNotes] = useState('');

  // New Voucher Form
  const [vType, setVType] = useState<LedgerEntryType>('Expense');
  const [vCategory, setVCategory] = useState<LedgerEntry['category']>('Utilities');
  const [vDesc, setVDesc] = useState('');
  const [vMode, setVMode] = useState<PaymentMethod>('Bank Transfer');
  const [vBase, setVBase] = useState('');
  const [vGstRate, setVGstRate] = useState(18);
  const [ledgerFilter, setLedgerFilter] = useState<'All' | LedgerEntryType>('All');

  const financeTotals = useMemo(() => {
    const income = state.ledgerEntries
      .filter((e) => e.type === 'Income')
      .reduce((s, e) => s + e.totalAmount, 0);
    const expense = state.ledgerEntries
      .filter((e) => e.type === 'Expense')
      .reduce((s, e) => s + e.totalAmount, 0);
    return { income, expense, net: income - expense };
  }, [state.ledgerEntries]);

  const gstSummary = useMemo(
    () => calculateGstLiabilitySummary(state.ledgerEntries),
    [state.ledgerEntries]
  );

  const sacGstRows = useMemo(
    () => computeSacGstSummary(state.ledgerEntries, prop),
    [state.ledgerEntries, prop]
  );

  const arAging = useMemo(
    () => computeCorporateAgingReport(state.corporateAccounts, state.issuedInvoices),
    [state.corporateAccounts, state.issuedInvoices]
  );

  const handleExportGstr1SacCsv = () => {
    const csv = generateGstr1SacCsv(sacGstRows, prop);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gstr1-sac-summary-${prop.invoicePrefix.toLowerCase()}-${state.businessDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setAuditSuccess('Exported GSTR-1 SAC-wise summary CSV for statutory filing.');
  };

  const handleExportTallyXml = () => {
    const xml = generateTallyPrimeXml(state.ledgerEntries, prop);
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tallyprime-vouchers-${prop.invoicePrefix.toLowerCase()}-${state.businessDate}.xml`;
    a.click();
    URL.revokeObjectURL(url);
    setAuditSuccess(
      `Exported ${state.ledgerEntries.length} double-entry vouchers in TallyPrime XML format.`
    );
  };

  const handlePostCorporateSettlement = (companyName: string, amount: number) => {
    const payAmt = Math.min(amount, 25000);
    if (payAmt <= 0) return;
    addLedgerEntry({
      type: 'Income',
      category: 'Room Revenue',
      description: `Corporate AR Partial Settlement — ${companyName}`,
      paymentMode: 'Bank Transfer',
      baseAmount: payAmt,
      gstRate: 0,
    });
    setAuditSuccess(`Posted ${formatINR(payAmt)} AR settlement receipt for ${companyName}.`);
  };

  const shiftSummary = useMemo(
    () => computeCashierShiftSummary(state.ledgerEntries, state.businessDate),
    [state.ledgerEntries, state.businessDate]
  );

  const countedCashNumeric =
    countedCashInput.trim() === '' ? shiftSummary.expectedCash : Number(countedCashInput);
  const cashVariance = Number.isFinite(countedCashNumeric)
    ? Math.round(countedCashNumeric) - shiftSummary.expectedCash
    : 0;

  const filteredLedger = useMemo(
    () =>
      ledgerFilter === 'All'
        ? state.ledgerEntries
        : state.ledgerEntries.filter((e) => e.type === ledgerFilter),
    [state.ledgerEntries, ledgerFilter]
  );

  const handleCloseCashierShift = (e: React.FormEvent) => {
    e.preventDefault();
    const actualCash =
      countedCashInput.trim() === '' ? shiftSummary.expectedCash : Number(countedCashInput);
    if (!Number.isFinite(actualCash) || actualCash < 0) return;
    const rec = closeCashierShift({
      shiftName,
      cashierName: cashierName.trim() || activeOperator.fullName,
      countedCash: Math.round(actualCash),
      notes: shiftNotes.trim(),
    });
    setAuditSuccess(
      `Closed ${rec.shiftName} (${rec.cashierName}): Grand Collection ${formatINR(rec.grandCollection)} · Cash Variance ${rec.cashVariance === 0 ? 'BALANCED (₹0)' : formatINR(rec.cashVariance)}.`
    );
    setCountedCashInput('');
    setShiftNotes('');
  };

  const handleAddVoucher = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(vBase);
    if (!vDesc.trim() || !Number.isFinite(amt) || amt <= 0) return;
    addLedgerEntry({
      type: vType,
      category: vCategory,
      description: vDesc.trim(),
      paymentMode: vMode,
      baseAmount: amt,
      gstRate: vGstRate,
    });
    setVDesc('');
    setVBase('');
    setAuditSuccess(`Recorded ${vType} voucher (${vCategory}) in General Ledger.`);
  };

  const handleExportCsv = () => {
    const csv = generateLedgerCsv(state.ledgerEntries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeHotel = prop.hotelName.replace(/[^A-Za-z0-9]+/g, '_');
    link.download = `${safeHotel}_Ledger_${state.businessDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setAuditSuccess(`Exported ${state.ledgerEntries.length} vouchers to Tally/CA CSV.`);
  };

  return (
    <div className="space-y-6">
      {/* Software Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#E4E4E7]">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold text-[#09090B] tracking-tight">
            Night Audit &amp; Finance
          </h1>
          <span
            data-testid="finance-business-date"
            className="font-mono text-xs text-[#71717A] tabular-nums"
          >
            {state.businessDate}
          </span>
        </div>

        <div className="erp-scroll-tabs items-center gap-1 rounded-md bg-white p-1 border border-[#E4E4E7] w-full lg:w-auto">
          <button
            type="button"
            data-testid="finance-tab-audit"
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap shrink-0 ${
              tab === 'audit'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
            Night Audit
          </button>
          <button
            type="button"
            data-testid="finance-tab-cashier"
            onClick={() => setTab('cashier')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'cashier'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            Cashier ({state.cashierShifts.length})
          </button>
          <button
            type="button"
            data-testid="finance-tab-ledger"
            onClick={() => setTab('ledger')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'ledger'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Ledger ({state.ledgerEntries.length})
          </button>
          <button
            type="button"
            data-testid="finance-tab-gst"
            onClick={() => setTab('gst')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'gst'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <ReceiptIndianRupee className="w-3.5 h-3.5" />
            GST &amp; Invoices ({state.issuedInvoices.length})
          </button>
          <button
            type="button"
            data-testid="finance-tab-ar"
            onClick={() => setTab('ar')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'ar'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            AR &amp; Tally
          </button>
        </div>
      </div>

      {auditSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 text-xs text-emerald-800 flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{auditSuccess}</span>
        </div>
      )}

      {/* Financial Summary Ribbon */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-emerald-300 p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-emerald-700">
            Total Ledger Credits (Income)
          </p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {formatINR(financeTotals.income)}
          </p>
        </div>
        <div className="bg-white border border-rose-300 p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-rose-700">
            Total Expenses &amp; AP
          </p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {formatINR(financeTotals.expense)}
          </p>
        </div>
        <div className="bg-white border border-[#D4D4D8] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B]">
            Net Operating Surplus
          </p>
          <p className="font-serif text-3xl text-gold-gradient mt-1 tabular-nums">
            {formatINR(financeTotals.net)}
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#52525B]">
            Net GST Payable (Output - ITC)
          </p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {formatINR(gstSummary.netGstPayable)}
          </p>
        </div>
      </div>

      {/* TAB 1: AUTOMATIC NIGHT AUDIT SUMMARY (ROOMS + POS SALES + TAX CLOSEOUT) */}
      {tab === 'audit' && (
        <NightAuditSummaryPanel
          contextModule="finance"
          onAuditCompleted={(msg) => setAuditSuccess(msg)}
        />
      )}

      {/* TAB 2: CASHIER SHIFT HANDOVER & CASH DRAWER RECONCILIATION */}
      {tab === 'cashier' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCloseCashierShift}
            className="lg:col-span-7 bg-white border border-[#D4D4D8] p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-4">
              <div>
                <p className="text-[10px] uppercase tracking-[0.22em] text-[#09090B]">
                  Front Desk &amp; POS Cashier Drop · Business Date {state.businessDate}
                </p>
                <h3 className="font-serif text-2xl text-[#09090B] mt-0.5">
                  Cashier Shift Handover &amp; Drawer Reconciliation
                </h3>
              </div>
              <Wallet className="w-6 h-6 text-[#09090B]" />
            </div>

            {/* Live Tender Breakdown for Active Business Date */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs tabular-nums">
              <div className="p-3.5 bg-[#FAFAFA] border border-[#D4D4D8]">
                <span className="text-[10px] uppercase tracking-wider text-[#09090B] block">
                  Expected Cash Drawer
                </span>
                <span
                  data-testid="cashier-expected-cash"
                  className="font-mono text-xl text-[#09090B] mt-1 block"
                >
                  {formatINR(shiftSummary.expectedCash)}
                </span>
              </div>
              <div className="p-3.5 bg-[#FAFAFA] border border-[#E4E4E7]">
                <span className="text-[10px] uppercase tracking-wider text-[#52525B] block">
                  UPI Collections
                </span>
                <span className="font-mono text-xl text-[#09090B] mt-1 block">
                  {formatINR(shiftSummary.upiTotal)}
                </span>
              </div>
              <div className="p-3.5 bg-[#FAFAFA] border border-[#E4E4E7]">
                <span className="text-[10px] uppercase tracking-wider text-[#52525B] block">
                  Card / EDC Terminal
                </span>
                <span className="font-mono text-xl text-[#09090B] mt-1 block">
                  {formatINR(shiftSummary.cardTotal)}
                </span>
              </div>
              <div className="p-3.5 bg-[#FAFAFA] border border-[#E4E4E7]">
                <span className="text-[10px] uppercase tracking-wider text-[#52525B] block">
                  Bank NEFT / RTGS
                </span>
                <span className="font-mono text-xl text-[#09090B] mt-1 block">
                  {formatINR(shiftSummary.bankTransferTotal)}
                </span>
              </div>
              <div className="p-3.5 bg-[#FAFAFA] border border-[#E4E4E7]">
                <span className="text-[10px] uppercase tracking-wider text-[#52525B] block">
                  Corporate Credit (AR)
                </span>
                <span className="font-mono text-xl text-amber-900 mt-1 block">
                  {formatINR(shiftSummary.corporateCreditTotal)}
                </span>
              </div>
              <div className="p-3.5 bg-[#FAFAFA] border border-emerald-300">
                <span className="text-[10px] uppercase tracking-wider text-emerald-700 block">
                  Grand Shift Collection
                </span>
                <span className="font-mono text-xl text-emerald-700 mt-1 block">
                  {formatINR(shiftSummary.grandCollection)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[#52525B] mb-1">Shift Slot</label>
                <select
                  data-testid="cashier-shift-select"
                  value={shiftName}
                  onChange={(e) =>
                    setShiftName(e.target.value as CashierShiftRecord['shiftName'])
                  }
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                >
                  <option value="Morning Shift">Morning Shift (07:00 – 15:00)</option>
                  <option value="Evening Shift">Evening Shift (15:00 – 23:00)</option>
                  <option value="Night Shift">Night Shift (23:00 – 07:00)</option>
                </select>
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Handing Over Cashier</label>
                <input
                  type="text"
                  value={cashierName}
                  onChange={(e) => setCashierName(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">
                  Actual Physical Cash Counted (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  data-testid="cashier-counted-cash-input"
                  placeholder={String(shiftSummary.expectedCash)}
                  value={countedCashInput}
                  onChange={(e) => setCountedCashInput(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                />
              </div>
              <div className="flex flex-col justify-end">
                <div
                  data-testid="cashier-variance-badge"
                  className={`px-3 py-2 border font-mono text-xs flex items-center justify-between ${
                    cashVariance === 0
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : cashVariance > 0
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-rose-50 border-rose-300 text-rose-800'
                  }`}
                >
                  <span>Cash Variance</span>
                  <span className="font-semibold">
                    {cashVariance === 0
                      ? 'BALANCED (₹0)'
                      : `${cashVariance > 0 ? 'OVER +' : 'SHORT '}${formatINR(cashVariance)}`}
                  </span>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[#52525B] mb-1">
                  Shift Handover &amp; Safe Drop Remarks
                </label>
                <input
                  type="text"
                  data-testid="cashier-shift-notes-input"
                  placeholder="e.g. Verified cash envelopes sealed and handed to Duty Manager..."
                  value={shiftNotes}
                  onChange={(e) => setShiftNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
            </div>

            <button
              type="submit"
              data-testid="close-cashier-shift-btn"
              className="w-full py-3.5 bg-[#09090B] text-white hover:bg-[#09090B] transition-colors text-xs font-semibold uppercase tracking-[0.16em]"
            >
              Seal &amp; Close {shiftName} Cash Drawer
            </button>
          </form>

          {/* Archived Cashier Shifts */}
          <div className="lg:col-span-5 bg-white border border-[#E4E4E7] p-6 space-y-4">
            <div className="border-b border-[#E4E4E7] pb-3">
              <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B]">
                Cashier Accountability Ledger
              </p>
              <h3 className="font-serif text-xl text-[#09090B] mt-0.5">
                Closed Cashier Shifts ({state.cashierShifts.length})
              </h3>
            </div>

            {state.cashierShifts.length === 0 ? (
              <div className="p-6 bg-[#FAFAFA] border border-dashed border-[#E4E4E7] text-center text-xs text-[#52525B]">
                No cashier shifts closed yet for {state.businessDate}. Count physical cash and close
                the shift to log an immutable handover record.
              </div>
            ) : (
              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {state.cashierShifts.map((shift) => (
                  <div
                    key={shift.id}
                    data-testid="cashier-shift-record"
                    className="p-4 bg-[#FAFAFA] border border-[#D4D4D8] space-y-2 text-xs tabular-nums"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#09090B]">
                        {shift.shiftName} · {shift.businessDate}
                      </span>
                      <span className="text-[10px] font-mono text-[#71717A]">
                        {shift.closedAt}
                      </span>
                    </div>
                    <p className="text-[#27272A]">Cashier: {shift.cashierName}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-[#E4E4E7]">
                      <div>
                        <span className="text-[10px] text-[#71717A] block">Expected Cash</span>
                        <span className="font-mono text-[#09090B]">
                          {formatINR(shift.expectedCash)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[#71717A] block">Counted Cash</span>
                        <span className="font-mono text-[#09090B]">
                          {formatINR(shift.countedCash)}
                        </span>
                      </div>
                      <div className="sm:text-right">
                        <span className="text-[10px] text-[#71717A] block">Variance</span>
                        <span
                          className={`font-mono font-semibold ${
                            shift.cashVariance === 0
                              ? 'text-emerald-700'
                              : shift.cashVariance > 0
                              ? 'text-amber-900'
                              : 'text-rose-700'
                          }`}
                        >
                          {shift.cashVariance === 0 ? '₹0' : formatINR(shift.cashVariance)}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2 text-[10px] text-[#52525B] pt-1 border-t border-[#E4E4E7]">
                      <span>UPI {formatINR(shift.upiTotal)} · Card {formatINR(shift.cardTotal)}</span>
                      <span className="font-mono text-emerald-700">
                        Total {formatINR(shift.grandCollection)}
                      </span>
                    </div>
                    {shift.notes && (
                      <p className="text-[11px] text-[#71717A] italic">{shift.notes}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: GENERAL LEDGER & VOUCHERS */}
      {tab === 'ledger' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                {(['All', 'Income', 'Expense'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setLedgerFilter(f)}
                    className={`px-3 py-1.5 text-xs border ${
                      ledgerFilter === f
                        ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                        : 'bg-white text-[#27272A] border-[#E4E4E7]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#F4F4F5] border border-[#09090B]/45 text-[#09090B] hover:bg-[#09090B] hover:text-white text-xs font-semibold uppercase tracking-wider"
              >
                <Download className="w-3.5 h-3.5" />
                Export Tally / CA CSV
              </button>
            </div>

            <div className="bg-white border border-[#D4D4D8] overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] uppercase tracking-wider">
                    <th className="p-3">Voucher</th>
                    <th className="p-3">Particulars</th>
                    <th className="p-3">Mode</th>
                    <th className="p-3 text-right">GST</th>
                    <th className="p-3 text-right">Total ₹</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] tabular-nums">
                  {filteredLedger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-[#F4F4F5]">
                      <td className="p-3">
                        <p className="font-mono text-[#09090B]">{entry.voucherNo}</p>
                        <p className="text-[10px] text-[#71717A]">{entry.date}</p>
                      </td>
                      <td className="p-3">
                        <p className="text-[#09090B] font-medium">{entry.description}</p>
                        <p className="text-[10px] text-[#71717A]">{entry.category}</p>
                      </td>
                      <td className="p-3 text-[#52525B]">{entry.paymentMode}</td>
                      <td className="p-3 text-right font-mono text-[#52525B]">
                        {entry.gstRate}% ({formatINR(entry.gstAmount)})
                      </td>
                      <td
                        className={`p-3 text-right font-mono font-semibold ${
                          entry.type === 'Income' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {entry.type === 'Income' ? '+' : '-'}
                        {formatINR(entry.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Record Expense / Income Voucher Form */}
          <form
            onSubmit={handleAddVoucher}
            className="lg:col-span-4 bg-white border border-[#D4D4D8] p-5 space-y-3.5 text-xs"
          >
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#09090B] flex items-center gap-2">
              <PlusCircle className="w-3.5 h-3.5" />
              Post Accounting Voucher
            </p>
            <div className="grid grid-cols-2 gap-1.5 bg-[#FAFAFA] p-1 border border-[#E4E4E7]">
              {(['Expense', 'Income'] as LedgerEntryType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setVType(t)}
                  className={`py-2 font-semibold uppercase tracking-wider ${
                    vType === t
                      ? t === 'Income'
                        ? 'bg-emerald-700 text-white'
                        : 'bg-[#09090B] text-white'
                      : 'text-[#52525B]'
                  }`}
                >
                  {t} Voucher
                </button>
              ))}
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Account Head / Category</label>
              <select
                value={vCategory}
                onChange={(e) => setVCategory(e.target.value as LedgerEntry['category'])}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              >
                {LEDGER_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Narration / Description *</label>
              <input
                type="text"
                required
                placeholder="e.g. Housekeeping Staff Overtime / Diesel Refill"
                value={vDesc}
                onChange={(e) => setVDesc(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[#52525B] mb-1">Taxable Base ₹ *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={vBase}
                  onChange={(e) => setVBase(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">GST Slab</label>
                <select
                  value={vGstRate}
                  onChange={(e) => setVGstRate(Number(e.target.value))}
                  className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                >
                  <option value={0}>0% (Exempt)</option>
                  <option value={5}>5% GST</option>
                  <option value={12}>12% GST</option>
                  <option value={18}>18% GST</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Payment Mode</label>
              <select
                value={vMode}
                onChange={(e) => setVMode(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              >
                <option value="Bank Transfer">Bank Transfer (NEFT/RTGS)</option>
                <option value="UPI">UPI</option>
                <option value="Card">Card</option>
                <option value="Cash">Cash</option>
              </select>
            </div>
            <button
              type="submit"
              data-testid="post-voucher-btn"
              className="w-full py-3 bg-[#09090B] text-white font-semibold uppercase tracking-[0.14em] hover:bg-[#09090B]"
            >
              Post Voucher to General Ledger
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: INDIAN GST SLAB LIABILITY & ISSUED TAX INVOICES REGISTER */}
      {tab === 'gst' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#D4D4D8] p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4E4E7] pb-4">
              <div>
                <p className="text-[11px] uppercase tracking-[0.2em] text-[#09090B]">
                  GSTR-1 &amp; GSTR-3B Ready Tax Computation · State Code {prop.stateCode} (
                  {prop.state})
                </p>
                <h3 className="font-serif text-2xl text-[#09090B] mt-0.5">
                  {prop.hotelName} · GSTIN: {prop.gstin}
                </h3>
              </div>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#09090B] text-white text-xs font-semibold uppercase tracking-wider"
              >
                <Download className="w-3.5 h-3.5" />
                Download CA Audit CSV
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs tabular-nums">
              <div className="p-5 bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                <p className="text-[#52525B] uppercase tracking-wider">5% Output GST Slab</p>
                <p className="font-mono text-2xl text-[#09090B]">
                  {formatINR(gstSummary.outputGst5)}
                </p>
                <p className="text-[#71717A]">
                  SAC {prop.sacRestaurant} · Restaurant &amp; IRD F&amp;B
                </p>
              </div>
              <div className="p-5 bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                <p className="text-[#52525B] uppercase tracking-wider">12% Output GST Slab</p>
                <p className="font-mono text-2xl text-[#09090B]">
                  {formatINR(gstSummary.outputGst12)}
                </p>
                <p className="text-[#71717A]">
                  SAC {prop.sacRoom} · Rooms &le; {formatINR(prop.roomGstThreshold)} &amp; Banquet
                </p>
              </div>
              <div className="p-5 bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                <p className="text-[#52525B] uppercase tracking-wider">18% Output GST Slab</p>
                <p className="font-mono text-2xl text-[#09090B]">
                  {formatINR(gstSummary.outputGst18)}
                </p>
                <p className="text-[#71717A]">
                  SAC {prop.sacRoom} · Luxury Suites &gt; {formatINR(prop.roomGstThreshold)}
                </p>
              </div>
            </div>

            <div className="bg-[#FAFAFA] border border-[#D4D4D8] p-5 space-y-2.5 text-sm tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#52525B]">Total Output GST Collected</span>
                <span className="font-mono text-[#09090B]">
                  {formatINR(gstSummary.totalOutputGst)}
                </span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Less: Input Tax Credit (ITC from GRN &amp; Vendor Bills)</span>
                <span className="font-mono">-{formatINR(gstSummary.totalInputGst)}</span>
              </div>
              <div className="flex justify-between pt-3 border-t border-[#E4E4E7] text-base font-semibold">
                <span className="text-[#09090B]">Net GST Liability Payable</span>
                <span className="font-mono text-[#09090B]">
                  {formatINR(gstSummary.netGstPayable)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-[#52525B] pt-1">
                <span>CGST Payable (Central — 50%)</span>
                <span className="font-mono">{formatINR(gstSummary.cgstPayable)}</span>
              </div>
              <div className="flex justify-between text-xs text-[#52525B]">
                <span>SGST Payable ({prop.state} State — 50%)</span>
                <span className="font-mono">{formatINR(gstSummary.sgstPayable)}</span>
              </div>
            </div>
          </div>

          {/* HSN / SAC-Wise GSTR-1 Reconciliation Table */}
          <div
            data-testid="gstr1-sac-reconciliation"
            className="bg-white border border-[#D4D4D8] p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.22em] text-[#09090B]">
                  GSTR-1 Table 12 · Service Accounting Code Summary
                </p>
                <h3 className="font-serif text-xl text-[#09090B] mt-0.5">
                  SAC-Wise Tax Reconciliation ({prop.gstin})
                </h3>
              </div>
              <button
                type="button"
                data-testid="export-gstr1-sac-btn"
                onClick={handleExportGstr1SacCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Export GSTR-1 SAC CSV
              </button>
            </div>

            <div className="overflow-x-auto bg-[#FAFAFA] border border-[#E4E4E7]">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#E4E4E7] text-[#52525B] uppercase tracking-wider text-[10px]">
                    <th className="p-3">SAC Code</th>
                    <th className="p-3">Service Category</th>
                    <th className="p-3 text-right">Vouchers</th>
                    <th className="p-3 text-right">Taxable Value</th>
                    <th className="p-3 text-right">CGST</th>
                    <th className="p-3 text-right">SGST</th>
                    <th className="p-3 text-right">Gross Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7] tabular-nums">
                  {sacGstRows.map((row) => (
                    <tr key={row.sacCode} className="hover:bg-white">
                      <td className="p-3 font-mono font-semibold text-[#09090B]">{row.sacCode}</td>
                      <td className="p-3 text-[#27272A] font-medium">{row.serviceDescription}</td>
                      <td className="p-3 text-right font-mono text-[#52525B]">{row.voucherCount}</td>
                      <td className="p-3 text-right font-mono text-[#27272A]">
                        {formatINR(row.taxableValue)}
                      </td>
                      <td className="p-3 text-right font-mono text-[#52525B]">
                        {formatINR(row.cgst)}
                      </td>
                      <td className="p-3 text-right font-mono text-[#52525B]">
                        {formatINR(row.sgst)}
                      </td>
                      <td className="p-3 text-right font-mono font-semibold text-[#09090B]">
                        {formatINR(row.grossValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Issued Tax Invoices Register (B2C + B2B GSTR-1 Ready) */}
          <div className="bg-white border border-[#D4D4D8] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.22em] text-[#09090B] flex items-center gap-1.5">
                  <FileCheck2 className="w-3.5 h-3.5" />
                  Sequential FY Statutory Invoice Register
                </p>
                <h3 className="font-serif text-xl text-[#09090B] mt-0.5">
                  Issued Guest Tax Invoices ({state.issuedInvoices.length})
                </h3>
              </div>
              <span className="text-[11px] font-mono text-[#52525B]">
                Series: {prop.invoicePrefix}
              </span>
            </div>

            {state.issuedInvoices.length === 0 ? (
              <p className="text-xs text-[#52525B] py-6 text-center bg-[#FAFAFA] border border-dashed border-[#E4E4E7]">
                No checkout Tax Invoices issued yet in this session. Settle any occupied room in
                Front Office PMS to generate a sequential FY GST Tax Invoice.
              </p>
            ) : (
              <div className="overflow-x-auto bg-[#FAFAFA] border border-[#E4E4E7]">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] text-[#52525B] uppercase tracking-wider">
                      <th className="p-3">Invoice No.</th>
                      <th className="p-3">Guest / B2B Party</th>
                      <th className="p-3">Supply Type</th>
                      <th className="p-3 text-right">Taxable</th>
                      <th className="p-3 text-right">GST Split</th>
                      <th className="p-3 text-right">Grand Total</th>
                      <th className="p-3">Settlement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7] tabular-nums">
                    {state.issuedInvoices.map((inv) => (
                      <tr key={inv.id} data-testid="issued-invoice-row">
                        <td className="p-3">
                          <p className="font-mono font-semibold text-[#09090B]">
                            {inv.invoiceNo}
                          </p>
                          <p className="text-[10px] text-[#71717A]">
                            {inv.businessDate} · Rm {inv.roomNumber}
                          </p>
                        </td>
                        <td className="p-3">
                          <p className="text-[#09090B] font-medium">{inv.guestName}</p>
                          <p className="text-[10px] font-mono text-[#71717A]">
                            {inv.companyName ? `${inv.companyName} · ` : ''}
                            {inv.companyGstin || 'B2C Unregistered'}
                          </p>
                        </td>
                        <td className="p-3">
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 border ${
                              inv.isInterState
                                ? 'border-sky-300 text-sky-800 bg-sky-50'
                                : 'border-emerald-300 text-emerald-800 bg-emerald-50'
                            }`}
                          >
                            {inv.isInterState ? 'IGST (Inter-State)' : 'CGST+SGST'}
                          </span>
                        </td>
                        <td className="p-3 text-right font-mono text-[#27272A]">
                          {formatINR(inv.taxableAmount)}
                        </td>
                        <td className="p-3 text-right font-mono text-[#27272A]">
                          {inv.isInterState
                            ? `IGST ${formatINR(inv.igst)}`
                            : `${formatINR(inv.cgst)} + ${formatINR(inv.sgst)}`}
                        </td>
                        <td className="p-3 text-right font-mono font-semibold text-emerald-700">
                          {formatINR(inv.grandTotal)}
                        </td>
                        <td className="p-3 text-[11px] text-[#52525B]">
                          <div className="flex flex-col gap-1">
                            <span>
                              {inv.payments.length === 0
                                ? 'Advance Adjusted'
                                : inv.payments
                                    .map((p) => `${p.method} ${formatINR(p.amount)}`)
                                    .join(' + ')}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setActiveIrn({
                                  invoiceNo: inv.invoiceNo,
                                  data: buildEinvoiceIrnPayload(inv, prop),
                                })
                              }
                              className="self-start text-[10px] font-mono px-2 py-0.5 rounded border border-[#09090B] text-[#09090B] hover:bg-[#09090B] hover:text-white transition-colors"
                            >
                              Generate e-Invoice IRN
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeIrn && (
              <div
                data-testid="einvoice-irn-panel"
                className="p-4 rounded border border-[#09090B] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-700 font-semibold">
                    GST IRP e-Invoice Signed Payload · {activeIrn.invoiceNo}
                  </p>
                  <p className="font-mono text-[11px] text-[#09090B] break-all">
                    <strong>IRN:</strong> {activeIrn.data.irn}
                  </p>
                  <p className="font-mono text-[11px] text-[#52525B]">
                    Ack No: {activeIrn.data.ackNo} · Ack Date: {activeIrn.data.ackDate}
                  </p>
                </div>
                <QrCodeSvg value={activeIrn.data.qrPayload} size={88} label="GST IRN QR" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: CORPORATE AR AGING, AGENT COMMISSIONS & TALLYPRIME XML EXPORT */}
      {tab === 'ar' && (
        <div className="space-y-5" data-testid="finance-ar-tally-panel">
          <div className="bg-white border border-[#D4D4D8] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-[0.22em] text-[#71717A] font-mono">
                Indian Accounting Automation
              </p>
              <h3 className="text-base font-semibold text-[#09090B] mt-0.5">
                TallyPrime Direct XML &amp; Corporate Receivables Aging
              </h3>
              <p className="text-xs text-[#52525B] mt-0.5">
                Export double-entry Sales, Purchase, Output CGST/SGST &amp; Input ITC vouchers straight into TallyPrime.
              </p>
            </div>
            <button
              type="button"
              data-testid="export-tally-xml-btn"
              onClick={handleExportTallyXml}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#09090B] text-white text-xs font-medium hover:bg-[#27272A]"
            >
              <Download className="w-3.5 h-3.5" />
              Export TallyPrime XML ({state.ledgerEntries.length} Vouchers)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E4E4E7] p-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-[#71717A] font-mono">
                Total Corporate AR Outstanding
              </p>
              <p className="font-mono text-2xl font-semibold text-[#09090B] mt-1 tabular-nums">
                {formatINR(arAging.totalOutstanding)}
              </p>
            </div>
            <div className="bg-white border border-[#E4E4E7] p-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-[#71717A] font-mono">
                Sanctioned B2B Credit Pool
              </p>
              <p className="font-mono text-2xl font-semibold text-[#09090B] mt-1 tabular-nums">
                {formatINR(arAging.totalCreditLimit)}
              </p>
            </div>
            <div className="bg-white border border-[#E4E4E7] p-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-[#71717A] font-mono">
                Travel Agent Commission Payable
              </p>
              <p className="font-mono text-2xl font-semibold text-amber-800 mt-1 tabular-nums">
                {formatINR(arAging.totalCommissionDue)}
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#D4D4D8] overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[10px] uppercase tracking-wider text-[#52525B] font-mono">
                  <th className="p-3">Corporate / Agent</th>
                  <th className="p-3 text-right">0–30d</th>
                  <th className="p-3 text-right">31–60d</th>
                  <th className="p-3 text-right">61–90d</th>
                  <th className="p-3 text-right">90+d</th>
                  <th className="p-3 text-right">Outstanding / Limit</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] tabular-nums">
                {arAging.rows.map((row) => (
                  <tr key={row.accountId}>
                    <td className="p-3">
                      <p className="font-semibold text-[#09090B]">{row.companyName}</p>
                      <p className="font-mono text-[10px] text-[#71717A]">
                        {row.accountType} · GSTIN {row.gstin}
                      </p>
                    </td>
                    <td className="p-3 text-right font-mono">{formatINR(row.bucket0To30)}</td>
                    <td className="p-3 text-right font-mono">{formatINR(row.bucket31To60)}</td>
                    <td className="p-3 text-right font-mono text-amber-800">
                      {formatINR(row.bucket61To90)}
                    </td>
                    <td className="p-3 text-right font-mono text-rose-700">
                      {formatINR(row.bucket90Plus)}
                    </td>
                    <td className="p-3 text-right font-mono">
                      <span className="font-semibold text-[#09090B]">
                        {formatINR(row.outstandingBalance)}
                      </span>
                      <span className="text-[10px] text-[#71717A] block">
                        {row.utilizationPct}% of {formatINR(row.creditLimit)}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        disabled={row.outstandingBalance <= 0}
                        onClick={() =>
                          handlePostCorporateSettlement(row.companyName, row.outstandingBalance)
                        }
                        className="px-2.5 py-1 rounded border border-[#09090B] text-[11px] font-medium text-[#09090B] hover:bg-[#09090B] hover:text-white disabled:opacity-40 transition-colors"
                      >
                        Post Settlement
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* #4 GST E-Invoicing (IRN/QR), TallyPrime XML Export & Midnight Auto-Pilot */}
      <GstEInvoiceTallyPanel />
    </div>
  );
}
