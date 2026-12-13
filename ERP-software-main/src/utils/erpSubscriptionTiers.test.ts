import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEntitlementMapFromSelection,
  computeTierPricingBreakdown,
  ERP_SUBSCRIPTION_TIERS,
  ERP_TIER_COMPARISON_ROWS,
  getRecommendedTierForServiceCount,
  normalizeSubscriptionTier,
  TOTAL_SELECTABLE_SERVICES,
  validateServiceSelectionForTier,
} from './erpSubscriptionTiers';

describe('erpSubscriptionTiers — 3-Tier ERP Subscription & Pick-Your-Services Model', () => {
  it('defines exactly 3 subscription tiers with ascending service slots and concrete comparison rows', () => {
    assert.equal(ERP_SUBSCRIPTION_TIERS.length, 3);
    const [starter, growth, enterprise] = ERP_SUBSCRIPTION_TIERS;
    assert.equal(starter.id, 'starter');
    assert.equal(starter.monthlyPriceInr, 9999);
    assert.equal(starter.maxSelectableServices, 4);
    assert.equal(growth.id, 'growth');
    assert.equal(growth.monthlyPriceInr, 17999);
    assert.equal(growth.maxSelectableServices, 9);
    assert.equal(enterprise.id, 'enterprise');
    assert.equal(enterprise.monthlyPriceInr, 32999);
    assert.equal(enterprise.allServicesIncluded, true);
    assert.equal(enterprise.maxSelectableServices, TOTAL_SELECTABLE_SERVICES);
    assert.ok(ERP_TIER_COMPARISON_ROWS.length >= 12);
  });

  it('computes monthly, annual 20% discount, and 18% GST totals accurately', () => {
    const monthly = computeTierPricingBreakdown('growth', 'monthly');
    assert.equal(monthly.baseAmountInr, 17999);
    assert.equal(monthly.gstInr, Math.round(17999 * 0.18));
    assert.equal(monthly.totalPayableInr, monthly.baseAmountInr + monthly.gstInr);

    const annual = computeTierPricingBreakdown('growth', 'annual');
    assert.ok(annual.effectiveMonthlyInr < monthly.effectiveMonthlyInr);
    assert.ok(annual.annualSavingsInr > 30000);
  });

  it('validates picked services against tier limits without counting Front Office PMS against slots', () => {
    const okStarter = validateServiceSelectionForTier('starter', [
      'rooms',
      'housekeeping',
      'pos',
      'banquet',
      'whatsapp',
    ]);
    assert.equal(okStarter.valid, true);
    assert.equal(okStarter.selectedSelectableCount, 4);
    assert.equal(okStarter.remainingSlots, 0);

    // 5th selectable service exceeds Starter (4) and recommends Growth
    const overStarter = validateServiceSelectionForTier('starter', [
      'housekeeping',
      'pos',
      'banquet',
      'whatsapp',
      'channels',
    ]);
    assert.equal(overStarter.valid, false);
    assert.equal(overStarter.recommendedTierId, 'growth');
    assert.ok(overStarter.error?.includes('Growth'));

    // Growth accepts 9 services cleanly
    const okGrowth = validateServiceSelectionForTier('growth', [
      'housekeeping',
      'pos',
      'banquet',
      'whatsapp',
      'channels',
      'crm',
      'finance',
      'inventory',
      'concierge',
    ]);
    assert.equal(okGrowth.valid, true);
    assert.equal(okGrowth.selectedSelectableCount, 9);
    assert.equal(okGrowth.remainingSlots, 0);
  });

  it('unlocks all 16 services for Enterprise and enforces always-unlocked Front Office PMS', () => {
    const entMap = buildEntitlementMapFromSelection('enterprise', []);
    assert.equal(entMap.rooms, true);
    assert.equal(entMap.ai_copilot, true);
    assert.equal(entMap.hardware_bridge, true);

    const starterMap = buildEntitlementMapFromSelection('starter', ['banquet', 'pos']);
    assert.equal(starterMap.rooms, true);
    assert.equal(starterMap.banquet, true);
    assert.equal(starterMap.pos, true);
    assert.equal(starterMap.channels, false);
  });

  it('normalizes legacy tier labels and recommends the minimum tier for any service count', () => {
    assert.equal(normalizeSubscriptionTier('Chain'), 'enterprise');
    assert.equal(normalizeSubscriptionTier('Pro'), 'growth');
    assert.equal(normalizeSubscriptionTier('Starter'), 'starter');
    assert.equal(getRecommendedTierForServiceCount(3), 'starter');
    assert.equal(getRecommendedTierForServiceCount(7), 'growth');
    assert.equal(getRecommendedTierForServiceCount(12), 'enterprise');
  });
});
