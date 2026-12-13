import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useSecurityStore } from '../../store/useSecurityStore';
import { useAurestaStore } from '../../store/useAurestaStore';
import { calculateDashboardKpis, formatINR } from '../../utils/hotelLogic';
import { AuditTrailEntry, verifyAuditChain } from '../../utils/flagshipUpgradesEngine';
import {
  buildChainCentralPulse,
  CentralPropertySummaryInput,
  ChainCentralPulse,
} from '../../utils/multiPropAuditScheduler';

const AUDIT_CATEGORIES = ['All', 'Discount', 'Void', 'Refund', 'Credential', 'ModuleUnlock', 'NightAudit'] as const;

export function ChainRollupAuditTrailPanel() {
  const { activeHotel, session, getAuthHeaders } = useSecurityStore();
  const { state } = useAurestaStore();
  const kpis = useMemo(() => calculateDashboardKpis(state, state.businessDate), [state]);

  const [entries, setEntries] = useState<AuditTrailEntry[]>([]);
  const [catFilter, setCatFilter] = useState<(typeof AUDIT_CATEGORIES)[number]>('All');
  const [search, setSearch] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newCat, setNewCat] = useState<AuditTrailEntry['category']>('Discount');
  const [newAmount, setNewAmount] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [centralPulseData, setCentralPulseData] = useState<{
    pulse: ChainCentralPulse;
    properties: CentralPropertySummaryInput[];
  } | null>(null);

  const hotelId = activeHotel?.id || 'saas-t-101';

  useEffect(() => {
    if (!session?.hotelToken) return;
    let cancelled = false;
    void fetch('/api/chain/central-pulse', {
      cache: 'no-store',
      headers: getAuthHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            pulse?: ChainCentralPulse;
            properties?: CentralPropertySummaryInput[];
          } | null
        ) => {
          if (!cancelled && data?.pulse && Array.isArray(data.properties)) {
            setCentralPulseData({ pulse: data.pulse, properties: data.properties });
          }
        }
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [session?.hotelToken, getAuthHeaders]);

  const fallbackPulse = useMemo(
    () =>
      buildChainCentralPulse([
        {
          id: hotelId,
          licenseKey: activeHotel?.licenseKey || 'ERP-LIC-2026-101',
          businessName: activeHotel?.businessName || state.propertyConfig.hotelName,
          city: state.propertyConfig.city,
          tier: activeHotel?.tier || 'Enterprise',
          status: 'Active',
          roomKeys: Math.max(1, state.rooms.length),
          occupancyPct: kpis.occupancyPct,
          adrInr: kpis.adr,
          todayRevenueInr: kpis.totalRevenue,
          openAlertsCount: 0,
        },
      ]),
    [
      hotelId,
      activeHotel?.licenseKey,
      activeHotel?.businessName,
      activeHotel?.tier,
      state.propertyConfig.hotelName,
      state.propertyConfig.city,
      state.rooms.length,
      kpis,
    ]
  );

  const activePulse = centralPulseData?.pulse || fallbackPulse;
  const activeProperties = centralPulseData?.properties || [];

  useEffect(() => {
    if (!session?.hotelToken) return;
    let cancelled = false;
    void fetch(`/api/audit-trail?hotelId=${encodeURIComponent(hotelId)}`, {
      cache: 'no-store',
      headers: getAuthHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { entries?: AuditTrailEntry[] } | null) => {
        if (!cancelled && data?.entries) {
          setEntries(data.entries);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [hotelId, session?.hotelToken, getAuthHeaders]);

  const chainCheck = useMemo(() => verifyAuditChain(entries), [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (catFilter !== 'All' && e.category !== catFilter) return false;
      if (!q) return true;
      return (
        e.actionSummary.toLowerCase().includes(q) ||
        e.actorName.toLowerCase().includes(q) ||
        e.staffBadgeId.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q)
      );
    });
  }, [entries, catFilter, search]);

  const handleLogEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSummary.trim()) return;
    setSubmitting(true);
    try {
      const resp = await fetch('/api/audit-trail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          hotelId,
          actorName: state.staffMembers[0]?.fullName || 'Duty Manager',
          actorRole: state.staffMembers[0]?.role || 'GM / Owner',
          staffBadgeId: 'STF-101',
          category: newCat,
          actionSummary: newSummary.trim(),
          amountInr: newAmount ? Number(newAmount) : undefined,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { entry: AuditTrailEntry };
        setEntries((prev) => [data.entry, ...prev]);
        setNewSummary('');
        setNewAmount('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Consolidated property-scoped executive summary (respects strict single-hotel isolation!)
  const branchRollup = useMemo(
    () => [
      {
        label: 'Primary Property',
        name: activeHotel?.businessName || state.propertyConfig.hotelName,
        occupancyPct: kpis.occupancyPct,
        adr: kpis.adr,
        revToday: kpis.totalRevenue,
        status: 'Live Synced',
      },
    ],
    [activeHotel?.businessName, state.propertyConfig.hotelName, kpis]
  );

  return (
    <section
      data-testid="tamper-proof-audit-trail"
      className="ios-glass-panel p-5 space-y-5 text-xs"
    >
      {/* Executive Property Rollup Strip */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#09090B] flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#09090B]" />
            Executive Property Rollup &amp; Tamper-Proof Staff Audit Trail
          </h3>
          <span
            data-testid="audit-chain-integrity-badge"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl font-mono text-[11px] font-semibold border ${
              chainCheck.valid
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            {chainCheck.valid ? (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5 text-rose-700" />
            )}
            {chainCheck.valid
              ? `Hash Chain Verified (${chainCheck.checkedCount} sealed entries)`
              : `Tamper Alert on ${chainCheck.brokenEntryId}`}
          </span>
        </div>

        {/* Multi-Property Central Pulse Summary (#8) */}
        <div
          data-testid="chain-central-pulse-strip"
          className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#09090B]">
              <Activity className="w-3.5 h-3.5 text-emerald-700" />
              Chain Central Pulse ({activePulse.propertyCount}{' '}
              {activePulse.propertyCount === 1 ? 'Property' : 'Properties'} · {activePulse.totalKeys}{' '}
              Keys)
            </span>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <span className="px-2 py-0.5 rounded bg-white border border-[#E4E4E7]">
                Chain Occ: <strong>{activePulse.weightedOccupancyPct}%</strong>
              </span>
              <span className="px-2 py-0.5 rounded bg-white border border-[#E4E4E7]">
                Weighted ADR: <strong>{formatINR(activePulse.weightedAdrInr)}</strong>
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900">
                Chain Rev: <strong>{formatINR(activePulse.totalDailyRevenueInr)}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#52525B]">
            <span>
              Top Performer:{' '}
              <strong className="text-[#09090B]">{activePulse.topPerformerName}</strong>
            </span>
            {activePulse.attentionNeededName && (
              <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-medium">
                Attention Needed: {activePulse.attentionNeededName}
              </span>
            )}
          </div>

          {activeProperties.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {activeProperties.map((prop) => (
                <div
                  key={prop.id}
                  className="p-2.5 rounded-xl bg-white border border-[#E4E4E7] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#09090B] truncate">{prop.businessName}</p>
                    <p className="text-[10px] text-[#71717A] truncate">
                      {prop.city} · {prop.roomKeys} keys · {prop.tier}
                    </p>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <p className="text-[11px] font-bold text-[#09090B]">{prop.occupancyPct}%</p>
                    <p className="text-[10px] text-emerald-700">{formatINR(prop.todayRevenueInr)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {branchRollup.map((br) => (
            <div
              key={br.name}
              className="sm:col-span-3 p-3.5 rounded-2xl bg-white/80 border border-white/90 grid grid-cols-2 sm:grid-cols-4 gap-3 items-center"
            >
              <div>
                <p className="text-[10px] font-mono uppercase text-[#71717A]">{br.label}</p>
                <p className="font-semibold text-[#09090B] truncate">{br.name}</p>
              </div>
              <div className="font-mono tabular-nums">
                <p className="text-[10px] text-[#71717A]">Occupancy</p>
                <p className="text-sm font-bold text-[#09090B]">{br.occupancyPct}%</p>
              </div>
              <div className="font-mono tabular-nums">
                <p className="text-[10px] text-[#71717A]">ADR</p>
                <p className="text-sm font-bold text-[#09090B]">{formatINR(br.adr)}</p>
              </div>
              <div className="font-mono tabular-nums">
                <p className="text-[10px] text-[#71717A]">Today Gross Revenue</p>
                <p className="text-sm font-bold text-emerald-800">{formatINR(br.revToday)}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Audit Filter + Quick Append Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-black/10">
        <div className="flex flex-wrap items-center gap-1.5">
          {AUDIT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-medium border transition-colors whitespace-nowrap ${
                catFilter === cat
                  ? 'bg-[#09090B] text-white border-[#09090B]'
                  : 'bg-white/75 text-[#52525B] border-black/10 hover:border-[#09090B]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search staff ID, discount, void..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white/80 border border-black/15 text-xs"
          />
        </div>
      </div>

      {/* Log New Signed Audit Entry */}
      <form
        onSubmit={(e) => void handleLogEvent(e)}
        className="p-3 rounded-xl bg-white/70 border border-white/90 flex flex-wrap items-center gap-2"
      >
        <select
          value={newCat}
          onChange={(e) => setNewCat(e.target.value as AuditTrailEntry['category'])}
          className="px-2.5 py-1.5 rounded-lg border border-[#D4D4D8] bg-white text-xs"
        >
          <option value="Discount">Discount</option>
          <option value="Void">Void KOT</option>
          <option value="Refund">Folio Refund</option>
          <option value="Credential">Credential Change</option>
          <option value="NightAudit">Night Audit</option>
        </select>
        <input
          type="text"
          data-testid="audit-new-summary-input"
          value={newSummary}
          onChange={(e) => setNewSummary(e.target.value)}
          placeholder="Record staff approval (e.g. Approved ₹500 late checkout waiver on Room 302)..."
          className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-[#D4D4D8] bg-white text-xs"
        />
        <input
          type="number"
          value={newAmount}
          onChange={(e) => setNewAmount(e.target.value)}
          placeholder="₹ Amount"
          className="w-24 px-2.5 py-1.5 rounded-lg border border-[#D4D4D8] bg-white font-mono text-xs"
        />
        <button
          type="submit"
          data-testid="audit-append-btn"
          disabled={submitting || !newSummary.trim()}
          className="px-3.5 py-1.5 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-45"
        >
          <Plus className="w-3.5 h-3.5" />
          Seal Entry
        </button>
      </form>

      {/* Sealed Audit Log Table */}
      <div className="space-y-1.5 max-h-[260px] overflow-y-auto">
        {filtered.map((entry) => (
          <div
            key={entry.id}
            className="px-3.5 py-2.5 rounded-xl bg-white/80 border border-white/90 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-black/5 text-[#09090B]">
                  {entry.category}
                </span>
                <span className="font-semibold text-[#09090B]">{entry.actorName}</span>
                <span className="font-mono text-[10px] text-[#71717A]">
                  {entry.staffBadgeId} · {entry.actorRole}
                </span>
              </div>
              <p className="text-xs text-[#27272A] mt-0.5">{entry.actionSummary}</p>
            </div>
            <div className="text-right font-mono text-[10px] shrink-0 tabular-nums">
              {entry.amountInr !== undefined && entry.amountInr > 0 && (
                <p className="text-xs font-semibold text-[#09090B]">{formatINR(entry.amountInr)}</p>
              )}
              <p className="text-emerald-700 inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />#{entry.entryHash.slice(0, 10)}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
