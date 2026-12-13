import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock,
  Layers,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { ManagedSaasTenant } from '../../utils/saasPricingEngine';
import {
  FEATURE_UNLOCK_CATALOG,
  isAlwaysUnlockedFeature,
  LockableFeatureKey,
} from '../../utils/featurePaywallEngine';
import {
  ERP_SUBSCRIPTION_TIERS,
  getRecommendedTierForServiceCount,
  getTierSpec,
  normalizeSubscriptionTier,
} from '../../utils/erpSubscriptionTiers';
import { formatINR } from '../../utils/hotelLogic';
import { evaluateTenantPortfolioHealth } from '../../utils/flagshipUpgradesEngine';

interface DeveloperPortfolioDeckProps {
  tenants: ManagedSaasTenant[];
  onSelectHotelAccess: (tenantId: string) => void;
  onApplyCustomBundle: (
    tenantId: string,
    selectedKeys: LockableFeatureKey[]
  ) => Promise<void>;
}

export function DeveloperPortfolioDeck({
  tenants,
  onSelectHotelAccess,
  onApplyCustomBundle,
}: DeveloperPortfolioDeckProps) {
  const [bundleTargetId, setBundleTargetId] = useState<string>(tenants[0]?.id || 'saas-t-101');
  const [bundleKeys, setBundleKeys] = useState<LockableFeatureKey[]>([
    'rooms',
    'pos',
    'housekeeping',
  ]);
  const [applying, setApplying] = useState(false);
  const [bundleMsg, setBundleMsg] = useState<string | null>(null);

  const healthCards = useMemo(
    () =>
      tenants.map((t) => ({
        tenant: t,
        health: evaluateTenantPortfolioHealth({
          id: t.id,
          status: t.status,
          renewalDate: t.renewalDate,
          unlockedFeatureCount: t.unlockedFeatureCount,
          totalFeatureCount: t.totalFeatureCount,
          mau: t.usage.monthlyActiveUsers,
          storageGb: Math.round((t.usage.storageMb / 1024) * 10) / 10,
        }),
      })),
    [tenants]
  );

  // 3-Tier Subscription Distribution & Monthly Recurring Revenue
  const tierDistributionBars = useMemo(() => {
    const counts: Record<'starter' | 'growth' | 'enterprise', number> = {
      starter: 0,
      growth: 0,
      enterprise: 0,
    };
    for (const t of tenants) {
      const normalized = normalizeSubscriptionTier(t.tier);
      counts[normalized] += 1;
    }
    const maxMrr = Math.max(
      1,
      ...ERP_SUBSCRIPTION_TIERS.map((tier) => tier.monthlyPriceInr * Math.max(1, counts[tier.id]))
    );
    return ERP_SUBSCRIPTION_TIERS.map((tier) => {
      const propertyCount = counts[tier.id];
      const tierMrr = tier.monthlyPriceInr * propertyCount;
      const pct = propertyCount === 0 ? 10 : Math.max(18, Math.round((tierMrr / maxMrr) * 100));
      return {
        tier,
        propertyCount,
        tierMrr,
        pct,
      };
    });
  }, [tenants]);

  const selectableBundleCount = useMemo(
    () => bundleKeys.filter((k) => !isAlwaysUnlockedFeature(k)).length,
    [bundleKeys]
  );
  const recommendedTierSpec = useMemo(
    () => getTierSpec(getRecommendedTierForServiceCount(selectableBundleCount)),
    [selectableBundleCount]
  );

  const toggleBundleKey = (key: LockableFeatureKey) => {
    if (isAlwaysUnlockedFeature(key)) return;
    setBundleKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleApplyBundle = async () => {
    const targetId = bundleTargetId || tenants[0]?.id;
    if (!targetId) return;
    setApplying(true);
    setBundleMsg(null);
    try {
      await onApplyCustomBundle(targetId, bundleKeys);
      const hotel = tenants.find((t) => t.id === targetId);
      setBundleMsg(
        `Applied ${bundleKeys.length} active services (${recommendedTierSpec.name} tier fit) to ${hotel?.businessName || targetId}.`
      );
    } finally {
      setApplying(false);
    }
  };

  return (
    <section data-testid="dev-portfolio-deck" className="space-y-4 text-xs">
      {/* Row 1: Visual Hotel Health & Live Sync Pulse Cards */}
      <div className="ios-glass-panel p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#09090B] flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-700" />
              Portfolio Health &amp; Live Sync Pulse
            </h2>
            <p className="text-[11px] text-[#52525B] mt-0.5">
              Live property health scores, renewal countdowns, and module adoption bars · Click any
              hotel to manage tier &amp; services
            </p>
          </div>
          <span className="font-mono text-[11px] text-emerald-800 inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            {tenants.length} Connected Properties
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {healthCards.map(({ tenant, health }) => (
            <button
              key={tenant.id}
              type="button"
              data-testid={`dev-health-card-${tenant.id}`}
              onClick={() => onSelectHotelAccess(tenant.id)}
              className="p-3 rounded-2xl bg-white/80 border border-white/90 hover:border-[#09090B] text-left transition-all hover:-translate-y-0.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-800">
                  <Wifi className="w-3 h-3 text-emerald-600" />
                  {health.syncStatus}
                </span>
                <span
                  className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                    health.healthGrade === 'Healthy'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : health.healthGrade === 'Watch'
                        ? 'bg-amber-50 text-amber-900 border border-amber-200'
                        : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  {health.healthScore}/100
                </span>
              </div>

              <div className="min-w-0">
                <p className="font-semibold text-[#09090B] truncate">{tenant.businessName}</p>
                <p className="text-[10px] text-[#71717A] font-mono inline-flex items-center gap-1 mt-0.5 tabular-nums">
                  <Clock className="w-3 h-3" />
                  {health.daysToRenewal >= 0
                    ? `Renews in ${health.daysToRenewal}d`
                    : `Overdue ${Math.abs(health.daysToRenewal)}d`}
                </p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between font-mono text-[10px] text-[#52525B] tabular-nums">
                  <span>Services</span>
                  <span>
                    {tenant.unlockedFeatureCount ?? 1}/{tenant.totalFeatureCount ?? 16} ({health.adoptionPct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-black/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#09090B] transition-all"
                    style={{ width: `${Math.max(8, health.adoptionPct)}%` }}
                  />
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Row 2: 3-Tier Subscription Distribution + Visual Service Selector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 5 Cols: 3-Tier Subscription Distribution */}
        <div
          data-testid="dev-tier-distribution-bars"
          className="lg:col-span-5 ios-glass-panel p-4 sm:p-5 space-y-3"
        >
          <div>
            <h3 className="text-sm font-semibold text-[#09090B] flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#09090B]" />
              3-Tier Subscription Distribution
            </h3>
            <p className="text-[11px] text-[#52525B] mt-0.5">
              Active properties &amp; recurring tier revenue across Starter, Growth &amp; Enterprise
            </p>
          </div>

          <div className="space-y-3">
            {tierDistributionBars.map(({ tier, propertyCount, tierMrr, pct }) => (
              <div key={tier.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <div>
                    <span className="font-semibold text-[#09090B]">{tier.name}</span>
                    <span className="text-[#71717A] ml-1.5 font-mono text-[10px]">
                      ({tier.allServicesIncluded ? 'All 16 services' : `PMS + ${tier.maxSelectableServices} picks`})
                    </span>
                  </div>
                  <span className="font-mono text-[#52525B]">
                    {propertyCount} hotel{propertyCount === 1 ? '' : 's'} ·{' '}
                    <strong className="text-[#09090B]">{formatINR(tierMrr)}/mo</strong>
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-black/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#09090B] to-emerald-700"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-[10px] font-mono text-[#71717A] tabular-nums">
                  Plan rate: {formatINR(tier.monthlyPriceInr)}/mo · Annual {formatINR(tier.annualMonthlyEquivalentInr)}/mo
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Right 7 Cols: Visual Service Selector (Zero Per-Service Pricing) */}
        <div
          data-testid="dev-bundle-builder"
          className="lg:col-span-7 ios-glass-panel p-4 sm:p-5 flex flex-col justify-between gap-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#09090B] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#09090B]" />
                Quick Hotel Service Assignment
              </h3>
              <p className="text-[11px] text-[#52525B] mt-0.5">
                Pick services to assign to any hotel · Front Office PMS always stays included
              </p>
            </div>

            <div className="text-right font-mono tabular-nums">
              <p className="text-xs font-bold text-[#09090B]">
                {recommendedTierSpec.name} Tier Fit ({formatINR(recommendedTierSpec.monthlyPriceInr)}/mo)
              </p>
              <p className="text-[10px] text-emerald-700">
                PMS + {selectableBundleCount} of 15 services picked
              </p>
            </div>
          </div>

          {/* Clickable Service Chips — Zero Per-Service Prices */}
          <div className="flex flex-wrap gap-1.5">
            {FEATURE_UNLOCK_CATALOG.map((spec) => {
              const alwaysOpen = isAlwaysUnlockedFeature(spec.key);
              const selected = alwaysOpen || bundleKeys.includes(spec.key);
              return (
                <button
                  key={spec.key}
                  type="button"
                  disabled={alwaysOpen}
                  data-testid={`dev-bundle-chip-${spec.key}`}
                  onClick={() => toggleBundleKey(spec.key)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition-all whitespace-nowrap ${
                    alwaysOpen
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900 cursor-default'
                      : selected
                        ? 'bg-[#09090B] text-white border-[#09090B]'
                        : 'bg-white/80 text-[#52525B] border-black/10 hover:border-[#09090B]'
                  }`}
                >
                  {spec.shortLabel}
                  {alwaysOpen ? ' · Always Included' : ''}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/10">
            <select
              value={bundleTargetId}
              onChange={(e) => setBundleTargetId(e.target.value)}
              aria-label="Target hotel for service assignment"
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[#D4D4D8] bg-white text-xs text-[#09090B]"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.licenseKey} · {t.businessName}
                </option>
              ))}
            </select>

            <button
              type="button"
              data-testid="dev-apply-bundle-btn"
              disabled={applying}
              onClick={() => void handleApplyBundle()}
              className="px-4 py-2 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {applying ? 'Applying Services…' : 'Assign Selected Services'}
            </button>
          </div>

          {bundleMsg && (
            <div
              role="status"
              data-testid="dev-bundle-applied-toast"
              className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2 text-xs"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>{bundleMsg}</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
