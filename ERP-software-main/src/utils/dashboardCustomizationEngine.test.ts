import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDashboardPreset,
  createDefaultDashboardConfig,
  DASHBOARD_WIDGET_CATALOG,
  exportDashboardConfigJson,
  importDashboardConfigJson,
  inferDefaultPresetForProperty,
  MAX_VISIBLE_KPIS,
  MIN_VISIBLE_KPIS,
  moveKpiMetric,
  moveWidgetByStep,
  reorderWidgetsById,
  sanitizeDashboardConfig,
  toggleKpiMetric,
  toggleQuickAction,
  toggleWidgetSpan,
  toggleWidgetVisibility,
} from './dashboardCustomizationEngine';

describe('dashboardCustomizationEngine — Per-Hotel Dashboard Customization', () => {
  it('infers tailored default presets per hotel property kind', () => {
    assert.equal(inferDefaultPresetForProperty('Wedding & Banquet Venue'), 'banquet_fnb');
    assert.equal(inferDefaultPresetForProperty('Boutique Suites'), 'front_desk_focus');
    assert.equal(inferDefaultPresetForProperty('Hotel + Banquet'), 'full_command');

    const banquetCfg = createDefaultDashboardConfig('Wedding & Banquet Venue');
    assert.equal(banquetCfg.presetId, 'banquet_fnb');
    assert.ok(banquetCfg.kpis.includes('banquets'));
    assert.equal(banquetCfg.widgets.length, DASHBOARD_WIDGET_CATALOG.length);
  });

  it('reorders widgets cleanly via step moves and drag-and-drop IDs', () => {
    const base = applyDashboardPreset('full_command');
    const movedUp = moveWidgetByStep(base, 'room_rack', 'up', true);
    const oldIdx = base.widgets.findIndex((w) => w.id === 'room_rack');
    const newIdx = movedUp.widgets.findIndex((w) => w.id === 'room_rack');
    assert.ok(newIdx < oldIdx);
    assert.equal(movedUp.presetId, 'custom');

    const dragged = reorderWidgetsById(base, 'yield_simulator', 'kpi_strip');
    assert.equal(dragged.widgets[0].id, 'yield_simulator');
  });

  it('prevents hiding the final visible widget and respects half-span support', () => {
    let cfg = applyDashboardPreset('boutique_minimal');
    const visibleIds = cfg.widgets.filter((w) => w.visible).map((w) => w.id);
    for (const id of visibleIds.slice(1)) {
      cfg = toggleWidgetVisibility(cfg, id);
    }
    assert.equal(cfg.widgets.filter((w) => w.visible).length, 1);

    // Attempting to hide the last remaining widget is blocked
    const lastVisibleId = cfg.widgets.find((w) => w.visible)!.id;
    const afterBlocked = toggleWidgetVisibility(cfg, lastVisibleId);
    assert.equal(afterBlocked.widgets.filter((w) => w.visible).length, 1);

    // Executive yield supports half-span toggle; room_rack stays full
    const execSpan = toggleWidgetSpan(cfg, 'executive_yield');
    assert.equal(
      execSpan.widgets.find((w) => w.id === 'executive_yield')?.span,
      'full'
    );
    const rackSpan = toggleWidgetSpan(cfg, 'room_rack');
    assert.equal(rackSpan.widgets.find((w) => w.id === 'room_rack')?.span, 'full');
  });

  it('enforces KPI min/max limits (2-6), KPI reordering, and Quick Actions limits', () => {
    let cfg = applyDashboardPreset('full_command');
    assert.equal(cfg.kpis.length, MAX_VISIBLE_KPIS);

    // Adding a 7th KPI is blocked while at max
    const blockedAdd = toggleKpiMetric(cfg, 'trevpar');
    assert.equal(blockedAdd.kpis.length, MAX_VISIBLE_KPIS);

    // Removing one then adding trevpar works
    cfg = toggleKpiMetric(cfg, 'banquets');
    cfg = toggleKpiMetric(cfg, 'trevpar');
    assert.ok(cfg.kpis.includes('trevpar'));
    assert.ok(!cfg.kpis.includes('banquets'));

    // Reorder KPI left
    const reordered = moveKpiMetric(cfg, 'trevpar', 'left');
    assert.equal(reordered.kpis[reordered.kpis.length - 2], 'trevpar');

    // Cannot drop below MIN_VISIBLE_KPIS
    let slim = applyDashboardPreset('boutique_minimal');
    for (const k of [...slim.kpis]) {
      slim = toggleKpiMetric(slim, k);
    }
    assert.equal(slim.kpis.length, MIN_VISIBLE_KPIS);

    // Quick actions toggle
    const qaRemoved = toggleQuickAction(cfg, 'pos_kds');
    assert.ok(!qaRemoved.quickActions.includes('pos_kds'));
  });

  it('sanitizes malformed or partial configs and round-trips JSON export/import', () => {
    const sanitized = sanitizeDashboardConfig({
      density: 'compact',
      customGreeting: '  Peak Wedding Season\nFront Desk  ',
      kpis: ['invalid_kpi', 'occupancy'],
      widgets: [{ id: 'room_rack', visible: true, span: 'half' }],
    });

    assert.equal(sanitized.density, 'compact');
    assert.equal(sanitized.customGreeting, 'Peak Wedding Season Front Desk');
    assert.ok(sanitized.kpis.length >= MIN_VISIBLE_KPIS);
    // room_rack doesn't support half span, so sanitizer coerces to full
    assert.equal(sanitized.widgets.find((w) => w.id === 'room_rack')?.span, 'full');
    assert.equal(sanitized.widgets.length, DASHBOARD_WIDGET_CATALOG.length);

    const exported = exportDashboardConfigJson(sanitized);
    const imported = importDashboardConfigJson(exported);
    assert.equal(imported.ok, true);
    if (imported.ok) {
      assert.equal(imported.config.density, 'compact');
      assert.equal(imported.config.customGreeting, 'Peak Wedding Season Front Desk');
    }

    const badImport = importDashboardConfigJson('{not valid json');
    assert.equal(badImport.ok, false);
  });
});
