import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  MessageSquareQuote,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import { useSecurityStore } from '../../store/useSecurityStore';
import { calculateDashboardKpis, formatINR } from '../../utils/hotelLogic';
import { detectOperationalAnomalies } from '../../utils/enterpriseUpgradeEngine';

export interface ExecutiveBriefingResult {
  headline: string;
  executiveSummary: string;
  revenueOpportunities: string[];
  anomalyAlerts: string[];
  recommendedActions: string[];
}

/** Shared Gemini AI Executive Copilot, Review Responder & Multilingual Concierge Desk. */
export function AiCopilotWorkspace({ demoMode = false }: { demoMode?: boolean }) {
  const { state } = useAurestaStore();
  const { getAuthHeaders } = useSecurityStore();
  const prop = state.propertyConfig;
  const kpis = useMemo(() => calculateDashboardKpis(state, state.businessDate), [state]);
  const anomalies = useMemo(() => detectOperationalAnomalies(state), [state]);

  const [aiBriefing, setAiBriefing] = useState<ExecutiveBriefingResult | null>(() =>
    demoMode
      ? {
          headline: `${prop.hotelName} · Occupancy ${kpis.occupancyPct}% with Strong Direct Mix`,
          executiveSummary: `ADR stands at ${formatINR(kpis.adr)} (RevPAR ${formatINR(kpis.revpar)}) with ${formatINR(kpis.totalRevenue)} realized revenue today across Rooms, F&B, and Banquet.`,
          revenueOpportunities: [
            `Activate +10% weekend dynamic yield across remaining Deluxe & Executive suites.`,
            `Promote Room QR in-room dining specials during 7 PM–10 PM peak window.`,
          ],
          anomalyAlerts: anomalies.map((a) => a.message),
          recommendedActions: [
            `Clear ${state.rooms.filter((r) => r.status === 'housekeeping').length} dirty rooms ahead of 2 PM check-in wave.`,
            `Verify open room-service KOT postings before running midnight Night Audit.`,
          ],
        }
      : null
  );
  const [aiBriefingLoading, setAiBriefingLoading] = useState(false);
  const [aiBriefingError, setAiBriefingError] = useState<string | null>(null);

  const [revGuest, setRevGuest] = useState('Ananya Chatterjee');
  const [revPlatform, setRevPlatform] = useState('Google Reviews');
  const [revRating, setRevRating] = useState(5);
  const [revLang, setRevLang] = useState('English');
  const [revText, setRevText] = useState(
    'Wonderful hospitality, spotless rooms, and the evening dinner at the restaurant was unforgettable. Quick check-in too!'
  );
  const [revReply, setRevReply] = useState<string | null>(() =>
    demoMode
      ? `Warm greetings ${revGuest}! Thank you for your ${revRating}-star review on ${revPlatform}. Our team at ${prop.hotelName} is delighted you loved the dining and smooth check-in. We look forward to welcoming you back!`
      : null
  );
  const [revLoading, setRevLoading] = useState(false);
  const [revError, setRevError] = useState<string | null>(null);

  const [conciergeQ, setConciergeQ] = useState('');
  const [conciergeLang, setConciergeLang] = useState('English');
  const [conciergeReply, setConciergeReply] = useState<string | null>(null);
  const [conciergeLoading, setConciergeLoading] = useState(false);
  const [conciergeError, setConciergeError] = useState<string | null>(null);

  const handleGenerateBriefing = async () => {
    if (demoMode) {
      setAiBriefing({
        headline: `${prop.hotelName} Live Executive Synthesis · ${kpis.occupancyPct}% Occ`,
        executiveSummary: `Current ADR is ${formatINR(kpis.adr)}, RevPAR ${formatINR(kpis.revpar)}, and collected daily revenue is ${formatINR(kpis.totalRevenue)}. ${anomalies.length} policy item(s) flagged for review.`,
        revenueOpportunities: [
          `Push corporate package upgrades for ${prop.banquetVenueName || 'Banquet Hall'} bookings.`,
          `Trigger pre-arrival WhatsApp room upgrade offers for reserved suites.`,
        ],
        anomalyAlerts: anomalies.map((a) => a.message),
        recommendedActions: [
          `Settle ${state.kots.filter((k) => !k.settled).length} open KOTs and verify FRRO international check-ins.`,
        ],
      });
      return;
    }

    setAiBriefingLoading(true);
    setAiBriefingError(null);
    try {
      const pendingBalances = state.rooms.reduce((sum, r) => {
        if (r.status !== 'occupied' || !r.currentGuest) return sum;
        const charges = r.folioCharges.reduce((s, c) => s + c.total, 0);
        return sum + Math.max(0, charges - r.currentGuest.advancePaid);
      }, 0);

      const res = await fetch('/api/ai/executive-briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          hotelName: prop.hotelName,
          businessDate: state.businessDate,
          occupancyPct: kpis.occupancyPct,
          adr: kpis.adr,
          revpar: kpis.revpar,
          todayRevenue: kpis.totalRevenue,
          openKots: state.kots.filter((k) => !k.settled).length,
          dirtyRooms: state.rooms.filter((r) => r.status === 'housekeeping').length,
          lowStockCount: state.inventory.filter((i) => i.stock <= i.reorderLevel).length,
          pendingBalances,
          anomalies: anomalies.map((a) => a.message),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiBriefingError(data.error || 'Unable to generate AI briefing.');
      } else {
        setAiBriefing(data.briefing);
      }
    } catch {
      setAiBriefingError('Network error reaching /api/ai/executive-briefing.');
    } finally {
      setAiBriefingLoading(false);
    }
  };

  const handleDraftReviewReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (demoMode) {
      setRevReply(
        `Namaste ${revGuest}! Thank you for your thoughtful ${revRating}/5 review on ${revPlatform}. Our General Management and ${prop.primaryOutletName || 'culinary'} team at ${prop.hotelName} truly appreciate your kind words.`
      );
      return;
    }
    setRevLoading(true);
    setRevError(null);
    try {
      const res = await fetch('/api/ai/review-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          hotelName: prop.hotelName,
          primaryOutletName: prop.primaryOutletName || 'our restaurant',
          guestName: revGuest,
          platform: revPlatform,
          rating: revRating,
          language: revLang,
          tone: 'Warm & Executive',
          reviewText: revText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRevError(data.error || 'Could not generate review reply.');
      } else {
        setRevReply(data.reply);
      }
    } catch {
      setRevError('Network error reaching /api/ai/review-reply.');
    } finally {
      setRevLoading(false);
    }
  };

  const handleAskConcierge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!conciergeQ.trim()) return;
    if (demoMode) {
      setConciergeReply(
        `[${conciergeLang} Demo Preview] At ${prop.hotelName}, standard check-in begins at ${prop.checkInTime} and check-out is at ${prop.checkOutTime}. Dining is served at ${prop.primaryOutletName || 'The Grand Kitchen'}.`
      );
      return;
    }
    setConciergeLoading(true);
    setConciergeError(null);
    try {
      const propertyContext = `Hotel: ${prop.hotelName}, City: ${prop.city}, Check-in: ${prop.checkInTime}, Check-out: ${prop.checkOutTime}, Dining: ${prop.primaryOutletName || 'Main Restaurant'} & ${prop.loungeOutletName || 'Lounge'}, Banquet: ${prop.banquetVenueName || 'Grand Ballroom'}, Rooms: ${state.roomCategories.map((c) => `${c.name} (INR ${c.tariff})`).join(', ')}.`;
      const res = await fetch('/api/ai/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hotelName: prop.hotelName,
          roomNumber: 'Front Desk Copilot',
          language: conciergeLang,
          message: conciergeQ,
          propertyContext,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setConciergeError(data.error || 'Concierge request failed.');
      } else {
        setConciergeReply(data.reply);
      }
    } catch {
      setConciergeError('Network error reaching /api/ai/concierge.');
    } finally {
      setConciergeLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <section className="xl:col-span-7 erp-panel p-5 space-y-4" data-testid="ai-briefing-panel">
        <div className="border-b border-[#E4E4E7] pb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#09090B] flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              Executive AI Daily Briefing &amp; Anomaly Radar
            </h2>
            <p className="text-[11px] text-[#71717A] mt-0.5">
              Live server-side Gemini synthesis grounded in {prop.hotelName}&rsquo;s real-time ERP numbers.
            </p>
          </div>
          <button
            type="button"
            data-testid="generate-ai-briefing-btn"
            disabled={aiBriefingLoading}
            onClick={handleGenerateBriefing}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#09090B] text-white text-xs font-medium hover:bg-[#27272A] disabled:opacity-60"
          >
            {aiBriefingLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            Generate Daily Briefing
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
            Deterministic Anomaly &amp; Policy Audit ({anomalies.length} flags)
          </p>
          {anomalies.length === 0 ? (
            <div className="p-3 rounded border border-emerald-200 bg-emerald-50/70 text-xs text-emerald-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              All POS discounts, folio balances, FRRO filings, and stock pars are within policy.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {anomalies.map((item) => (
                <div
                  key={item.id}
                  className={`p-2.5 rounded border text-xs ${
                    item.severity === 'high'
                      ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                      : 'bg-amber-50/70 border-amber-200 text-amber-950'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase font-semibold">
                    <AlertTriangle className="w-3 h-3" />
                    {item.category}
                  </div>
                  <p className="mt-1 leading-snug">{item.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {aiBriefingError && (
          <div role="alert" className="p-3 rounded border border-rose-200 bg-rose-50 text-xs text-rose-900">
            {aiBriefingError}
          </div>
        )}

        {aiBriefing && (
          <div className="p-4 rounded border border-[#D4D4D8] bg-[#FAFAFA] space-y-3 text-xs">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                GM Executive Summary
              </p>
              <h3 className="text-sm font-semibold text-[#09090B] mt-0.5">{aiBriefing.headline}</h3>
              <p className="text-[#27272A] mt-1 leading-relaxed">{aiBriefing.executiveSummary}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded bg-white border border-[#E4E4E7]">
                <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-700 font-semibold">
                  Revenue Opportunities
                </p>
                <ul className="mt-1.5 space-y-1 text-[#27272A] list-disc pl-4">
                  {aiBriefing.revenueOpportunities.map((op, i) => (
                    <li key={i}>{op}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3 rounded bg-white border border-[#E4E4E7]">
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#09090B] font-semibold">
                  Shift Priorities
                </p>
                <ul className="mt-1.5 space-y-1 text-[#27272A] list-disc pl-4">
                  {aiBriefing.recommendedActions.map((act, i) => (
                    <li key={i}>{act}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="xl:col-span-5 space-y-5">
        <section className="erp-panel p-5 space-y-3.5" data-testid="ai-review-responder">
          <div className="border-b border-[#E4E4E7] pb-2.5">
            <h2 className="text-sm font-semibold text-[#09090B] flex items-center gap-1.5">
              <MessageSquareQuote className="w-4 h-4" />
              AI Guest Review Responder
            </h2>
            <p className="text-[11px] text-[#71717A]">
              Draft white-labeled replies for Google, TripAdvisor &amp; MakeMyTrip reviews.
            </p>
          </div>

          <form onSubmit={handleDraftReviewReply} className="space-y-2.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={revGuest}
                onChange={(e) => setRevGuest(e.target.value)}
                placeholder="Guest Name"
                className="px-2.5 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
              />
              <select
                value={revPlatform}
                onChange={(e) => setRevPlatform(e.target.value)}
                className="px-2 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
              >
                <option value="Google Reviews">Google Reviews</option>
                <option value="MakeMyTrip">MakeMyTrip</option>
                <option value="TripAdvisor">TripAdvisor</option>
                <option value="Booking.com">Booking.com</option>
              </select>
              <select
                value={revLang}
                onChange={(e) => setRevLang(e.target.value)}
                className="px-2 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
              >
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
                <option value="Bengali">Bengali</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={revText}
              onChange={(e) => setRevText(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
            />
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-[#52525B]">
                Rating:
                <select
                  value={revRating}
                  onChange={(e) => setRevRating(Number(e.target.value))}
                  className="px-2 py-1 rounded border border-[#D4D4D8] bg-white font-mono"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} / 5
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={revLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#09090B] text-white font-medium hover:bg-[#27272A] disabled:opacity-60"
              >
                {revLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Draft Reply'}
              </button>
            </div>
          </form>

          {revError && <p className="text-xs text-rose-700">{revError}</p>}
          {revReply && (
            <div className="p-3 rounded bg-[#FAFAFA] border border-[#D4D4D8] text-xs text-[#27272A] leading-relaxed">
              {revReply}
            </div>
          )}
        </section>

        <section className="erp-panel p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#09090B]">
              Multilingual AI Concierge Desk
            </h2>
            <select
              value={conciergeLang}
              onChange={(e) => setConciergeLang(e.target.value)}
              className="px-2 py-1 rounded border border-[#D4D4D8] bg-[#FAFAFA] text-[11px]"
            >
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
              <option value="Bengali">Bengali</option>
            </select>
          </div>
          <form onSubmit={handleAskConcierge} className="flex gap-2 text-xs">
            <input
              type="text"
              placeholder="Ask about check-in, outlets, tariff, or guest requests..."
              value={conciergeQ}
              onChange={(e) => setConciergeQ(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
            />
            <button
              type="submit"
              disabled={conciergeLoading}
              className="px-3 py-1.5 rounded bg-[#09090B] text-white font-medium hover:bg-[#27272A] disabled:opacity-60"
            >
              {conciergeLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Ask'}
            </button>
          </form>
          {conciergeError && <p className="text-xs text-rose-700">{conciergeError}</p>}
          {conciergeReply && (
            <div className="p-3 rounded bg-[#FAFAFA] border border-[#D4D4D8] text-xs text-[#27272A]">
              {conciergeReply}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
