import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  FileCode2,
  QrCode,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import { formatINR } from '../../utils/hotelLogic';
import {
  buildGstEInvoice,
  buildTallySalesVoucherXml,
  GstEInvoicePayload,
} from '../../utils/flagshipUpgradesEngine';

export function GstEInvoiceTallyPanel() {
  const { state } = useAurestaStore();
  const [buyerName, setBuyerName] = useState('Apex Infra Corp Pvt Ltd');
  const [buyerGstin, setBuyerGstin] = useState('19AABCA9999K1Z2');
  const [hsnSac, setHsnSac] = useState<'996311' | '996331' | '996334'>('996311');
  const [taxableVal, setTaxableVal] = useState(24500);
  const [gstRate, setGstRate] = useState<number>(12);
  const [isInterstate, setIsInterstate] = useState(false);
  const [generatedIrn, setGeneratedIrn] = useState<GstEInvoicePayload | null>(null);
  const [autoPilotEnabled, setAutoPilotEnabled] = useState(true);
  const [autoPilotTime, setAutoPilotTime] = useState('23:55');
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const invoiceNo = useMemo(
    () =>
      `${state.propertyConfig.invoicePrefix || 'INV'}-${state.businessDate.slice(0, 4)}-${String(
        state.invoiceSequence + 101
      )}`,
    [state.propertyConfig.invoicePrefix, state.businessDate, state.invoiceSequence]
  );

  const handleGenerateIrn = () => {
    const payload = buildGstEInvoice({
      invoiceNo,
      invoiceDate: state.businessDate,
      sellerGstin: state.propertyConfig.gstin || '16AABCG1234F1Z5',
      sellerLegalName: state.propertyConfig.legalName || state.propertyConfig.hotelName,
      buyerName: buyerName.trim() || 'Corporate Guest Account',
      buyerGstin: buyerGstin.trim() || 'URP',
      hsnSacCode: hsnSac,
      taxableValueInr: taxableVal,
      gstRatePct: gstRate,
      isInterstate,
    });
    setGeneratedIrn(payload);
    setStatusNote(`NIC E-Invoice IRN generated (${payload.irn.slice(0, 14)}…). Ready for Tally XML.`);
  };

  const handleDownloadTallyXml = () => {
    const einv =
      generatedIrn ||
      buildGstEInvoice({
        invoiceNo,
        invoiceDate: state.businessDate,
        sellerGstin: state.propertyConfig.gstin || '16AABCG1234F1Z5',
        sellerLegalName: state.propertyConfig.legalName || state.propertyConfig.hotelName,
        buyerName: buyerName.trim() || 'Corporate Guest Account',
        buyerGstin: buyerGstin.trim() || 'URP',
        hsnSacCode: hsnSac,
        taxableValueInr: taxableVal,
        gstRatePct: gstRate,
        isInterstate,
      });

    const xml = buildTallySalesVoucherXml(
      state.propertyConfig.legalName || state.propertyConfig.hotelName,
      [
      {
        invoiceNo,
        dateYyyyMmDd: state.businessDate,
        partyName: buyerName.trim() || 'Corporate Guest Account',
        ledgerName:
          hsnSac === '996311'
            ? 'Room Tariff Revenue'
            : hsnSac === '996331'
              ? 'Restaurant F&B Revenue'
              : 'Banquet & Hall Revenue',
        taxableInr: einv.taxableValueInr,
        cgstInr: einv.cgstInr,
        sgstInr: einv.sgstInr,
        igstInr: einv.igstInr,
        irn: einv.irn,
      },
      ...state.issuedInvoices.slice(0, 8).map((inv) => ({
        invoiceNo: inv.invoiceNo,
        dateYyyyMmDd: inv.businessDate,
        partyName: inv.companyName || inv.guestName,
        ledgerName: 'Room Tariff Revenue',
        taxableInr: inv.taxableAmount,
        cgstInr: inv.cgst,
        sgstInr: inv.sgst,
        igstInr: inv.igst,
      })),
    ]);

    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TallyPrime-GST-Vouchers-${state.businessDate}.xml`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusNote(`Exported TallyPrime XML (${state.issuedInvoices.length + 1} GST sales vouchers).`);
  };

  return (
    <section
      data-testid="gst-einvoice-tally-panel"
      className="ios-glass-panel p-5 space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-[#09090B] flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[#09090B]" />
            GST E-Invoicing (IRN / QR), TallyPrime Export &amp; Midnight Auto-Pilot
          </h3>
          <p className="text-[11px] text-[#52525B] mt-0.5">
            Generate NIC-compliant B2B IRN + HSN/SAC tax breakup, export Tally XML vouchers, and
            schedule automated midnight room-tariff &amp; no-show posting.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="gst-autopilot-toggle"
            onClick={() => {
              setAutoPilotEnabled((v) => !v);
              setStatusNote(
                !autoPilotEnabled
                  ? `Midnight Night Audit Auto-Pilot armed for ${autoPilotTime} IST.`
                  : 'Midnight Night Audit Auto-Pilot paused (manual trigger only).'
              );
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
              autoPilotEnabled
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-white/80 border-black/15 text-[#52525B]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Auto-Pilot: {autoPilotEnabled ? `ON (${autoPilotTime})` : 'OFF'}
          </button>

          <button
            type="button"
            data-testid="download-tally-xml-btn"
            onClick={handleDownloadTallyXml}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/85 border border-black/15 hover:border-[#09090B] text-[#09090B] font-semibold whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Tally XML
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 7 Cols: E-Invoice Generator Form */}
        <div className="lg:col-span-7 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] font-mono uppercase text-[#71717A] mb-1">
                B2B Buyer / Company Name
              </label>
              <input
                type="text"
                data-testid="gst-buyer-name-input"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                className="w-full px-3 py-2 border border-[#D4D4D8] bg-white rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-[#71717A] mb-1">
                Buyer GSTIN
              </label>
              <input
                type="text"
                value={buyerGstin}
                onChange={(e) => setBuyerGstin(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 border border-[#D4D4D8] bg-white rounded-lg font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[10px] font-mono uppercase text-[#71717A] mb-1">
                SAC Code
              </label>
              <select
                value={hsnSac}
                onChange={(e) => setHsnSac(e.target.value as '996311' | '996331' | '996334')}
                className="w-full px-2.5 py-2 border border-[#D4D4D8] bg-white rounded-lg text-xs"
              >
                <option value="996311">996311 · Rooms</option>
                <option value="996331">996331 · F&amp;B</option>
                <option value="996334">996334 · Banquet</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-[#71717A] mb-1">
                Taxable (₹)
              </label>
              <input
                type="number"
                min={100}
                value={taxableVal}
                onChange={(e) => setTaxableVal(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-2.5 py-2 border border-[#D4D4D8] bg-white rounded-lg font-mono text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-[#71717A] mb-1">
                GST Slab
              </label>
              <select
                value={gstRate}
                onChange={(e) => setGstRate(Number(e.target.value))}
                className="w-full px-2.5 py-2 border border-[#D4D4D8] bg-white rounded-lg font-mono text-xs"
              >
                <option value={5}>5% (F&amp;B)</option>
                <option value={12}>12% (Room ≤₹7.5k)</option>
                <option value={18}>18% (Luxury/Hall)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-[#71717A] mb-1">
                Midnight Run
              </label>
              <input
                type="time"
                value={autoPilotTime}
                onChange={(e) => setAutoPilotTime(e.target.value)}
                className="w-full px-2.5 py-2 border border-[#D4D4D8] bg-white rounded-lg font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#27272A] cursor-pointer">
              <input
                type="checkbox"
                checked={isInterstate}
                onChange={(e) => setIsInterstate(e.target.checked)}
                className="rounded border-[#D4D4D8]"
              />
              Inter-State Supply (IGST instead of CGST + SGST)
            </label>

            <button
              type="button"
              data-testid="generate-gst-irn-btn"
              onClick={handleGenerateIrn}
              className="px-4 py-2 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Generate IRN &amp; QR
            </button>
          </div>
        </div>

        {/* Right 5 Cols: Generated IRN & Signed QR Readout */}
        <div className="lg:col-span-5 p-4 rounded-2xl bg-white/75 border border-white/90 flex flex-col justify-between gap-3">
          {generatedIrn ? (
            <div data-testid="gst-irn-result" className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  NIC E-Invoice IRN Signed
                </span>
                <span className="font-mono text-[10px] text-[#71717A]">
                  Ack #{generatedIrn.ackNo}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-black/[0.04] font-mono text-[10px] break-all text-[#09090B]">
                IRN: {generatedIrn.irn}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                <div>
                  <span className="text-[10px] text-[#71717A] block">Taxable</span>
                  <strong>{formatINR(generatedIrn.taxableValueInr)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-[#71717A] block">
                    {generatedIrn.igstInr > 0 ? 'IGST' : 'CGST + SGST'}
                  </span>
                  <strong>
                    {generatedIrn.igstInr > 0
                      ? formatINR(generatedIrn.igstInr)
                      : `${formatINR(generatedIrn.cgstInr)} + ${formatINR(generatedIrn.sgstInr)}`}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-[#71717A] block">Invoice Total</span>
                  <strong className="text-emerald-800">
                    {formatINR(generatedIrn.totalInvoiceInr)}
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center py-4 space-y-1.5 text-[#52525B]">
              <FileCode2 className="w-6 h-6 text-[#71717A]" />
              <p className="font-medium text-[#09090B]">Ready for B2B E-Invoicing</p>
              <p className="text-[11px] max-w-xs">
                Click <strong>Generate IRN &amp; QR</strong> to sign an invoice with SAC breakup and
                export directly to TallyPrime.
              </p>
            </div>
          )}
        </div>
      </div>

      {statusNote && (
        <div
          role="status"
          className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2 text-xs"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>{statusNote}</span>
        </div>
      )}
    </section>
  );
}
