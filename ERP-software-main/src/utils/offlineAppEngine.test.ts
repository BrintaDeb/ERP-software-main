import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAndroidTwaManifest,
  buildCapacitorAndroidConfig,
  buildClientApkShellScript,
  drainSyncedOperations,
  enqueueOfflineOperations,
  getModuleDisplayLabel,
  normalizeAppOrigin,
  sanitizeAndroidPackageId,
  summarizeOfflineOutbox,
} from './offlineAppEngine.ts';

describe('offlineAppEngine — Offline Sync Outbox', () => {
  it('enqueues offline mutations and coalesces repeated edits per module', () => {
    const q1 = enqueueOfflineOperations([], ['rooms', 'kotOrders'], undefined, '2026-12-11T10:00:00.000Z');
    assert.equal(q1.length, 2);
    assert.equal(q1[0].moduleKey, 'kotOrders');
    assert.equal(q1[1].moduleKey, 'rooms');

    const q2 = enqueueOfflineOperations(q1, ['rooms', 'banquetEvents'], undefined, '2026-12-11T10:05:00.000Z');
    assert.equal(q2.length, 3);
    const roomsEntry = q2.find((item) => item.moduleKey === 'rooms');
    assert.ok(roomsEntry);
    assert.equal(roomsEntry.mutationCount, 2);
    assert.equal(roomsEntry.queuedAtIso, '2026-12-11T10:05:00.000Z');

    const summary = summarizeOfflineOutbox(q2);
    assert.equal(summary.pendingItems, 3);
    assert.equal(summary.totalMutations, 4);
    assert.equal(summary.oldestQueuedAtIso, '2026-12-11T10:00:00.000Z');
    assert.ok(summary.modulesAffected.includes('Front Office & Rooms'));
  });

  it('drains only synced modules or clears entire outbox on full flush', () => {
    const q1 = enqueueOfflineOperations([], ['rooms', 'folios', 'housekeepingTasks']);
    const afterPartial = drainSyncedOperations(q1, ['rooms', 'folios']);
    assert.equal(afterPartial.length, 1);
    assert.equal(afterPartial[0].moduleKey, 'housekeepingTasks');

    const afterFull = drainSyncedOperations(afterPartial);
    assert.equal(afterFull.length, 0);
    assert.equal(summarizeOfflineOutbox(afterFull).pendingItems, 0);
  });

  it('returns readable labels for known and custom module keys', () => {
    assert.equal(getModuleDisplayLabel('kotOrders'), 'Restaurant POS & KDS');
    assert.equal(getModuleDisplayLabel('customLedger'), 'custom Ledger');
  });
});

describe('offlineAppEngine — White-Label Android APK Generators', () => {
  it('sanitizes hotel names and custom reverse-domain IDs into valid Android package IDs', () => {
    assert.equal(sanitizeAndroidPackageId('Grand Heritage Palace & Spa'), 'com.grandheritagepalacespa.erp');
    assert.equal(sanitizeAndroidPackageId('com.royal.hotel.2026'), 'com.royal.hotel.app2026');
    assert.equal(sanitizeAndroidPackageId('7 Star Residency'), 'com.h7starresidency.erp');
  });

  it('normalizes app origin URLs cleanly', () => {
    assert.deepEqual(normalizeAppOrigin('https://erp.grandhotel.in/'), {
      host: 'erp.grandhotel.in',
      origin: 'https://erp.grandhotel.in',
    });
    assert.deepEqual(normalizeAppOrigin('hotel-demo.web.app'), {
      host: 'hotel-demo.web.app',
      origin: 'https://hotel-demo.web.app',
    });
  });

  it('generates a complete Google Bubblewrap TWA manifest and Capacitor Android config', () => {
    const input = {
      softwareName: 'CrownPMS',
      hotelName: 'Crown Regency',
      propertyId: 'crown-regency',
      appOrigin: 'https://crown.hotelos.app',
      themeColor: '#09090B',
    };

    const twa = buildAndroidTwaManifest(input);
    assert.equal(twa.packageId, 'com.crownregency.erp');
    assert.equal(twa.host, 'crown.hotelos.app');
    assert.equal(twa.display, 'standalone');
    assert.equal(twa.webManifestUrl, 'https://crown.hotelos.app/manifest.webmanifest');
    assert.equal((twa.launcherName as string).length <= 12, true);

    const cap = buildCapacitorAndroidConfig(input);
    assert.equal(cap.appId, 'com.crownregency.erp');
    assert.equal(cap.appName, 'CrownPMS');
    assert.equal(cap.webDir, 'dist');

    const script = buildClientApkShellScript(input);
    assert.ok(script.includes('@bubblewrap/cli build'));
    assert.ok(script.includes('com.crownregency.erp'));
  });
});
