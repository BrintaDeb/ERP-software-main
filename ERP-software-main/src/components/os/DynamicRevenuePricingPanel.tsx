import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Percent,
  Sparkles,
  Tag,
  TrendingUp,
} from 'lucide-react';
import { RoomCategoryId } from '../../types/hotel';
import { useAurestaStore } from '../../store/useAurestaStore';
import { calculateDashboardKpis, formatINR } from '../../utils/hotelLogic';
import {
  computeDynamicRateSuggestions,
  DynamicRateRuleConfig,
  evaluateDirectPromoSavings,
} from '../../utils/flagshipUpgradesEngine';

interface PromoCodeItem {
  code: string;
  discountPct: number;
  label: string;
  active: boolean;
}

export function DynamicRevenuePricingPanel() {
  const { state, updateRatePlan, pushRatesToChannels } = useAurestaStore();
  const kpis = useMemo(() => calculateDashboardKpis(state, state.businessDate), [state]);

  const [rules, setRules] = useState<DynamicRateRuleConfig>({
    weekendSurgeEnabled: true,
    weekendSurgePct: 15,
    weddingSeasonEnabled: false,
    weddingSeasonPct: 22,
    lastMinuteDiscountEnabled: true,
  });

  const [promos, setPromos] = useState<PromoCodeItem[]>([
    { code: 'DIRECT10', discountPct: 10, label: 'Website Direct Booking (Beats 18% OTA fee)', active: true },
    { code: 'WEDDING12', discountPct: 12, label: 'Banquet Guest Room Block Direct Offer', active: true },
  ]);
  const [newPromoCode, setNewPromoCode] = useState('');
  const [newPromoPct, setNewPromoPct] = useState(8);
  const [toast, setToast] = useState<string | null>(null);

  const availableRooms = useMemo(
    () => state.rooms.filter((r) => r.status === 'vacant_clean' || r.status === 'housekeeping').length,
    [state.rooms]
  );

  const suggestions = useMemo(
    () =>
      computeDynamicRateSuggestions(
        state.roomCategories.map((c) => ({ id: c.id, name: c.name, baseRate: c.tariff })),
        kpis.occupancyPct,
        availableRooms,
        rules
      ),
    [state.roomCategories, kpis.occupancyPct, availableRooms, rules]
  );

  const directExample = useMemo(
    () => evaluateDirectPromoSavings(Math.max(6000, kpis.adr || 6800) * 2, 10, 18),
    [kpis.adr]
  );

  const handleApplySuggestion = (catId: string, name: string, suggestedRate: number) => {
    updateRatePlan(catId as RoomCategoryId, { rackRate: suggestedRate });
    pushRatesToChannels();
    setToast(`Applied smart BAR rate ${formatINR(suggestedRate)} to ${name} across PMS & OTAs.`);
    window.setTimeout(() => setToast(null), 3200);
  };

  const handleAddPromo = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newPromoCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleaned.length < 3) return;
    setPromos((prev) => [
      {
        code: cleaned,
        discountPct: Math.max(2, Math.min(35, newPromoPct)),
        label: 'Direct Website & WhatsApp Booking Promo',
        active: true,
      },
      ...prev.filter((p) => p.code !== cleaned),
    ]);
    setNewPromoCode('');
    setToast(`Activated direct-booking promo code ${cleaned} (${newPromoPct}% off).`);
    window.setTimeout(() => setToast(null), 3200);
  };

  return (
    <section
      data-testid="dynamic-revenue-pricing-panel"
      className="ios-glass-panel p-5 space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-[#09090B] flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#09090B]" />
            Dynamic Revenue &amp; Smart BAR Pricing Engine
          </h3>
          <p className="text-[11px] text-[#52525B] mt-0.5 tabular-nums">
            Live occupancy {kpis.occupancyPct}% · {availableRooms} unsold rooms · Surge rules + direct
            promo codes to save 18% OTA commissions.
          </p>
        </div>

        {/* Surge Rule Toggles */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="dynamic-rule-weekend"
            onClick={() =>
              setRules((r) => ({ ...r, weekendSurgeEnabled: !r.weekendSurgeEnabled }))
            }
            className={`px-3 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap transition-colors ${
              rules.weekendSurgeEnabled
                ? 'bg-[#09090B] text-white border-[#09090B]'
                : 'bg-white/80 text-[#52525B] border-black/15'
            }`}
          >
            Weekend Surge (+{rules.weekendSurgePct}%)
          </button>
          <button
            type="button"
            data-testid="dynamic-rule-wedding"
            onClick={() =>
              setRules((r) => ({ ...r, weddingSeasonEnabled: !r.weddingSeasonEnabled }))
            }
            className={`px-3 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap transition-colors ${
              rules.weddingSeasonEnabled
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white/80 text-[#52525B] border-black/15'
            }`}
          >
            Wedding Season (+{rules.weddingSeasonPct}%)
          </button>
        </div>
      </div>

      {/* Recommended BAR Rates Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {suggestions.map((rec) => (
          <div
            key={rec.categoryId}
            className="p-3.5 rounded-2xl bg-white/80 border border-white/90 flex flex-col justify-between gap-2.5"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <p className="font-semibold text-[#09090B] truncate">{rec.categoryName}</p>
                <span
                  className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
                    rec.deltaPct > 0
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : rec.deltaPct < 0
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-black/5 text-[#52525B]'
                  }`}
                >
                  {rec.deltaPct >= 0 ? `+${rec.deltaPct}%` : `${rec.deltaPct}%`}
                </span>
              </div>
              <div className="flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-base font-bold text-[#09090B]">
                  {formatINR(rec.suggestedRateInr)}
                </span>
                <span className="text-[11px] text-[#71717A] line-through">
                  {formatINR(rec.currentRateInr)}
                </span>
              </div>
              <p className="text-[10px] text-[#52525B] leading-snug">{rec.rationale}</p>
            </div>

            <button
              type="button"
              data-testid={`apply-dynamic-rate-${rec.categoryId}`}
              onClick={() =>
                handleApplySuggestion(rec.categoryId, rec.categoryName, rec.suggestedRateInr)
              }
              className="w-full py-1.5 px-3 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-[11px] font-semibold inline-flex items-center justify-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              Apply Smart Rate
            </button>
          </div>
        ))}
      </div>

      {/* Direct Booking Promo Codes vs OTA Commission Savings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-black/10">
        <div className="lg:col-span-7 space-y-2">
          <p className="font-semibold text-[#09090B] flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-emerald-700" />
            Direct-Booking Promo Codes (Beat 18% OTA Commissions)
          </p>
          <div className="space-y-1.5">
            {promos.map((p) => (
              <div
                key={p.code}
                className="px-3 py-2 rounded-xl bg-white/75 border border-white/90 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <span className="font-mono font-bold text-[#09090B] mr-2">{p.code}</span>
                  <span className="text-[11px] text-[#52525B]">{p.label}</span>
                </div>
                <span className="font-mono text-[11px] font-semibold text-emerald-800 shrink-0">
                  {p.discountPct}% OFF
                </span>
              </div>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleAddPromo}
          className="lg:col-span-5 p-3.5 rounded-2xl bg-white/75 border border-white/90 space-y-2.5"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#09090B] inline-flex items-center gap-1">
              <Percent className="w-3.5 h-3.5 text-emerald-700" />
              Create Direct Promo
            </span>
            <span className="font-mono text-[10px] text-emerald-800 tabular-nums">
              Saves {formatINR(directExample.netSavingsInr)} / 2-nt stay
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              data-testid="new-promo-code-input"
              value={newPromoCode}
              onChange={(e) => setNewPromoCode(e.target.value)}
              placeholder="e.g. FESTIVE10"
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#D4D4D8] bg-white font-mono text-xs uppercase"
            />
            <input
              type="number"
              min={2}
              max={35}
              value={newPromoPct}
              onChange={(e) => setNewPromoPct(Number(e.target.value) || 8)}
              className="w-16 px-2 py-1.5 rounded-lg border border-[#D4D4D8] bg-white font-mono text-xs text-right"
            />
            <button
              type="submit"
              data-testid="add-promo-code-btn"
              className="px-3 py-1.5 rounded-lg bg-[#09090B] text-white text-xs font-semibold whitespace-nowrap"
            >
              Add
            </button>
          </div>
        </form>
      </div>

      {toast && (
        <div
          role="status"
          className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2 text-xs"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </section>
  );
}
