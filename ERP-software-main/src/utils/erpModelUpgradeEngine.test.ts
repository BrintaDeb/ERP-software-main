import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialAurestaState } from '../data/seedData.ts';
import {
  buildShiftHandoverBrief,
  computeExecutiveModelMetrics,
  HotelDirectoryEntry,
  resolveAutoLoginHotel,
  scopeDirectoryToSingleHotel,
} from './erpModelUpgradeEngine.ts';

const SAMPLE_DIRECTORY: HotelDirectoryEntry[] = [
  {
    id: 'saas-t-1',
    licenseKey: 'ERP-LIC-2026-101',
    businessName: 'Grand Heritage Palace',
    city: 'Kolkata',
    propertyKind: 'Hotel + Banquet',
    roomKeys: 48,
    banquetHalls: 3,
    tier: 'Enterprise',
    status: 'Active',
    adminUsername: 'gm@grandheritage.com',
    autoLoginAllowed: true,
  },
  {
    id: 'saas-t-2',
    licenseKey: 'ERP-LIC-2026-102',
    businessName: 'Royal Orchid Banquets',
    city: 'Guwahati',
    propertyKind: 'Banquet Only',
    roomKeys: 0,
    banquetHalls: 4,
    tier: 'Growth',
    status: 'Active',
    adminUsername: 'admin@royalorchid.in',
    autoLoginAllowed: true,
  },
  {
    id: 'saas-t-3',
    licenseKey: 'ERP-LIC-2026-103',
    businessName: 'Suspended Inn',
    city: 'Siliguri',
    propertyKind: 'Hotel Only',
    roomKeys: 18,
    banquetHalls: 0,
    tier: 'Starter',
    status: 'Suspended',
    adminUsername: 'owner@suspended.in',
    autoLoginAllowed: true,
  },
];

describe('erpModelUpgradeEngine — Hotel ID Auto-Login Resolution', () => {
  it('resolves explicit requested hotel ID or license key before falling back to last/first active', () => {
    const byLicense = resolveAutoLoginHotel(SAMPLE_DIRECTORY, {
      requestedHotelId: 'ERP-LIC-2026-102',
      lastHotelId: 'saas-t-1',
    });
    assert.equal(byLicense?.id, 'saas-t-2');

    const byLast = resolveAutoLoginHotel(SAMPLE_DIRECTORY, {
      lastHotelId: 'saas-t-2',
    });
    assert.equal(byLast?.id, 'saas-t-2');

    const skipSuspended = resolveAutoLoginHotel(SAMPLE_DIRECTORY, {
      requestedHotelId: 'saas-t-3',
    });
    assert.equal(skipSuspended?.id, 'saas-t-1');
  });

  it('strictly isolates hotel visibility to a single bound property (never exposing sibling hotels)', () => {
    const scoped = scopeDirectoryToSingleHotel(SAMPLE_DIRECTORY, 'ERP-LIC-2026-102');
    assert.equal(scoped.length, 1);
    assert.equal(scoped[0].id, 'saas-t-2');
    assert.equal(scoped[0].businessName, 'Royal Orchid Banquets');

    const fallbackScoped = scopeDirectoryToSingleHotel(SAMPLE_DIRECTORY, null);
    assert.equal(fallbackScoped.length, 1);
    assert.equal(fallbackScoped[0].id, 'saas-t-1');
  });
});

describe('erpModelUpgradeEngine — Executive Yield & Shift Handover Model', () => {
  it('computes TRevPAR, GOPPAR, Direct Mix, OTA Savings, and valid 0-100 Score', () => {
    const state = createInitialAurestaState();
    const metrics = computeExecutiveModelMetrics(state);

    assert.ok(metrics.trevpar >= 0);
    assert.ok(metrics.goppar >= 0 && metrics.goppar <= metrics.trevpar);
    assert.equal(metrics.directSharePct + metrics.otaSharePct, 100);
    assert.ok(metrics.performanceScore >= 20 && metrics.performanceScore <= 100);
    assert.ok(['A+', 'A', 'B+', 'B', 'C'].includes(metrics.performanceGrade));
    assert.ok(metrics.bottlenecks.length >= 1);
  });

  it('builds a clean Shift Handover Brief with formatted WhatsApp digest', () => {
    const state = createInitialAurestaState();
    const brief = buildShiftHandoverBrief(state, '08:00 PM');

    assert.equal(brief.totalRooms, state.rooms.length);
    assert.ok(brief.whatsappText.includes('Shift Handover Brief'));
    assert.ok(brief.whatsappText.includes(state.businessDate));
    assert.ok(brief.whatsappText.includes('Occupancy:'));
  });

  it('recognizes Hotel Website, Direct Walk-In, and Corporate as direct channels for OTA savings', () => {
    const base = createInitialAurestaState();
    const directState = {
      ...base,
      rooms: base.rooms.map((r, idx) =>
        idx === 0
          ? {
              ...r,
              status: 'occupied' as const,
              currentGuest: {
                guestName: 'Direct Web Guest',
                phone: '9876543210',
                email: 'direct@example.com',
                bookingId: 'GHH-DIR-1',
                checkIn: base.businessDate,
                checkOut: '2026-12-08',
                adults: 2,
                children: 0,
                nights: 2,
                advancePaid: 2000,
                bookingSource: 'Hotel Website' as const,
                nightlyRate: 5000,
              },
            }
          : idx === 1
            ? {
                ...r,
                status: 'occupied' as const,
                currentGuest: {
                  guestName: 'Walkin Guest',
                  phone: '9876543211',
                  email: 'walkin@example.com',
                  bookingId: 'GHH-WLK-2',
                  checkIn: base.businessDate,
                  checkOut: '2026-12-08',
                  adults: 2,
                  children: 0,
                  nights: 2,
                  advancePaid: 0,
                  bookingSource: 'Direct Walk-In' as const,
                  nightlyRate: 5000,
                },
              }
            : { ...r, status: 'vacant_clean' as const, currentGuest: undefined }
      ),
    };
    const metrics = computeExecutiveModelMetrics(directState);
    assert.equal(metrics.directSharePct, 100);
    assert.equal(metrics.otaSharePct, 0);
    assert.equal(metrics.otaCommissionSavedInr, 1800);
  });
});
