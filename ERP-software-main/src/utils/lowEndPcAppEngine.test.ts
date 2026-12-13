import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertPcDeploymentDeliveryAllowed,
  buildLowEndPcDeliveryManifest,
  buildLowEndPcElectronLiteMainJs,
  buildLowEndPcElectronPackageJson,
  buildLowEndPcLaunchUrl,
  buildLowEndPcLinuxAppSh,
  buildLowEndPcWindowsAppBat,
  LowEndPcBuildInput,
  LOW_RAM_PROFILE_SPECS,
  normalizeLowRamProfile,
  sanitizeHotelSlug,
} from './lowEndPcAppEngine';

const SAMPLE_INPUT: LowEndPcBuildInput = {
  hotelId: 'saas-t-101',
  licenseKey: 'ERP-LIC-2026-101',
  hotelName: 'Grand Heritage Hotel & Convention',
  softwareName: 'HotelOS Enterprise',
  appOrigin: 'http://localhost:3000/',
  deliveryCode: 'PC-101-A9F4K2',
  lowRamProfile: 'ultra_light_2gb',
  maxPcTerminals: 4,
};

test('assertPcDeploymentDeliveryAllowed enforces developer-only access gate strictly', () => {
  assert.equal(assertPcDeploymentDeliveryAllowed(null).allowed, false);
  assert.equal(
    assertPcDeploymentDeliveryAllowed({
      granted: false,
      revokedAt: null,
      deliveryCode: null,
    }).allowed,
    false
  );
  assert.equal(
    assertPcDeploymentDeliveryAllowed({
      granted: true,
      revokedAt: '2026-12-12T10:00:00.000Z',
      deliveryCode: 'PC-101-A9F4K2',
    }).allowed,
    false
  );
  assert.equal(
    assertPcDeploymentDeliveryAllowed(
      {
        granted: true,
        revokedAt: null,
        deliveryCode: 'PC-101-A9F4K2',
      },
      'Suspended'
    ).allowed,
    false
  );
  assert.deepEqual(
    assertPcDeploymentDeliveryAllowed(
      {
        granted: true,
        revokedAt: null,
        deliveryCode: 'PC-101-A9F4K2',
      },
      'Active'
    ),
    { allowed: true }
  );
});

test('buildLowEndPcLaunchUrl embeds mode=pc, hotelId, and developer pcKey cleanly', () => {
  const url = buildLowEndPcLaunchUrl(
    'https://erp.grandheritage.in/',
    'saas-t-101',
    'PC-101-A9F4K2'
  );
  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://erp.grandheritage.in');
  assert.equal(parsed.searchParams.get('mode'), 'pc');
  assert.equal(parsed.searchParams.get('hotelId'), 'saas-t-101');
  assert.equal(parsed.searchParams.get('pcKey'), 'PC-101-A9F4K2');
});

test('buildLowEndPcWindowsAppBat generates valid CRLF low-RAM reception script with isolated profile', () => {
  const bat = buildLowEndPcWindowsAppBat(SAMPLE_INPUT);
  assert.equal(bat.includes('\r\n'), true);
  assert.equal(bat.includes('--max-old-space-size=384'), true);
  assert.equal(bat.includes('--process-per-site'), true);
  assert.equal(bat.includes('mode=pc&hotelId=saas-t-101&pcKey=PC-101-A9F4K2'), true);
  assert.equal(bat.includes('ERP-LIC-2026-101'), true);
  assert.equal(bat.includes('HotelOS_PC_ERP-LIC-2026-101'), true);
});

test('buildLowEndPcLinuxAppSh and Electron-Lite artifacts honor 4GB vs 2GB RAM hardware profiles', () => {
  assert.equal(normalizeLowRamProfile('weird'), 'ultra_light_2gb');
  assert.equal(normalizeLowRamProfile('standard_4gb'), 'standard_4gb');
  assert.equal(LOW_RAM_PROFILE_SPECS.standard_4gb.jsHeapMb, 512);

  const sh = buildLowEndPcLinuxAppSh({ ...SAMPLE_INPUT, lowRamProfile: 'standard_4gb' });
  assert.equal(sh.startsWith('#!/usr/bin/env bash'), true);
  assert.equal(sh.includes('--max-old-space-size=512'), true);
  assert.equal(sh.includes('--app="$ERP_URL"'), true);

  const main2gb = buildLowEndPcElectronLiteMainJs(SAMPLE_INPUT);
  assert.equal(main2gb.includes('app.disableHardwareAcceleration();'), true);
  assert.equal(main2gb.includes('sandbox: true'), true);
  assert.equal(main2gb.includes('--max-old-space-size=384'), true);

  const main4gb = buildLowEndPcElectronLiteMainJs({
    ...SAMPLE_INPUT,
    lowRamProfile: 'standard_4gb',
  });
  assert.equal(main4gb.includes('app.disableHardwareAcceleration();'), false);

  const pkg = buildLowEndPcElectronPackageJson(SAMPLE_INPUT);
  assert.equal(pkg.name, `hotelos-pc-${sanitizeHotelSlug(SAMPLE_INPUT.hotelName)}`);

  const kit = buildLowEndPcDeliveryManifest(SAMPLE_INPUT) as {
    deliveryCode: string;
    files: Record<string, string>;
  };
  assert.equal(kit.deliveryCode, 'PC-101-A9F4K2');
  assert.equal(Object.keys(kit.files).length, 5);
});
