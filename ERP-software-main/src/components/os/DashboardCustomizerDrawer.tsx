import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Columns2,
  Download,
  Eye,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Lock,
  Maximize2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  applyDashboardPreset,
  createDefaultDashboardConfig,
  DASHBOARD_KPI_CATALOG,
  DASHBOARD_PRESETS,
  DASHBOARD_QUICK_ACTION_CATALOG,
  DASHBOARD_WIDGET_CATALOG,
  DashboardDensity,
  DashboardKpiId,
  DashboardPresetId,
  DashboardQuickActionId,
  DashboardWidgetId,
  exportDashboardConfigJson,
  HotelDashboardConfig,
  importDashboardConfigJson,
  MAX_QUICK_ACTIONS,
  MAX_VISIBLE_KPIS,
  MIN_VISIBLE_KPIS,
  moveKpiMetric,
  moveWidgetByStep,
  reorderWidgetsById,
  toggleKpiMetric,
  toggleQuickAction,
  toggleWidgetSpan,
  toggleWidgetVisibility,
} from '../../utils/dashboardCustomizationEngine';
import { OSModule } from '../../types/hotel';

interface DashboardCustomizerDrawerProps {
  open: boolean;
  hotelName: string;
  propertyKind?: string;
  config: HotelDashboardConfig;
  savingCloud?: boolean;
  isModuleUnlocked: (mod: OSModule) => boolean;
  onChange: (next: HotelDashboardConfig) => void;
  onClose: () => void;
}

type StudioTab = 'presets' | 'widgets' | 'kpis';

