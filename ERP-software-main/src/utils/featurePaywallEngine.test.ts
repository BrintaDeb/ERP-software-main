import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEntitlementsForErpModel,
  computeEntitlementBilling,
  createAllLockedEntitlements,
  FEATURE_UNLOCK_CATALOG,
  isAlwaysUnlockedFeature,
  isFeatureAccessible,
} from './featurePaywallEngine.ts';

describe('featurePaywallEngine — Per-Client Lock, ERP Model Assignment & Always-Open PMS', () => {
  it('keeps Front Office PMS (rooms) always unlocked while locking all other 15 paid add-ons by default', () => {
    const locked = createAllLockedEntitlements();
    assert.equal(locked.rooms, true);
    assert.equal(isAlwaysUnlockedFeature('rooms'), true);
    assert.equal(locked.banquet, false);
    assert.equal(locked.pos, false);

    const billing = computeEntitlementBilling(locked);
    assert.equal(billing.unlockedCount, 1);
    assert.equal(billing.lockedCount, FEATURE_UNLOCK_CATALOG.length - 1);
    assert.equal(billing.monthlyAddOnTotalInr, 0);

    // Even if a caller explicitly passes rooms: false or Suspended, Front Office PMS remains unlocked
    const pmsAccess = isFeatureAccessible({ rooms: false }, 'rooms', {
      subscriptionStatus: 'Suspended',
    });
    assert.equal(pmsAccess.allowed, true);
  });

  it('builds strict module maps for Developer-assigned ERP models with Front Office PMS always included', () => {
    const banquetModel = buildEntitlementsForErpModel('banquet_suite');
    assert.equal(banquetModel.rooms, true);
    assert.equal(banquetModel.banquet, true);
    assert.equal(banquetModel.pos, true);
    assert.equal(banquetModel.payment_gateway, true);
    assert.equal(banquetModel.whatsapp, true);
    // Unassigned modules stay strictly locked
    assert.equal(banquetModel.channels, false);
    assert.equal(banquetModel.ai_copilot, false);
    assert.equal(banquetModel.hardware_bridge, false);

    const baseModel = buildEntitlementsForErpModel('front_office_base');
    const baseBilling = computeEntitlementBilling(baseModel);
    assert.equal(baseBilling.unlockedCount, 1);
    assert.equal(baseBilling.monthlyAddOnTotalInr, 0);
  });

  it('calculates exact monthly, annual discounted, and one-time unlock totals for selectively unlocked client modules', () => {
    const map = createAllLockedEntitlements();
    map.pos = true; // 1999
    map.banquet = true; // 2499
    map.staff_id_payroll = true; // 1499
    const billing = computeEntitlementBilling(map);

    assert.equal(billing.unlockedCount, 4); // rooms + 3 paid
    assert.equal(billing.monthlyAddOnTotalInr, 5997);
    assert.equal(billing.annualDiscountedTotalInr, Math.round(5997 * 12 * 0.8));
    assert.equal(billing.oneTimeTotalInr, 19999 + 24999 + 14999);
  });

  it('enforces subscription suspension lock for paid add-ons unless owner bypass is enabled', () => {
    const map = createAllLockedEntitlements();
    map.banquet = true;

    assert.equal(isFeatureAccessible(map, 'banquet', { subscriptionStatus: 'Active' }).allowed, true);
    assert.equal(isFeatureAccessible(map, 'banquet', { subscriptionStatus: 'Suspended' }).allowed, false);
    assert.equal(
      isFeatureAccessible(map, 'banquet', { subscriptionStatus: 'Suspended', ownerBypass: true }).allowed,
      true
    );
    assert.equal(isFeatureAccessible(map, 'channels', { subscriptionStatus: 'Active' }).allowed, false);
  });
});
