import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  Check,
  CheckCircle2,
  CreditCard,
  Layers,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import {
  computeTierPricingBreakdown,
  ERP_SUBSCRIPTION_TIERS,
  ERP_TIER_COMPARISON_ROWS,
  ErpSubscriptionTierId,
  formatTierDisplayName,
  getTierSpec,
  normalizeSubscriptionTier,
  SELECTABLE_SERVICE_KEYS,
  SubscriptionBillingCycle,
  validateServiceSelectionForTier,
} from '../../utils/erpSubscriptionTiers';
import {
  FEATURE_UNLOCK_CATALOG,
  getFeatureSpec,
  isAlwaysUnlockedFeature,
  LockableFeatureKey,
} from '../../utils/featurePaywallEngine';
import { formatINR } from '../../utils/hotelLogic';
import { useSecurityStore } from '../../store/useSecurityStore';

interface SubscriptionPlansViewProps {
  highlightedFeatureKey?: LockableFeatureKey;
  onServicesUpdated?: () => void;
  onOpenDeveloperMode?: () => void;
  onClose?: () => void;
  compact?: boolean;
}

const SERVICE_CATEGORIES: Array<'Core Operations' | 'Revenue & Guest' | 'Enterprise Add-On'> = [
  'Core Operations',
  'Revenue & Guest',
  'Enterprise Add-On',
];

const COMPARISON_CATEGORIES: Array<
  'Capacity & Scale' | 'Software Services' | 'Operations & Security' | 'Support & SLA'
> = ['Capacity & Scale', 'Software Services', 'Operations & Security', 'Support & SLA'];