export function DashboardCustomizerDrawer({
  open,
  hotelName,
  propertyKind,
  config,
  savingCloud = false,
  isModuleUnlocked,
  onChange,
  onClose,
}: DashboardCustomizerDrawerProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('presets');
  const [draggedWidgetId, setDraggedWidgetId] = useState<DashboardWidgetId | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const widgetMetaMap = useMemo(
    () => new Map(DASHBOARD_WIDGET_CATALOG.map((w) => [w.id, w])),
    []
  );
  const kpiMetaMap = useMemo(
    () => new Map(DASHBOARD_KPI_CATALOG.map((k) => [k.id, k])),
    []
  );

  if (!open) return null;

  const visibleWidgetsCount = config.widgets.filter((w) => w.visible).length;

  const notify = (msg: string) => {
    setStatusNote(msg);
    window.setTimeout(() => setStatusNote(null), 2600);
  };

  const handlePresetClick = (presetId: DashboardPresetId) => {
    onChange(applyDashboardPreset(presetId, config.customGreeting));
    const meta = DASHBOARD_PRESETS.find((p) => p.id === presetId);
    notify(`Applied ${meta?.name || presetId} layout for ${hotelName}.`);
  };

  const handleDensityChange = (density: DashboardDensity) => {
    onChange({
      ...config,
      density,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleResetDefault = () => {
    onChange(createDefaultDashboardConfig(propertyKind));
    notify(`Restored default layout for ${hotelName}.`);
  };

  const handleExportJson = () => {
    const json = exportDashboardConfigJson(config);
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${hotelName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-dashboard-layout.json`;
      link.click();
      URL.revokeObjectURL(url);
      notify('Exported hotel dashboard layout JSON.');
    } catch {
      void navigator.clipboard?.writeText(json);
      notify('Copied layout JSON to clipboard.');
    }
  };

  const handleImportJson = () => {
    const res = importDashboardConfigJson(importText, propertyKind);
    if (!res.ok) {
      notify(res.error);
      return;
    }
    onChange(res.config);
    setImportText('');
    setImportOpen(false);
    notify('Imported custom dashboard layout.');
  };

  return (
    <aside
      data-testid="dashboard-customizer-drawer"
      aria-label="Dashboard Customizer Studio"
      className="fixed inset-y-0 right-0 z-50 w-full max-w-[430px] bg-white/95 backdrop-blur-2xl border-l border-black/10 shadow-2xl flex flex-col"
    >
      {/* Top Studio Header */}
      <div className="px-5 py-4 border-b border-black/[0.08] flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#09090B] shrink-0" />
            <h2 className="text-sm font-semibold text-[#09090B] tracking-tight">
              Customize Hotel Dashboard
            </h2>
          </div>
          <p className="text-xs text-[#52525B] mt-1 truncate">
            {hotelName} · {visibleWidgetsCount} widgets · {config.kpis.length} KPIs
          </p>
        </div>
        <button
          type="button"
          data-testid="close-dashboard-customizer-btn"
          onClick={onClose}
          aria-label="Close Dashboard Customizer"
          className="p-1.5 rounded-lg text-[#52525B] hover:text-[#09090B] hover:bg-black/[0.05] transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Segmented Navigation Tabs */}
      <div className="px-5 pt-3 pb-2.5 border-b border-black/[0.06]">
        <div
          role="tablist"
          aria-label="Customization sections"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F4F4F5]"
        >
          {(
            [
              ['presets', 'Presets & Style'],
              ['widgets', 'Widgets'],
              ['kpis', 'KPIs & Actions'],
            ] as const
          ).map(([tabKey, label]) => {
            const active = activeTab === tabKey;
            return (
              <button
                key={tabKey}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`customizer-tab-${tabKey}`}
                onClick={() => setActiveTab(tabKey)}
                className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-[#09090B] shadow-xs'
                    : 'text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {statusNote && (
          <div
            role="status"
            className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2"
          >
            <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>{statusNote}</span>
          </div>
        )}

        {/* TAB 1: PRESETS & STYLE */}
        {activeTab === 'presets' && (
          <div className="space-y-5">
            <section className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-xs font-semibold text-[#09090B]">
                  Property Templates
                </h3>
                <span className="text-[11px] text-[#71717A]">1-click starting layout</span>
              </div>

              <div className="space-y-2">
                {DASHBOARD_PRESETS.map((preset) => {
                  const isActive = config.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`preset-btn-${preset.id}`}
                      onClick={() => handlePresetClick(preset.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors ${
                        isActive
                          ? 'bg-[#09090B] text-white border-[#09090B]'
                          : 'bg-white text-[#09090B] border-black/10 hover:border-[#09090B]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">{preset.name}</span>
                        {isActive && (
                          <span className="text-[11px] font-medium text-emerald-300 inline-flex items-center gap-1">
                            <Check className="w-3 h-3" />
                            Active
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-[11px] mt-1 leading-snug ${
                          isActive ? 'text-zinc-300' : 'text-[#52525B]'
                        }`}
                      >
                        {preset.tagline}
                      </p>
                      <p
                        className={`text-[10px] mt-1 ${
                          isActive ? 'text-zinc-400' : 'text-[#71717A]'
                        }`}
                      >
                        Ideal for: {preset.idealFor}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Density & Header Banner Controls */}
            <section className="pt-4 border-t border-black/[0.08] space-y-3.5">
              <h3 className="text-xs font-semibold text-[#09090B]">
                Display &amp; Front-Desk Banner
              </h3>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-[#52525B] block">
                  Information Density
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['comfortable', 'Comfortable', 'Spacious executive cards'],
                      ['compact', 'Compact', 'Tighter desk spacing'],
                    ] as const
                  ).map(([val, title, sub]) => {
                    const selected = config.density === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        data-testid={`density-btn-${val}`}
                        onClick={() => handleDensityChange(val)}
                        className={`text-left p-2.5 rounded-lg border transition-colors ${
                          selected
                            ? 'bg-[#09090B] text-white border-[#09090B]'
                            : 'bg-[#FAFAFA] text-[#09090B] border-black/10 hover:border-[#09090B]'
                        }`}
                      >
                        <span className="text-xs font-semibold block">{title}</span>
                        <span
                          className={`text-[10px] block mt-0.5 ${
                            selected ? 'text-zinc-300' : 'text-[#71717A]'
                          }`}
                        >
                          {sub}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 py-2 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-[#09090B] block">
                    Show Property Header Strip
                  </span>
                  <span className="text-[11px] text-[#71717A]">
                    Property name, business date &amp; primary actions
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={config.showHeroStrip}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      showHeroStrip: e.target.checked,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-4 h-4 accent-[#09090B] rounded cursor-pointer"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#09090B] block">
                  Custom Front-Desk Note / Shift Banner
                </span>
                <input
                  type="text"
                  data-testid="custom-greeting-input"
                  maxLength={140}
                  value={config.customGreeting}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      customGreeting: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  placeholder="e.g. Peak Wedding Weekend · Prioritize VIP check-ins"
                  className="w-full px-3 py-2 rounded-lg border border-black/15 bg-white text-xs text-[#09090B] placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#09090B]"
                />
                <span className="text-[10px] text-[#71717A] block">
                  Saved specifically for {hotelName}. Leave blank to hide.
                </span>
              </label>
            </section>

            {/* Export / Import / Reset */}
            <section className="pt-4 border-t border-black/[0.08] space-y-2.5">
              <h3 className="text-xs font-semibold text-[#09090B]">
                Share or Reset Layout
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="py-2 px-3 rounded-lg border border-black/12 bg-white text-[#09090B] hover:border-[#09090B] text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen((prev) => !prev)}
                  className="py-2 px-3 rounded-lg border border-black/12 bg-white text-[#09090B] hover:border-[#09090B] text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import JSON
                </button>
              </div>

              {importOpen && (
                <div className="p-3 rounded-lg bg-[#FAFAFA] border border-black/10 space-y-2">
                  <textarea
                    rows={4}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="Paste exported hotel dashboard JSON here…"
                    aria-label="Dashboard layout JSON"
                    className="w-full p-2 rounded border border-black/15 bg-white font-mono text-[11px] text-[#09090B]"
                  />
                  <button
                    type="button"
                    onClick={handleImportJson}
                    className="w-full py-1.5 px-3 rounded-lg bg-[#09090B] text-white text-xs font-medium hover:bg-[#27272A]"
                  >
                    Apply Imported Layout
                  </button>
                </div>
              )}

              <button
                type="button"
                data-testid="reset-dashboard-default-btn"
                onClick={handleResetDefault}
                className="w-full py-2 px-3 rounded-lg border border-black/12 bg-[#FAFAFA] text-[#52525B] hover:text-[#09090B] hover:border-[#09090B] text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset to Property Default
              </button>
            </section>
          </div>
        )}

        {/* TAB 2: WIDGETS & LAYOUT ORDER */}
        {activeTab === 'widgets' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px] text-[#52525B]">
              <span>Drag or use arrows to reorder sections</span>
              <span className="font-mono tabular-nums font-medium text-[#09090B]">
                {visibleWidgetsCount}/{config.widgets.length} shown
              </span>
            </div>

            <div className="space-y-2">
              {config.widgets.map((item, idx) => {
                const meta = widgetMetaMap.get(item.id);
                if (!meta) return null;
                const lockedModule = meta.relatedModule ? !isModuleUnlocked(meta.relatedModule) : false;
                const isLastVisible = item.visible && visibleWidgetsCount <= 1;

                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDraggedWidgetId(item.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedWidgetId && draggedWidgetId !== item.id) {
                        onChange(reorderWidgetsById(config, draggedWidgetId, item.id));
                      }
                      setDraggedWidgetId(null);
                    }}
                    onDragEnd={() => setDraggedWidgetId(null)}
                    data-testid={`widget-row-${item.id}`}
                    className={`p-3 rounded-xl border transition-colors ${
                      item.visible
                        ? 'bg-white border-black/12'
                        : 'bg-[#FAFAFA] border-black/[0.06] opacity-70'
                    } ${draggedWidgetId === item.id ? 'ring-2 ring-[#09090B]' : ''}`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className="mt-0.5 text-[#A1A1AA] cursor-grab active:cursor-grabbing shrink-0"
                        title="Drag to reorder"
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-semibold text-[#09090B] truncate">
                            {meta.title}
                          </p>
                          {lockedModule && (
                            <span
                              title="Linked module is currently locked for this property"
                              className="text-amber-700 shrink-0"
                            >
                              <Lock className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#71717A] mt-0.5 leading-snug">
                          {meta.category} · {meta.description}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                          <button
                            type="button"
                            data-testid={`widget-toggle-${item.id}`}
                            disabled={isLastVisible}
                            onClick={() => onChange(toggleWidgetVisibility(config, item.id))}
                            aria-label={`${item.visible ? 'Hide' : 'Show'} ${meta.title}`}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                              item.visible
                                ? 'bg-[#09090B] text-white hover:bg-[#27272A]'
                                : 'bg-white border border-black/15 text-[#09090B] hover:border-[#09090B]'
                            } disabled:opacity-40`}
                          >
                            {item.visible ? (
                              <>
                                <Eye className="w-3 h-3" />
                                Visible
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3 h-3" />
                                Hidden
                              </>
                            )}
                          </button>

                          {meta.supportsHalfSpan && item.visible && (
                            <button
                              type="button"
                              data-testid={`widget-span-${item.id}`}
                              onClick={() => onChange(toggleWidgetSpan(config, item.id))}
                              aria-label={`Switch ${meta.title} width`}
                              className="px-2 py-1 rounded-md border border-black/12 bg-[#FAFAFA] text-[11px] font-medium text-[#27272A] hover:border-[#09090B] inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              {item.span === 'half' ? (
                                <>
                                  <Columns2 className="w-3 h-3" />
                                  Half Width
                                </>
                              ) : (
                                <>
                                  <Maximize2 className="w-3 h-3" />
                                  Full Width
                                </>
                              )}
                            </button>
                          )}

                          <div className="ml-auto flex items-center gap-1">
                            <button
                              type="button"
                              data-testid={`widget-up-${item.id}`}
                              disabled={idx === 0}
                              onClick={() => onChange(moveWidgetByStep(config, item.id, 'up'))}
                              aria-label={`Move ${meta.title} up`}
                              className="p-1 rounded border border-black/10 bg-white text-[#52525B] hover:text-[#09090B] hover:border-[#09090B] disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              data-testid={`widget-down-${item.id}`}
                              disabled={idx === config.widgets.length - 1}
                              onClick={() => onChange(moveWidgetByStep(config, item.id, 'down'))}
                              aria-label={`Move ${meta.title} down`}
                              className="p-1 rounded border border-black/10 bg-white text-[#52525B] hover:text-[#09090B] hover:border-[#09090B] disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: KPI STRIP & QUICK-ACTION SHORTCUTS */}
        {activeTab === 'kpis' && (
          <div className="space-y-5">
            {/* Active KPIs with Ordering */}
            <section className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-xs font-semibold text-[#09090B]">
                  Primary KPI Strip ({config.kpis.length}/{MAX_VISIBLE_KPIS})
                </h3>
                <span className="text-[11px] text-[#71717A]">
                  Pick {MIN_VISIBLE_KPIS} to {MAX_VISIBLE_KPIS} live counters
                </span>
              </div>

              <div className="space-y-1.5">
                {config.kpis.map((kpiId: DashboardKpiId, idx) => {
                  const meta = kpiMetaMap.get(kpiId);
                  if (!meta) return null;
                  return (
                    <div
                      key={kpiId}
                      data-testid={`active-kpi-${kpiId}`}
                      className="px-3 py-2 rounded-lg bg-[#09090B] text-white flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">
                          {idx + 1}. {meta.label}
                        </p>
                        <p className="text-[10px] text-zinc-400 truncate">{meta.subtitle}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onChange(moveKpiMetric(config, kpiId, 'left'))}
                          aria-label={`Move ${meta.label} earlier`}
                          className="p-1 rounded hover:bg-white/15 disabled:opacity-30"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === config.kpis.length - 1}
                          onClick={() => onChange(moveKpiMetric(config, kpiId, 'right'))}
                          aria-label={`Move ${meta.label} later`}
                          className="p-1 rounded hover:bg-white/15 disabled:opacity-30"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          data-testid={`remove-kpi-${kpiId}`}
                          disabled={config.kpis.length <= MIN_VISIBLE_KPIS}
                          onClick={() => onChange(toggleKpiMetric(config, kpiId))}
                          aria-label={`Remove ${meta.label} KPI`}
                          className="p-1 rounded text-rose-300 hover:bg-white/15 disabled:opacity-30"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Addable KPIs */}
              <div className="pt-1 grid grid-cols-2 gap-1.5">
                {DASHBOARD_KPI_CATALOG.filter((k) => !config.kpis.includes(k.id)).map((meta) => {
                  const atMax = config.kpis.length >= MAX_VISIBLE_KPIS;
                  return (
                    <button
                      key={meta.id}
                      type="button"
                      data-testid={`add-kpi-${meta.id}`}
                      disabled={atMax}
                      onClick={() => onChange(toggleKpiMetric(config, meta.id))}
                      className="text-left p-2.5 rounded-lg border border-black/12 bg-white hover:border-[#09090B] transition-colors disabled:opacity-45"
                    >
                      <span className="text-xs font-medium text-[#09090B] block">
                        + {meta.label}
                      </span>
                      <span className="text-[10px] text-[#71717A] block truncate">
                        {meta.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>
              {config.kpis.length >= MAX_VISIBLE_KPIS && (
                <p className="text-[11px] text-[#71717A]">
                  Maximum {MAX_VISIBLE_KPIS} KPIs active. Remove one above to swap in another metric.
                </p>
              )}
            </section>

            {/* Quick-Action Shortcuts Picker */}
            <section className="pt-4 border-t border-black/[0.08] space-y-2.5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-xs font-semibold text-[#09090B]">
                  Quick-Action Shortcuts ({config.quickActions.length}/{MAX_QUICK_ACTIONS})
                </h3>
                <span className="text-[11px] text-[#71717A]">Pinned desk workflows</span>
              </div>

              {!config.widgets.find((w) => w.id === 'quick_actions_dock')?.visible && (
                <div className="p-2.5 rounded-lg bg-[#FAFAFA] border border-black/10 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#52525B]">Quick-Action Shortcuts widget is hidden.</span>
                  <button
                    type="button"
                    onClick={() => onChange(toggleWidgetVisibility(config, 'quick_actions_dock'))}
                    className="px-2.5 py-1 rounded bg-[#09090B] text-white text-[11px] font-medium whitespace-nowrap"
                  >
                    Show Dock
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-1.5">
                {DASHBOARD_QUICK_ACTION_CATALOG.map((action) => {
                  const selected = config.quickActions.includes(action.id);
                  const locked = action.targetModule ? !isModuleUnlocked(action.targetModule) : false;
                  const disabled =
                    (!selected && config.quickActions.length >= MAX_QUICK_ACTIONS) ||
                    (selected && config.quickActions.length <= 1);
                  return (
                    <button
                      key={action.id}
                      type="button"
                      data-testid={`quick-action-toggle-${action.id}`}
                      disabled={disabled}
                      onClick={() => onChange(toggleQuickAction(config, action.id as DashboardQuickActionId))}
                      className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                        selected
                          ? 'bg-[#FAFAFA] border-[#09090B] text-[#09090B]'
                          : 'bg-white border-black/10 text-[#52525B] hover:border-black/30'
                      } disabled:opacity-45`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-medium text-[#09090B]">{action.label}</span>
                          {locked && <Lock className="w-3 h-3 text-amber-700 shrink-0" />}
                        </div>
                        <span className="text-[11px] text-[#71717A] block truncate">
                          {action.description}
                        </span>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-[#09090B] border-[#09090B] text-white'
                            : 'border-black/20 bg-white'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Footer Save Status & Done CTA */}
      <div className="px-5 py-3.5 border-t border-black/[0.08] bg-[#FAFAFA]/90 flex items-center justify-between gap-3">
        <div className="min-w-0 text-[11px] text-[#52525B] flex items-center gap-1.5">
          {savingCloud ? (
            <>
              <Sparkles className="w-3.5 h-3.5 text-[#09090B] shrink-0" />
              <span className="truncate">Saving for {hotelName}…</span>
            </>
          ) : (
            <>
              <LayoutGrid className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="truncate">Auto-saved per hotel</span>
            </>
          )}
        </div>
        <button
          type="button"
          data-testid="done-customizing-btn"
          onClick={onClose}
          className="px-4 py-2 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          Done Customizing
        </button>
      </div>
    </aside>
  );
}
