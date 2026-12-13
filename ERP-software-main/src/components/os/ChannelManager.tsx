import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  DownloadCloud,
  Globe,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import { formatINR, getAvailableCountByCategory } from '../../utils/hotelLogic';
import { evaluateDynamicPricingRules } from '../../utils/enterpriseUpgradeEngine';
import { DynamicRevenuePricingPanel } from './DynamicRevenuePricingPanel';

export function ChannelManager() {
  const {
    state,
    toggleOtaChannel,
    updateRatePlan,
    pushRatesToChannels,
    simulateOtaBooking,
  } = useAurestaStore();

  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [ruleWeekendBoost, setRuleWeekendBoost] = useState(false);

  const liveOccupancyPct = useMemo(() => {
    const occ = state.rooms.filter((r) => r.status === 'occupied' || r.status === 'reserved').length;
    return state.rooms.length > 0 ? Math.round((occ / state.rooms.length) * 100) : 0;
  }, [state.rooms]);

  const dynamicPricing = useMemo(
    () =>
      evaluateDynamicPricingRules({
        occupancyPct: liveOccupancyPct,
        isWeekend: ruleWeekendBoost,
        categories: state.roomCategories,
      }),
    [liveOccupancyPct, ruleWeekendBoost, state.roomCategories]
  );

  const handleApplyDynamicRules = () => {
    for (const item of dynamicPricing.categoryRates) {
      updateRatePlan(item.categoryId, { rackRate: item.recommendedRate });
    }
    pushRatesToChannels();
    setBannerMessage(
      `Applied "${dynamicPricing.bandLabel}" (${dynamicPricing.totalDeltaPct >= 0 ? '+' : ''}${dynamicPricing.totalDeltaPct}%) and pushed updated BAR rates to all active OTAs.`
    );
  };

  const channelSummary = useMemo(() => {
    const active = state.channels.filter((c) => c.active && !c.stopSell).length;
    const totalBookings = state.channels.reduce((s, c) => s + c.bookingsThisMonth, 0);
    const totalRev = state.channels.reduce((s, c) => s + c.revenueThisMonth, 0);
    const vacantTotal = state.rooms.filter((r) => r.status === 'vacant_clean').length;
    return { active, totalBookings, totalRev, vacantTotal };
  }, [state.channels, state.rooms]);

  const handleBulkPush = () => {
    pushRatesToChannels();
    setBannerMessage(
      `ARI Push Complete: Synced ${channelSummary.vacantTotal} vacant rooms & dynamic BAR rates across ${channelSummary.active} connected channels.`
    );
  };

  const handleSimulateOta = (channelId: string, channelName: string) => {
    const res = simulateOtaBooking(channelId);
    if (res) {
      setBannerMessage(
        `2-Way XML Pull: ${channelName} booked ${res.roomName} (Room ${res.roomNumber} · Ref ${res.bookingId} · ${formatINR(res.grandTotal)}) — locked on Front Desk Rack!`
      );
    } else {
      setBannerMessage('No Vacant Clean rooms currently available to allocate an OTA reservation.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Software Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#E4E4E7]">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold text-[#09090B] tracking-tight">Channel Manager</h1>
          <span className="font-mono text-xs text-[#71717A] tabular-nums">
            {channelSummary.active}/{state.channels.length} channels active
          </span>
        </div>

        <button
          type="button"
          data-testid="push-ari-btn"
          onClick={handleBulkPush}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] transition-colors text-xs font-medium whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Push Rates &amp; Inventory
        </button>
      </div>

      {bannerMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 text-xs text-emerald-800 flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{bannerMessage}</span>
        </div>
      )}

      {/* #5 Dynamic Revenue & Smart BAR Pricing Engine */}
      <DynamicRevenuePricingPanel />

      {/* Channel KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#D4D4D8] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B]">Live Selling Channels</p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {channelSummary.active}
            <span className="text-base text-[#71717A]">/{state.channels.length}</span>
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#52525B]">
            Live Sellable Inventory
          </p>
          <p className="font-serif text-3xl text-emerald-700 mt-1 tabular-nums">
            {channelSummary.vacantTotal} Rooms
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#52525B]">
            MTD Channel Bookings
          </p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {channelSummary.totalBookings}
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#52525B]">
            MTD Channel Gross Volume
          </p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {formatINR(channelSummary.totalRev)}
          </p>
        </div>
      </div>

      {/* Connected OTA & Direct Channels Table */}
      <div className="bg-white border border-[#D4D4D8] overflow-x-auto">
        <div className="px-5 py-4 border-b border-[#E4E4E7] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#09090B]" />
            <h3 className="font-serif text-xl text-[#09090B]">
              Connected Distribution Channels (2-Way XML)
            </h3>
          </div>
          <span className="text-xs text-[#71717A]">
            Instant inventory lock prevents overbooking
          </span>
        </div>

        <table className="w-full text-xs text-left">
          <thead>
            <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] uppercase tracking-wider">
              <th className="p-3.5">Channel</th>
              <th className="p-3.5 text-right">Commission</th>
              <th className="p-3.5 text-right">Rate Markup</th>
              <th className="p-3.5 text-right">MTD Volume</th>
              <th className="p-3.5">Connection / Stop-Sell</th>
              <th className="p-3.5 text-right">2-Way Test</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E4E7] tabular-nums">
            {state.channels.map((ch) => (
              <tr key={ch.id} className="hover:bg-[#F4F4F5]">
                <td className="p-3.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] px-1.5 py-0.5 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]">
                      {ch.code}
                    </span>
                    <span className="text-sm font-medium text-[#09090B]">{ch.name}</span>
                  </div>
                  <p className="text-[11px] text-[#71717A] mt-0.5">
                    Last ARI sync: {ch.lastSyncedAt}
                  </p>
                </td>
                <td className="p-3.5 text-right font-mono">
                  <span className={ch.commissionPct === 0 ? 'text-emerald-700 font-semibold' : 'text-[#27272A]'}>
                    {ch.commissionPct}%
                  </span>
                </td>
                <td className="p-3.5 text-right font-mono text-[#27272A]">
                  {ch.rateParityMarkupPct > 0 ? `+${ch.rateParityMarkupPct}%` : `${ch.rateParityMarkupPct}%`}
                </td>
                <td className="p-3.5 text-right font-mono">
                  <p className="text-[#09090B]">{formatINR(ch.revenueThisMonth)}</p>
                  <p className="text-[10px] text-[#71717A]">{ch.bookingsThisMonth} bookings</p>
                </td>
                <td className="p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleOtaChannel(ch.id, 'active')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border ${
                        ch.active
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {ch.active ? <PlayCircle className="w-3 h-3" /> : <PauseCircle className="w-3 h-3" />}
                      {ch.active ? 'Connected' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleOtaChannel(ch.id, 'stopSell')}
                      className={`px-2.5 py-1 text-[11px] border ${
                        ch.stopSell
                          ? 'bg-rose-50 border-rose-300 text-rose-800 font-semibold'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B] hover:border-red-400/50'
                      }`}
                    >
                      {ch.stopSell ? 'STOP-SELL ON' : 'Selling Open'}
                    </button>
                  </div>
                </td>
                <td className="p-3.5 text-right">
                  <button
                    type="button"
                    data-testid={`simulate-ota-${ch.code}`}
                    disabled={!ch.active || ch.stopSell}
                    onClick={() => handleSimulateOta(ch.id, ch.name)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F4F5] border border-[#09090B]/45 text-[#09090B] hover:bg-[#09090B] hover:text-white disabled:opacity-35 transition-colors text-[11px] font-semibold uppercase tracking-wider"
                  >
                    <DownloadCloud className="w-3.5 h-3.5" />
                    Pull OTA Booking
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Dynamic Rate Plans & Meal Plan Supplement Manager */}
      <div className="bg-white border border-[#D4D4D8] p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#09090B]" />
            <h3 className="font-serif text-xl text-[#09090B]">
              Dynamic BAR Rate Plans &amp; Meal Supplements (EP / CP / MAP / AP)
            </h3>
          </div>
          <span className="text-xs text-[#52525B]">
            Changes sync immediately to Front Desk &amp; Booking Engine
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {state.ratePlans.map((rp) => {
            const cat = state.roomCategories.find((c) => c.id === rp.categoryId);
            const avail = getAvailableCountByCategory(state.rooms, rp.categoryId);
            return (
              <div
                key={rp.categoryId}
                className="bg-[#FAFAFA] border border-[#E4E4E7] p-4 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-2.5">
                  <div>
                    <p className="font-serif text-lg text-[#09090B]">{cat?.name}</p>
                    <p className="text-[11px] text-[#71717A]">
                      Live Available: <span className="text-emerald-700 font-mono">{avail} Suites</span>
                    </p>
                  </div>
                  <span className="font-mono text-sm text-[#09090B] font-semibold tabular-nums">
                    {formatINR(rp.rackRate)}/N
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-[#52525B] mb-1">BAR Rack ₹</label>
                    <input
                      type="number"
                      aria-label={`Rack rate for ${cat?.name}`}
                      value={rp.rackRate}
                      onChange={(e) =>
                        updateRatePlan(rp.categoryId, {
                          rackRate: Math.max(1000, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-[#09090B] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#52525B] mb-1">Weekend Surge %</label>
                    <input
                      type="number"
                      aria-label={`Weekend surge for ${cat?.name}`}
                      value={rp.weekendSurgePct}
                      onChange={(e) =>
                        updateRatePlan(rp.categoryId, {
                          weekendSurgePct: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-[#09090B] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#52525B] mb-1">Corp Disc %</label>
                    <input
                      type="number"
                      aria-label={`Corporate discount for ${cat?.name}`}
                      value={rp.corporateDiscountPct}
                      onChange={(e) =>
                        updateRatePlan(rp.categoryId, {
                          corporateDiscountPct: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-[#09090B] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#52525B] mb-1">CP (B&amp;B) +₹</label>
                    <input
                      type="number"
                      value={rp.cpSupplement}
                      onChange={(e) =>
                        updateRatePlan(rp.categoryId, {
                          cpSupplement: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-[#E4E4E7] text-[#09090B] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#52525B] mb-1">MAP +₹</label>
                    <input
                      type="number"
                      value={rp.mapSupplement}
                      onChange={(e) =>
                        updateRatePlan(rp.categoryId, {
                          mapSupplement: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-[#E4E4E7] text-[#09090B] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#52525B] mb-1">AP (All) +₹</label>
                    <input
                      type="number"
                      value={rp.apSupplement}
                      onChange={(e) =>
                        updateRatePlan(rp.categoryId, {
                          apSupplement: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-[#E4E4E7] text-[#09090B] font-mono"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Dynamic Pricing Rules Engine */}
      <div
        data-testid="dynamic-pricing-rules-panel"
        className="bg-white border border-[#D4D4D8] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#71717A] font-mono">
              Automated Yield Rules Engine
            </p>
            <h3 className="text-base font-semibold text-[#09090B] mt-0.5">
              {dynamicPricing.bandLabel} · Live Occupancy {liveOccupancyPct}%
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[#27272A]">
              <input
                type="checkbox"
                checked={ruleWeekendBoost}
                onChange={(e) => setRuleWeekendBoost(e.target.checked)}
                className="accent-[#09090B]"
              />
              Weekend / Event Surge (+10%)
            </label>
            <button
              type="button"
              data-testid="apply-dynamic-pricing-btn"
              onClick={handleApplyDynamicRules}
              className="px-3.5 py-1.5 rounded bg-[#09090B] text-white font-medium hover:bg-[#27272A]"
            >
              Apply Rules ({dynamicPricing.totalDeltaPct >= 0 ? '+' : ''}
              {dynamicPricing.totalDeltaPct}%) &amp; Push
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {dynamicPricing.categoryRates.map((row) => (
            <div key={row.categoryId} className="p-3 rounded border border-[#E4E4E7] bg-[#FAFAFA]">
              <p className="font-semibold text-[#09090B]">{row.name}</p>
              <div className="mt-2 flex items-baseline justify-between font-mono tabular-nums">
                <span className="text-[#71717A] line-through">{formatINR(row.currentRate)}</span>
                <span className="text-sm font-semibold text-[#09090B]">
                  {formatINR(row.recommendedRate)}
                </span>
              </div>
              <p
                className={`font-mono text-[10px] mt-1 ${
                  row.deltaAmount >= 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {row.deltaAmount >= 0 ? '+' : ''}
                {formatINR(row.deltaAmount)} / night
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