export function SubscriptionPlansView({
  highlightedFeatureKey,
  onServicesUpdated,
  onClose,
  compact = false,
}: SubscriptionPlansViewProps) {
  const {
    activeHotel,
    hotelEntitlements,
    selectHotelServices,
    changeHotelSubscriptionTier,
    unlockFeatureViaPayment,
  } = useSecurityStore();

  const currentTierId: ErpSubscriptionTierId = normalizeSubscriptionTier(
    hotelEntitlements?.subscriptionTierId
  );
  const currentTierSpec = getTierSpec(currentTierId);
  const currentBillingCycle: SubscriptionBillingCycle =
    hotelEntitlements?.billingCycle === 'annual' ? 'annual' : 'monthly';

  const currentUnlockedSelectable = useMemo<LockableFeatureKey[]>(() => {
    const map = hotelEntitlements?.entitlements;
    if (!map) return [];
    return SELECTABLE_SERVICE_KEYS.filter((k) => Boolean(map[k]));
  }, [hotelEntitlements?.entitlements]);

  const [billingCycle, setBillingCycle] = useState<SubscriptionBillingCycle>(currentBillingCycle);
  const [draftServices, setDraftServices] = useState<LockableFeatureKey[]>(currentUnlockedSelectable);
  const [busyTierId, setBusyTierId] = useState<ErpSubscriptionTierId | null>(null);
  const [savingServices, setSavingServices] = useState(false);
  const [payingSingleKey, setPayingSingleKey] = useState<LockableFeatureKey | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setBillingCycle(currentBillingCycle);
  }, [currentBillingCycle]);

  useEffect(() => {
    setDraftServices(currentUnlockedSelectable);
  }, [currentUnlockedSelectable]);

  const validation = useMemo(
    () => validateServiceSelectionForTier(currentTierId, draftServices),
    [currentTierId, draftServices]
  );

  const hasUnsavedServiceChanges = useMemo(() => {
    if (currentTierSpec.allServicesIncluded) return false;
    if (draftServices.length !== currentUnlockedSelectable.length) return true;
    const savedSet = new Set(currentUnlockedSelectable);
    return draftServices.some((k) => !savedSet.has(k));
  }, [currentTierSpec.allServicesIncluded, draftServices, currentUnlockedSelectable]);

  const toggleService = (key: LockableFeatureKey) => {
    if (isAlwaysUnlockedFeature(key) || currentTierSpec.allServicesIncluded) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setDraftServices((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSaveServices = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!validation.valid) {
      setErrorMessage(
        validation.error ||
          `You selected ${draftServices.length} services, which exceeds the ${currentTierSpec.name} limit of ${currentTierSpec.maxSelectableServices}.`
      );
      return;
    }
    setSavingServices(true);
    try {
      const res = await selectHotelServices(draftServices);
      if (!res.ok) {
        setErrorMessage(res.error || 'Could not update your selected services.');
        return;
      }
      setStatusMessage(
        `Saved ${draftServices.length} active service${draftServices.length === 1 ? '' : 's'} + Front Office PMS for ${activeHotel?.businessName || 'your property'}.`
      );
      onServicesUpdated?.();
    } finally {
      setSavingServices(false);
    }
  };

  const handleChangeTier = async (
    targetTierId: ErpSubscriptionTierId,
    servicesToCarry?: LockableFeatureKey[]
  ) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyTierId(targetTierId);
    try {
      const targetSpec = getTierSpec(targetTierId);
      const requestedServices = targetSpec.allServicesIncluded
        ? SELECTABLE_SERVICE_KEYS
        : (servicesToCarry ?? draftServices).slice(0, targetSpec.maxSelectableServices);

      const res = await changeHotelSubscriptionTier({
        tierId: targetTierId,
        billingCycle,
        selectedServices: requestedServices,
      });
      if (!res.ok) {
        setErrorMessage(res.error || 'Unable to update subscription tier.');
        return;
      }
      setStatusMessage(
        `${formatTierDisplayName(targetTierId)} (${billingCycle === 'annual' ? 'Annual' : 'Monthly'}) activated for ${activeHotel?.businessName || 'your property'}${res.receiptRef ? ` · Ref ${res.receiptRef}` : ''}.`
      );
      onServicesUpdated?.();
    } finally {
      setBusyTierId(null);
    }
  };

  const handlePaySingleService = async (key: LockableFeatureKey) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setPayingSingleKey(key);
    try {
      const spec = getFeatureSpec(key);
      const res = await unlockFeatureViaPayment(key, 'monthly', 'Razorpay');
      if (!res.ok) {
        setErrorMessage(res.error || `Unable to unlock ${spec.shortLabel}.`);
        return;
      }
      setStatusMessage(
        `Unlocked ${spec.shortLabel} (${formatINR(spec.monthlyPriceInr)}/mo)${res.receiptRef ? ` · Ref ${res.receiptRef}` : ''}.`
      );
      onServicesUpdated?.();
    } finally {
      setPayingSingleKey(null);
    }
  };

  const selectableCatalog = useMemo(
    () => FEATURE_UNLOCK_CATALOG.filter((s) => !isAlwaysUnlockedFeature(s.key)),
    []
  );

  const recommendedSpec = getTierSpec(validation.recommendedTierId);
  const currentTierPricing = computeTierPricingBreakdown(currentTierId, billingCycle);
  const starterPricing = computeTierPricingBreakdown('starter', billingCycle);
  const growthPricing = computeTierPricingBreakdown('growth', billingCycle);
  const enterprisePricing = computeTierPricingBreakdown('enterprise', billingCycle);

  return (
    <div
      data-testid="subscription-plans-view"
      className={`space-y-6 ${compact ? '' : 'max-w-6xl mx-auto'}`}
    >
      {/* Top Bar: Active Property Plan + Monthly/Annual Toggle */}
      <div className="ios-glass-panel p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-[0.16em] text-[#52525B]">
            <span>{activeHotel?.businessName || 'Active Property'}</span>
            <span>·</span>
            <span
              data-testid="active-subscription-tier-label"
              className="text-emerald-700 font-semibold tabular-nums"
            >
              {currentTierSpec.name} Plan ({formatINR(currentTierPricing.effectiveMonthlyInr)}/mo · {currentBillingCycle === 'annual' ? 'Annual' : 'Monthly'})
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#09090B]">
            Subscription Plans &amp; Services
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div
            role="group"
            aria-label="Billing cycle"
            className="inline-flex items-center p-1 rounded-xl bg-black/[0.05] border border-black/10"
          >
            <button
              type="button"
              data-testid="billing-cycle-monthly"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                billingCycle === 'monthly'
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              data-testid="billing-cycle-annual"
              onClick={() => setBillingCycle('annual')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                billingCycle === 'annual'
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              <span>Annual</span>
              <span
                className={`text-[10px] font-mono font-semibold ${
                  billingCycle === 'annual' ? 'text-emerald-400' : 'text-emerald-700'
                }`}
              >
                Save 20%
              </span>
            </button>
          </div>

          {onClose && (
            <button
              type="button"
              data-testid="close-plans-modal-btn"
              onClick={onClose}
              aria-label="Close subscription plans"
              className="p-2 rounded-xl border border-black/10 bg-white/80 hover:bg-white text-[#52525B] hover:text-[#09090B] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          data-testid="subscription-status-banner"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-900 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}
      {errorMessage && (
        <div
          role="alert"
          data-testid="subscription-error-banner"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-900"
        >
          {errorMessage}
        </div>
      )}

      {/* SECTION 1: 3-Tier Pricing Cards */}
      <div
        data-testid="three-tier-pricing-grid"
        className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-5 items-stretch"
      >
        {ERP_SUBSCRIPTION_TIERS.map((tier) => {
          const isCurrentPlan = currentTierId === tier.id;
          const isCurrentPlanAndCycle = isCurrentPlan && currentBillingCycle === billingCycle;
          const isHighlighted = tier.id === 'growth';
          const pricing = computeTierPricingBreakdown(tier.id, billingCycle);
          const isBusy = busyTierId === tier.id;

          let ctaLabel = `Select ${tier.name} · ${formatINR(pricing.effectiveMonthlyInr)}/mo`;
          if (isCurrentPlanAndCycle) {
            ctaLabel = `Current Active Plan (${formatINR(pricing.effectiveMonthlyInr)}/mo)`;
          } else if (isCurrentPlan) {
            ctaLabel = `Switch to ${billingCycle === 'annual' ? 'Annual' : 'Monthly'} (${formatINR(pricing.effectiveMonthlyInr)}/mo)`;
          } else if (
            (currentTierId === 'starter' && (tier.id === 'growth' || tier.id === 'enterprise')) ||
            (currentTierId === 'growth' && tier.id === 'enterprise')
          ) {
            ctaLabel = `Upgrade to ${tier.name} · ${formatINR(pricing.effectiveMonthlyInr)}/mo`;
          } else {
            ctaLabel = `Switch to ${tier.name} · ${formatINR(pricing.effectiveMonthlyInr)}/mo`;
          }

          return (
            <div
              key={tier.id}
              data-testid={`pricing-tier-card-${tier.id}`}
              className={`rounded-2xl border p-5 lg:p-6 flex flex-col justify-between transition-colors ${
                isHighlighted
                  ? 'bg-[#09090B] text-white border-[#09090B] shadow-lg'
                  : 'bg-white/90 backdrop-blur-md text-[#09090B] border-[#E4E4E7]'
              }`}
            >
              <div className="space-y-5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold tracking-tight">{tier.name}</h3>
                    {tier.badge ? (
                      <span className="text-[10px] font-mono uppercase tracking-[0.14em] px-2 py-0.5 border border-emerald-400/50 text-emerald-300">
                        {tier.badge}
                      </span>
                    ) : isCurrentPlan ? (
                      <span className="text-[10px] font-mono uppercase tracking-[0.14em] px-2 py-0.5 border border-emerald-600/30 text-emerald-700 bg-emerald-50">
                        Active
                      </span>
                    ) : null}
                  </div>
                  <p className={`text-xs ${isHighlighted ? 'text-white/70' : 'text-[#52525B]'}`}>
                    {tier.audience}
                  </p>
                </div>

                <div
                  className={`pb-5 border-b ${
                    isHighlighted ? 'border-white/15' : 'border-[#E4E4E7]'
                  }`}
                >
                  <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span
                      data-testid={`tier-price-${tier.id}`}
                      className="text-3xl font-bold tracking-tight"
                    >
                      {formatINR(pricing.effectiveMonthlyInr)}
                    </span>
                    <span
                      className={`text-xs ${isHighlighted ? 'text-white/60' : 'text-[#71717A]'}`}
                    >
                      / month
                    </span>
                  </div>
                  <p
                    className={`text-[11px] font-mono mt-1.5 tabular-nums ${
                      isHighlighted ? 'text-emerald-300' : 'text-emerald-700'
                    }`}
                  >
                    {billingCycle === 'annual'
                      ? `Billed ${formatINR(pricing.baseAmountInr)}/yr + GST (${formatINR(pricing.totalPayableInr)}) · Save ${formatINR(pricing.annualSavingsInr)}/yr`
                      : `Billed monthly + 18% GST (${formatINR(pricing.totalPayableInr)} total)`}
                  </p>
                </div>

                <div
                  className={`p-3.5 rounded-xl border ${
                    isHighlighted
                      ? 'bg-white/[0.06] border-white/15'
                      : 'bg-[#FAFAFA] border-[#E4E4E7]'
                  }`}
                >
                  <p
                    className={`text-[10px] font-mono uppercase tracking-[0.14em] ${
                      isHighlighted ? 'text-white/60' : 'text-[#71717A]'
                    }`}
                  >
                    Included Software Services
                  </p>
                  <p className="text-sm font-semibold mt-1">
                    {tier.allServicesIncluded
                      ? 'All 16 ERP Services Unlocked'
                      : `Front Office PMS + Pick any ${tier.maxSelectableServices} services`}
                  </p>
                  <p
                    className={`text-[11px] mt-1 font-mono ${
                      isHighlighted ? 'text-white/65' : 'text-[#52525B]'
                    }`}
                  >
                    {tier.maxRoomsLabel} · {tier.maxPropertiesLabel} · {tier.staffSeatsLabel}
                  </p>
                </div>

                <ul className="space-y-2.5 text-xs">
                  {tier.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isHighlighted ? 'text-emerald-400' : 'text-emerald-700'
                        }`}
                      />
                      <span className={isHighlighted ? 'text-white/90' : 'text-[#27272A]'}>
                        {item}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-6 mt-6 border-t border-current/10">
                <button
                  type="button"
                  data-testid={`select-tier-${tier.id}-btn`}
                  disabled={isCurrentPlanAndCycle || busyTierId !== null}
                  onClick={() => void handleChangeTier(tier.id)}
                  className={`w-full py-2.5 px-3.5 rounded-xl text-xs font-semibold uppercase tracking-[0.08em] inline-flex items-center justify-center gap-2 transition-colors text-center leading-snug disabled:opacity-50 ${
                    isHighlighted
                      ? 'bg-white text-[#09090B] hover:bg-emerald-50'
                      : isCurrentPlanAndCycle
                        ? 'bg-emerald-50 text-emerald-900 border border-emerald-300'
                        : 'bg-[#09090B] text-white hover:bg-[#27272A]'
                  }`}
                >
                  {isBusy ? (
                    'Updating Plan…'
                  ) : (
                    <>
                      <span>{ctaLabel}</span>
                      {!isCurrentPlanAndCycle && <ArrowRight className="w-3.5 h-3.5" />}
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* SECTION 2: Pick-Your-Services Selector With Section & Card Pricing */}
      <div data-testid="service-picker-section" className="ios-glass-panel p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-black/[0.08] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#09090B]" />
              <h3 className="text-base font-semibold text-[#09090B]">
                Pick the Services You Need
              </h3>
            </div>
            <p className="text-xs text-[#52525B]">
              {currentTierSpec.allServicesIncluded
                ? `Enterprise (${formatINR(currentTierPricing.effectiveMonthlyInr)}/mo) unlocks all 16 ERP modules.`
                : `${currentTierSpec.name} (${formatINR(currentTierPricing.effectiveMonthlyInr)}/mo) · Front Office PMS + up to ${currentTierSpec.maxSelectableServices} modules.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              data-testid="service-slots-counter"
              className="px-3.5 py-2 rounded-xl bg-white/85 border border-black/10 font-mono text-xs tabular-nums"
            >
              {currentTierSpec.allServicesIncluded ? (
                <span className="text-emerald-700 font-semibold">
                  15 / 15 Active · {formatINR(currentTierPricing.effectiveMonthlyInr)}/mo Plan
                </span>
              ) : (
                <>
                  <span
                    className={`font-bold ${
                      validation.valid ? 'text-[#09090B]' : 'text-rose-700'
                    }`}
                  >
                    {draftServices.length} / {currentTierSpec.maxSelectableServices}
                  </span>{' '}
                  <span className="text-[#52525B]">
                    slots ({validation.remainingSlots} open) · {formatINR(currentTierPricing.effectiveMonthlyInr)}/mo
                  </span>
                </>
              )}
            </div>

            {!currentTierSpec.allServicesIncluded && validation.valid && (
              <button
                type="button"
                data-testid="save-selected-services-btn"
                disabled={savingServices || !hasUnsavedServiceChanges}
                onClick={() => void handleSaveServices()}
                className="px-4 py-2 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold uppercase tracking-[0.1em] disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                {savingServices ? 'Saving Services…' : 'Save Selected Services'}
              </button>
            )}
          </div>
        </div>

        {/* Over-Limit Smart Upgrade Prompt */}
        {!currentTierSpec.allServicesIncluded && !validation.valid && (
          <div
            data-testid="service-limit-upgrade-banner"
            className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="space-y-0.5 text-amber-950">
              <p className="font-semibold">
                You picked {draftServices.length} services — {currentTierSpec.name} ({formatINR(currentTierPricing.effectiveMonthlyInr)}/mo) allows up to{' '}
                {currentTierSpec.maxSelectableServices}.
              </p>
              <p className="text-amber-900">
                Deselect {draftServices.length - currentTierSpec.maxSelectableServices} service
                {draftServices.length - currentTierSpec.maxSelectableServices === 1 ? '' : 's'} or
                upgrade to <strong>{recommendedSpec.name}</strong> ({formatINR(computeTierPricingBreakdown(recommendedSpec.id, billingCycle).effectiveMonthlyInr)}/mo ·{' '}
                {recommendedSpec.allServicesIncluded
                  ? 'All 16 services'
                  : `up to ${recommendedSpec.maxSelectableServices} services`}
                ) to activate immediately.
              </p>
            </div>
            <button
              type="button"
              data-testid="upgrade-for-selected-services-btn"
              disabled={busyTierId !== null}
              onClick={() => void handleChangeTier(recommendedSpec.id, draftServices)}
              className="px-4 py-2 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Upgrade to {recommendedSpec.name} ({formatINR(computeTierPricingBreakdown(recommendedSpec.id, billingCycle).effectiveMonthlyInr)}/mo)
            </button>
          </div>
        )}

        {/* Always-Included Foundation Strip */}
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/80 border border-emerald-300 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <BedDouble className="w-3.5 h-3.5" />
            </div>
            <p className="text-xs font-semibold text-emerald-950 truncate">
              Front Office PMS, Tape Chart &amp; Guest KYC Vault
            </p>
          </div>
          <span className="text-[10px] font-mono uppercase tracking-[0.14em] font-semibold text-emerald-800 whitespace-nowrap shrink-0">
            ₹0 · Always Included
          </span>
        </div>

        {/* Categorized Selectable Services Grid With Per-Category & Per-Service Pricing */}
        <div className="space-y-5">
          {SERVICE_CATEGORIES.map((category) => {
            const specs = selectableCatalog.filter((s) => s.category === category);
            const categoryMonthlySum = specs.reduce((acc, s) => acc + s.monthlyPriceInr, 0);
            const categoryOneTimeSum = specs.reduce((acc, s) => acc + s.oneTimePriceInr, 0);
            return (
              <div key={category} className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#52525B] font-semibold">
                    {category} ({specs.length})
                  </p>
                  <span className="text-[11px] font-mono text-[#09090B] bg-white/80 border border-black/10 px-2.5 py-0.5 rounded-lg tabular-nums">
                    {formatINR(categoryMonthlySum)}/mo · {formatINR(categoryOneTimeSum)} once
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {specs.map((spec) => {
                    const isSelected =
                      currentTierSpec.allServicesIncluded || draftServices.includes(spec.key);
                    const isHighlightedService = highlightedFeatureKey === spec.key;
                    const monthlyDisplay =
                      billingCycle === 'annual'
                        ? Math.round(spec.monthlyPriceInr * 0.8)
                        : spec.monthlyPriceInr;

                    return (
                      <div
                        key={spec.key}
                        className={`p-3.5 rounded-xl border transition-colors flex flex-col justify-between gap-2.5 ${
                          isSelected
                            ? 'bg-white border-[#09090B] ring-1 ring-[#09090B]'
                            : 'bg-white/75 border-[#E4E4E7] hover:border-[#71717A]'
                        } ${
                          isHighlightedService ? 'outline-2 outline-offset-2 outline-amber-500' : ''
                        }`}
                      >
                        <button
                          type="button"
                          data-testid={`service-pick-${spec.key}`}
                          aria-pressed={isSelected}
                          disabled={currentTierSpec.allServicesIncluded}
                          onClick={() => toggleService(spec.key)}
                          className="text-left flex items-start gap-3 disabled:cursor-default"
                        >
                          <div
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                              isSelected
                                ? 'bg-[#09090B] border-[#09090B] text-white'
                                : 'bg-white border-[#D4D4D8]'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5" />}
                          </div>
                          <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#09090B] truncate">
                              {spec.shortLabel}
                            </span>
                            <span
                              className={`text-[10px] font-mono uppercase whitespace-nowrap shrink-0 ${
                                isSelected ? 'text-emerald-700 font-semibold' : 'text-[#71717A]'
                              }`}
                            >
                              {currentTierSpec.allServicesIncluded
                                ? 'Included'
                                : isSelected
                                  ? 'Selected'
                                  : 'Available'}
                            </span>
                          </div>
                        </button>

                        {/* Exact Standalone & Tier Pricing Strip on Every Service Card */}
                        <div className="pt-2 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                          <span className="text-[#09090B] font-semibold">
                            {formatINR(monthlyDisplay)}/mo · {formatINR(spec.oneTimePriceInr)} once
                          </span>
                          {!isSelected ? (
                            <button
                              type="button"
                              data-testid={`quick-pay-${spec.key}`}
                              disabled={payingSingleKey !== null}
                              onClick={() => void handlePaySingleService(spec.key)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#09090B] text-white hover:bg-[#27272A] disabled:opacity-50"
                            >
                              <CreditCard className="w-2.5 h-2.5" />
                              {payingSingleKey === spec.key ? 'Paying…' : 'Pay Now'}
                            </button>
                          ) : (
                            <span className="text-emerald-700 font-semibold">
                              Included in {currentTierSpec.name}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 3: 3-Tier Feature & Pricing Comparison Table */}
      <div
        data-testid="tier-comparison-table"
        className="ios-glass-panel overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-black/[0.08] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#09090B]" />
            <h3 className="text-base font-semibold text-[#09090B]">
              Compare Tiers &amp; Pricing
            </h3>
          </div>
          <span className="text-[11px] font-mono text-[#52525B] tabular-nums">
            Starter {formatINR(starterPricing.effectiveMonthlyInr)}/mo · Growth {formatINR(growthPricing.effectiveMonthlyInr)}/mo · Enterprise {formatINR(enterprisePricing.effectiveMonthlyInr)}/mo
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#FAFAFA] border-b border-[#E4E4E7]">
                <th className="py-3.5 px-5 font-semibold text-[#09090B] w-[37%]">
                  Plan Feature &amp; Pricing
                </th>
                {ERP_SUBSCRIPTION_TIERS.map((tier) => {
                  const p = computeTierPricingBreakdown(tier.id, billingCycle);
                  const isCurrent = currentTierId === tier.id;
                  return (
                    <th
                      key={tier.id}
                      className={`py-3.5 px-4 font-semibold w-[21%] border-l border-[#E4E4E7] ${
                        tier.id === 'growth' ? 'bg-[#09090B]/[0.03]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[#09090B]">{tier.name}</span>
                        {isCurrent && (
                          <span className="text-[10px] font-mono uppercase text-emerald-700">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] font-normal text-[#52525B] tabular-nums mt-0.5">
                        {formatINR(p.effectiveMonthlyInr)}/mo (+18% GST)
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              <tr className="bg-black/[0.025] border-y border-[#E4E4E7]">
                <td
                  colSpan={4}
                  className="py-2 px-5 text-[10px] font-mono uppercase tracking-[0.16em] font-semibold text-[#52525B]"
                >
                  Subscription Pricing ({billingCycle === 'annual' ? 'Annual 20% Off' : 'Monthly Billing'})
                </td>
              </tr>
              <tr className="border-b border-[#E4E4E7]">
                <td className="py-3 px-5 font-medium text-[#18181B]">Effective Monthly Fee (excl. GST)</td>
                <td className="py-3 px-4 border-l border-[#E4E4E7] font-mono text-[11px] font-semibold tabular-nums">
                  {formatINR(starterPricing.effectiveMonthlyInr)}/mo
                </td>
                <td className="py-3 px-4 border-l border-[#E4E4E7] bg-[#09090B]/[0.02] font-mono text-[11px] font-semibold tabular-nums">
                  {formatINR(growthPricing.effectiveMonthlyInr)}/mo
                </td>
                <td className="py-3 px-4 border-l border-[#E4E4E7] font-mono text-[11px] font-semibold tabular-nums">
                  {formatINR(enterprisePricing.effectiveMonthlyInr)}/mo
                </td>
              </tr>
              <tr className="border-b border-[#E4E4E7]">
                <td className="py-3 px-5 font-medium text-[#18181B]">Total Payable Incl. 18% GST</td>
                <td className="py-3 px-4 border-l border-[#E4E4E7] font-mono text-[11px] tabular-nums">
                  {formatINR(starterPricing.totalPayableInr)}/{billingCycle === 'annual' ? 'yr' : 'mo'}
                </td>
                <td className="py-3 px-4 border-l border-[#E4E4E7] bg-[#09090B]/[0.02] font-mono text-[11px] tabular-nums">
                  {formatINR(growthPricing.totalPayableInr)}/{billingCycle === 'annual' ? 'yr' : 'mo'}
                </td>
                <td className="py-3 px-4 border-l border-[#E4E4E7] font-mono text-[11px] tabular-nums">
                  {formatINR(enterprisePricing.totalPayableInr)}/{billingCycle === 'annual' ? 'yr' : 'mo'}
                </td>
              </tr>

              {COMPARISON_CATEGORIES.map((category) => {
                const rows = ERP_TIER_COMPARISON_ROWS.filter((r) => r.category === category);
                return (
                  <Fragment key={category}>
                    <tr className="bg-black/[0.025] border-y border-[#E4E4E7]">
                      <td
                        colSpan={4}
                        className="py-2 px-5 text-[10px] font-mono uppercase tracking-[0.16em] font-semibold text-[#52525B]"
                      >
                        {category}
                      </td>
                    </tr>
                    {rows.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-[#E4E4E7] last:border-b-0 hover:bg-white/60 transition-colors"
                      >
                        <td className="py-3 px-5 font-medium text-[#18181B]">{row.feature}</td>
                        <td className="py-3 px-4 text-[#3F3F46] border-l border-[#E4E4E7] font-mono text-[11px] tabular-nums">
                          {row.starter}
                        </td>
                        <td className="py-3 px-4 text-[#09090B] font-medium border-l border-[#E4E4E7] bg-[#09090B]/[0.02] font-mono text-[11px] tabular-nums">
                          {row.growth}
                        </td>
                        <td className="py-3 px-4 text-[#09090B] font-medium border-l border-[#E4E4E7] font-mono text-[11px] tabular-nums">
                          {row.enterprise}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
