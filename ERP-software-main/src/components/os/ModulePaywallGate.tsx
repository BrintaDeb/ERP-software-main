import { useMemo, useState } from 'react';
import {
  ArrowDown,
  CreditCard,
  Eye,
  EyeOff,
  Lock,
  PlusCircle,
  Sparkles,
  Unlock,
} from 'lucide-react';
import {
  getFeatureSpec,
  LockableFeatureKey,
} from '../../utils/featurePaywallEngine';
import {
  computeTierPricingBreakdown,
  getTierSpec,
  normalizeSubscriptionTier,
  SELECTABLE_SERVICE_KEYS,
} from '../../utils/erpSubscriptionTiers';
import { formatINR } from '../../utils/hotelLogic';
import { useSecurityStore } from '../../store/useSecurityStore';
import { SubscriptionPlansView } from './SubscriptionPlansView';
import { LockedModuleExactDemo } from './LockedModuleExactDemo';

interface ModulePaywallGateProps {
  featureKey: LockableFeatureKey;
  onUnlocked?: () => void;
  onOpenDeveloperMode?: () => void;
  onOpenFrontOfficePms?: () => void;
  compact?: boolean;
}

export function ModulePaywallGate({
  featureKey,
  onUnlocked,
  compact = false,
}: ModulePaywallGateProps) {
  const {
    activeHotel,
    hotelEntitlements,
    selectHotelServices,
    unlockFeatureViaPayment,
  } = useSecurityStore();

  const spec = getFeatureSpec(featureKey);
  const currentTierId = normalizeSubscriptionTier(hotelEntitlements?.subscriptionTierId);
  const currentTierSpec = getTierSpec(currentTierId);
  const currentBillingCycle =
    hotelEntitlements?.billingCycle === 'annual' ? 'annual' : 'monthly';
  const currentTierPricing = computeTierPricingBreakdown(currentTierId, currentBillingCycle);

  const starterPricing = computeTierPricingBreakdown('starter', currentBillingCycle);

  const currentSelectableKeys = useMemo<LockableFeatureKey[]>(() => {
    const map = hotelEntitlements?.entitlements;
    if (!map) return [];
    return SELECTABLE_SERVICE_KEYS.filter((k) => Boolean(map[k]));
  }, [hotelEntitlements?.entitlements]);

  const remainingSlots = currentTierSpec.allServicesIncluded
    ? 0
    : Math.max(0, currentTierSpec.maxSelectableServices - currentSelectableKeys.length);

  // Open the exact module demo by default on the locked subscription page so the client sees what they get
  const [showLivePreview, setShowLivePreview] = useState(true);
  const [activatingSlot, setActivatingSlot] = useState(false);
  const [payingDirect, setPayingDirect] = useState<'monthly' | 'one_time' | null>(null);
  const [payGateway, setPayGateway] = useState<'Razorpay' | 'Cashfree' | 'Stripe'>('Razorpay');
  const [slotError, setSlotError] = useState<string | null>(null);
  const [slotReceipt, setSlotReceipt] = useState<string | null>(null);

  const handleActivateUsingFreeSlot = async () => {
    if (remainingSlots <= 0) return;
    setSlotError(null);
    setActivatingSlot(true);
    try {
      const nextKeys = Array.from(new Set([...currentSelectableKeys, featureKey]));
      const res = await selectHotelServices(nextKeys);
      if (!res.ok) {
        setSlotError(res.error || 'Unable to activate service in your current tier slot.');
        return;
      }
      setSlotReceipt(
        `${spec.shortLabel} is now active inside your ${currentTierSpec.name} subscription plan (${formatINR(currentTierPricing.effectiveMonthlyInr)}/mo).`
      );
      onUnlocked?.();
    } finally {
      setActivatingSlot(false);
    }
  };

  const handleStandalonePayUnlock = async (cycle: 'monthly' | 'one_time') => {
    setSlotError(null);
    setSlotReceipt(null);
    setPayingDirect(cycle);
    try {
      const res = await unlockFeatureViaPayment(featureKey, cycle, payGateway);
      if (!res.ok) {
        setSlotError(res.error || 'Unable to process standalone unlock payment.');
        return;
      }
      setSlotReceipt(
        `${spec.shortLabel} unlocked via ${payGateway} (${cycle === 'one_time' ? formatINR(spec.oneTimePriceInr) + ' one-time' : formatINR(spec.monthlyPriceInr) + '/mo'})${res.receiptRef ? ` · Ref ${res.receiptRef}` : ''}.`
      );
      onUnlocked?.();
    } finally {
      setPayingDirect(null);
    }
  };

  const scrollToPlans = () => {
    document
      .getElementById('subscription-checkout-plans')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      data-testid={`module-paywall-gate-${featureKey}`}
      className={`mx-auto ${compact ? 'my-4 max-w-6xl' : 'my-6 max-w-[1360px]'} space-y-6`}
    >
      {/* SECTION 1: Locked Service Header & Quick Unlock Actions */}
      <div className="ios-glass-panel overflow-hidden">
        <div className="ios-glass-dark text-white px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4 text-amber-400" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-amber-400">
                Locked Service · {spec.category}
              </p>
              <h2 className="text-base sm:text-lg font-semibold truncate">{spec.label}</h2>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-3 sm:gap-4 text-left lg:text-right font-mono pt-3 lg:pt-0 border-t border-white/10 lg:border-t-0">
            <div>
              <p className="text-[10px] uppercase text-white/60">Standalone Price</p>
              <p
                data-testid="paywall-module-standalone-price"
                className="text-xs sm:text-sm font-bold text-amber-300 tabular-nums"
              >
                {formatINR(spec.monthlyPriceInr)}/mo · {formatINR(spec.oneTimePriceInr)} Once
              </p>
            </div>
            <div className="sm:border-l sm:border-white/15 sm:pl-4">
              <p className="text-[10px] uppercase text-white/60">Current Plan</p>
              <p
                data-testid="paywall-assigned-model-label"
                className="text-xs font-semibold text-emerald-400 tabular-nums"
              >
                {currentTierSpec.name} ({formatINR(currentTierPricing.effectiveMonthlyInr)}/mo) ·{' '}
                {currentTierSpec.allServicesIncluded
                  ? 'All 16 Services'
                  : `${currentSelectableKeys.length}/${currentTierSpec.maxSelectableServices} Slots`}
              </p>
            </div>
            <button
              type="button"
              onClick={scrollToPlans}
              className="col-span-2 sm:col-span-1 w-full sm:w-auto justify-center px-3.5 py-2.5 sm:py-2 rounded-xl bg-white text-[#09090B] hover:bg-emerald-50 font-sans text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowDown className="w-3.5 h-3.5 text-emerald-700" />
              View Plans &amp; Pay
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-4">

          {/* 1-Click Open Slot Activation OR Direct Standalone Module Payment */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 text-xs">
            {remainingSlots > 0 ? (
              <div className="p-4 rounded-xl bg-emerald-50/90 border border-emerald-300 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 text-emerald-950 min-w-0">
                  <p className="font-semibold">
                    {remainingSlots} free slot{remainingSlots === 1 ? '' : 's'} left in {currentTierSpec.name} ({formatINR(currentTierPricing.effectiveMonthlyInr)}/mo)
                  </p>
                  <p className="text-emerald-900">
                    Activate <strong>{spec.shortLabel}</strong> now using a tier slot — saves {formatINR(spec.monthlyPriceInr)}/mo standalone fee.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid={`paywall-add-slot-${featureKey}-btn`}
                  disabled={activatingSlot}
                  onClick={() => void handleActivateUsingFreeSlot()}
                  className="px-4 py-2.5 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <PlusCircle className="w-4 h-4 text-emerald-400" />
                  {activatingSlot
                    ? 'Activating…'
                    : `Activate Free in ${currentTierSpec.name}`}
                </button>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-amber-50/90 border border-amber-300 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 text-amber-950 min-w-0">
                  <p className="font-semibold">
                    All {currentTierSpec.maxSelectableServices} {currentTierSpec.name} slots in use ({formatINR(currentTierPricing.effectiveMonthlyInr)}/mo)
                  </p>
                  <p className="text-amber-900">
                    Upgrade tier below or unlock standalone on the right.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={scrollToPlans}
                  className="px-3.5 py-2 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Compare Plans
                </button>
              </div>
            )}

            {/* Direct Standalone Module Payment */}
            <div
              data-testid="paywall-standalone-payment-box"
              className="p-4 rounded-xl bg-white/85 border border-black/10 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-3.5 h-3.5 text-[#09090B]" />
                  <p className="font-semibold text-[#09090B]">
                    Direct Add-On Checkout ({spec.shortLabel})
                  </p>
                </div>
                <p className="text-[11px] font-mono text-[#52525B] tabular-nums">
                  Monthly: {formatINR(spec.monthlyPriceInr)}/mo · One-Time: {formatINR(spec.oneTimePriceInr)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                <select
                  aria-label="Select payment gateway"
                  value={payGateway}
                  onChange={(e) => setPayGateway(e.target.value as 'Razorpay' | 'Cashfree' | 'Stripe')}
                  className="px-2.5 py-2 sm:py-1.5 rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] text-[11px] font-medium"
                >
                  <option value="Razorpay">Razorpay</option>
                  <option value="Cashfree">Cashfree</option>
                  <option value="Stripe">Stripe</option>
                </select>
                <button
                  type="button"
                  data-testid={`pay-module-monthly-${featureKey}`}
                  disabled={payingDirect !== null}
                  onClick={() => void handleStandalonePayUnlock('monthly')}
                  className="flex-1 sm:flex-none justify-center px-3 py-2 sm:py-1.5 rounded-lg bg-[#09090B] text-white hover:bg-[#27272A] text-[11px] font-semibold font-mono tabular-nums whitespace-nowrap disabled:opacity-50 inline-flex items-center"
                >
                  {payingDirect === 'monthly'
                    ? 'Paying…'
                    : `Pay ${formatINR(spec.monthlyPriceInr)}/mo`}
                </button>
                <button
                  type="button"
                  data-testid={`pay-module-onetime-${featureKey}`}
                  disabled={payingDirect !== null}
                  onClick={() => void handleStandalonePayUnlock('one_time')}
                  className="flex-1 sm:flex-none justify-center px-3 py-2 sm:py-1.5 rounded-lg border border-[#09090B] bg-white text-[#09090B] hover:bg-[#F4F4F5] text-[11px] font-semibold font-mono tabular-nums whitespace-nowrap disabled:opacity-50 inline-flex items-center"
                >
                  {payingDirect === 'one_time'
                    ? 'Paying…'
                    : `${formatINR(spec.oneTimePriceInr)} Once`}
                </button>
              </div>
            </div>
          </div>

          {slotError && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900">
              {slotError}
            </div>
          )}

          {slotReceipt && (
            <div
              role="status"
              data-testid="paywall-unlock-success"
              className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl text-xs text-emerald-900 flex items-center gap-2"
            >
              <Unlock className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{slotReceipt}</span>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 2: EXACT INTERACTIVE DEMO OF WHAT THE CLIENT GETS AFTER PAYING */}
      <section
        data-testid="paywall-interactive-preview-panel"
        className="ios-glass-panel p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] pb-3.5">
          <div className="space-y-0.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-emerald-800 font-semibold inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
              Exact Unlocked Demo
            </p>
            <h3 className="text-base font-semibold text-[#09090B]">{spec.label}</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="demo-section-pricing-badge"
              className="px-3 py-1.5 rounded-xl bg-[#09090B] text-white font-mono text-[11px] font-semibold tabular-nums"
            >
              {formatINR(spec.monthlyPriceInr)}/mo · {formatINR(spec.oneTimePriceInr)} One-Time · Plans from {formatINR(starterPricing.effectiveMonthlyInr)}/mo
            </span>
            <button
              type="button"
              data-testid="paywall-preview-toggle"
              onClick={() => setShowLivePreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/85 border border-black/10 hover:border-[#09090B] text-xs font-medium text-[#09090B] transition-colors whitespace-nowrap"
            >
              {showLivePreview ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  Collapse Demo
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  Show Exact Module Demo
                </>
              )}
            </button>
          </div>
        </div>

        {showLivePreview && (
          <LockedModuleExactDemo
            featureKey={featureKey}
            hotelName={activeHotel?.businessName}
          />
        )}
      </section>

      {/* SECTION 3+: 3-Tier Subscription System, Pick-Your-Services & Comparison Table */}
      <div id="subscription-checkout-plans">
        <SubscriptionPlansView
          highlightedFeatureKey={featureKey}
          onServicesUpdated={onUnlocked}
          compact
        />
      </div>
    </div>
  );
}
