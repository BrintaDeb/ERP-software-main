import { OSModule } from '../types/hotel';

export type DashboardWidgetId =
  | 'kpi_strip'
  | 'quick_actions_dock'
  | 'hospitality_pulse'
  | 'executive_yield'
  | 'shift_handover'
  | 'operations_autopilot'
  | 'room_rack'
  | 'revenue_mix'
  | 'recent_activity'
  | 'seven_day_forecast'
  | 'night_audit_readiness'
  | 'yield_simulator';

export type DashboardKpiId =
  | 'gross_revenue'
  | 'occupancy'
  | 'adr'
  | 'revpar'
  | 'active_kots'
  | 'banquets'
  | 'trevpar'
  | 'dirty_rooms'
  | 'direct_mix'
  | 'pending_balance';

export type DashboardQuickActionId =
  | 'open_pms'
  | 'flash_report'
  | 'night_audit'
  | 'tape_chart'
  | 'pos_kds'
  | 'banquet_beo'
  | 'housekeeping'
  | 'guest_crm'
  | 'whatsapp_desk'
  | 'enterprise_hub';

export type DashboardPresetId =
  | 'full_command'
  | 'front_desk_focus'
  | 'banquet_fnb'
  | 'owner_executive'
  | 'boutique_minimal';

export type DashboardDensity = 'comfortable' | 'compact';
export type DashboardWidgetSpan = 'full' | 'half';

export interface DashboardWidgetLayoutItem {
  id: DashboardWidgetId;
  visible: boolean;
  span: DashboardWidgetSpan;
}

export interface HotelDashboardConfig {
  version: number;
  presetId: DashboardPresetId | 'custom';
  density: DashboardDensity;
  showHeroStrip: boolean;
  customGreeting: string;
  kpis: DashboardKpiId[];
  quickActions: DashboardQuickActionId[];
  widgets: DashboardWidgetLayoutItem[];
  updatedAt: string;
}

export interface DashboardWidgetMeta {
  id: DashboardWidgetId;
  title: string;
  description: string;
  category: 'Operations' | 'Revenue & Yield' | 'Front Desk' | 'Control';
  defaultSpan: DashboardWidgetSpan;
  supportsHalfSpan: boolean;
  relatedModule?: OSModule;
}

export interface DashboardKpiMeta {
  id: DashboardKpiId;
  label: string;
  subtitle: string;
  targetModule?: OSModule;
}

export interface DashboardQuickActionMeta {
  id: DashboardQuickActionId;
  label: string;
  description: string;
  targetModule?: OSModule;
}

export interface DashboardPresetMeta {
  id: DashboardPresetId;
  name: string;
  tagline: string;
  idealFor: string;
}

export const MIN_VISIBLE_KPIS = 2;
export const MAX_VISIBLE_KPIS = 6;
export const MAX_QUICK_ACTIONS = 6;

export const DASHBOARD_WIDGET_CATALOG: DashboardWidgetMeta[] = [
  {
    id: 'kpi_strip',
    title: 'Primary KPI Strip',
    description: 'Customizable row of 2 to 6 live financial and operations counters.',
    category: 'Control',
    defaultSpan: 'full',
    supportsHalfSpan: false,
  },
  {
    id: 'quick_actions_dock',
    title: 'Quick-Action Shortcuts',
    description: 'One-tap pinned hotel workflow buttons chosen by your front desk.',
    category: 'Control',
    defaultSpan: 'full',
    supportsHalfSpan: false,
  },
  {
    id: 'hospitality_pulse',
    title: '7-Day Hospitality Pulse & Room Pods',
    description: 'Interactive 7-day curve chart paired with floor-by-floor room pods.',
    category: 'Front Desk',
    defaultSpan: 'full',
    supportsHalfSpan: false,
    relatedModule: 'rooms',
  },
  {
    id: 'room_rack',
    title: 'Live Room Rack Matrix',
    description: 'Status-filtered room grid with inline guest folio inspector and 1-tap check-in.',
    category: 'Front Desk',
    defaultSpan: 'full',
    supportsHalfSpan: false,
    relatedModule: 'rooms',
  },
  {
    id: 'executive_yield',
    title: 'Executive Yield & Profitability',
    description: 'TRevPAR, estimated GOPPAR, Direct Mix savings, and 30-day run-rate.',
    category: 'Revenue & Yield',
    defaultSpan: 'half',
    supportsHalfSpan: true,
    relatedModule: 'finance',
  },
  {
    id: 'shift_handover',
    title: 'Smart Shift Handover Brief',
    description: 'Dirty room count, high-balance folios, low stock alerts, and WhatsApp dispatch.',
    category: 'Operations',
    defaultSpan: 'half',
    supportsHalfSpan: true,
  },
  {
    id: 'operations_autopilot',
    title: 'Operations Auto-Pilot & BAR Yield',
    description: 'One-click operational precision checks and dynamic BAR surge controls.',
    category: 'Operations',
    defaultSpan: 'full',
    supportsHalfSpan: false,
  },
  {
    id: 'revenue_mix',
    title: 'Revenue Mix Breakdown',
    description: 'Interactive department donut across Rooms, Restaurant/IRD, and Banquets.',
    category: 'Revenue & Yield',
    defaultSpan: 'half',
    supportsHalfSpan: true,
    relatedModule: 'finance',
  },
  {
    id: 'recent_activity',
    title: 'Recent Property Activity',
    description: 'Searchable live audit feed filterable by Front Desk, POS, Housekeeping, and Banquet.',
    category: 'Operations',
    defaultSpan: 'half',
    supportsHalfSpan: true,
  },
  {
    id: 'seven_day_forecast',
    title: '7-Day Occupancy & Pickup Forecast',
    description: 'Forward 7-day occupancy bars, arrivals/departures, and projected room pickup.',
    category: 'Front Desk',
    defaultSpan: 'full',
    supportsHalfSpan: false,
    relatedModule: 'rooms',
  },
  {
    id: 'night_audit_readiness',
    title: 'Night-Audit Readiness Matrix',
    description: 'Pre-close blocker checklist across Housekeeping, KDS, KYC, and Stock.',
    category: 'Operations',
    defaultSpan: 'half',
    supportsHalfSpan: true,
    relatedModule: 'finance',
  },
  {
    id: 'yield_simulator',
    title: 'Monthly Yield & GOP Simulator',
    description: 'Interactive 30-day revenue and operating profit scenario planner.',
    category: 'Revenue & Yield',
    defaultSpan: 'half',
    supportsHalfSpan: true,
    relatedModule: 'finance',
  },
];

export const DASHBOARD_KPI_CATALOG: DashboardKpiMeta[] = [
  { id: 'gross_revenue', label: 'Gross Revenue', subtitle: 'Rooms · F&B · Banquet' },
  { id: 'occupancy', label: 'Occupancy', subtitle: 'Occupied / total rooms', targetModule: 'rooms' },
  { id: 'adr', label: 'ADR', subtitle: 'Avg. Daily Rate', targetModule: 'channels' },
  { id: 'revpar', label: 'RevPAR', subtitle: 'Rev / Avail. Room', targetModule: 'finance' },
  { id: 'active_kots', label: 'Active KOTs', subtitle: 'Kitchen & dining tables', targetModule: 'pos' },
  { id: 'banquets', label: 'Banquets', subtitle: 'Scheduled venue events', targetModule: 'banquet' },
  { id: 'trevpar', label: 'TRevPAR', subtitle: 'Total Rev / Avail. Room', targetModule: 'finance' },
  { id: 'dirty_rooms', label: 'Dirty Rooms', subtitle: 'Pending housekeeping', targetModule: 'housekeeping' },
  { id: 'direct_mix', label: 'Direct Mix', subtitle: 'Commission-free share', targetModule: 'channels' },
  { id: 'pending_balance', label: 'High-Bal Due', subtitle: 'Open folio receivables', targetModule: 'rooms' },
];

export const DASHBOARD_QUICK_ACTION_CATALOG: DashboardQuickActionMeta[] = [
  { id: 'open_pms', label: 'Front Office PMS', description: 'Check-ins, rooms & folios', targetModule: 'rooms' },
  { id: 'tape_chart', label: 'Room Tape Chart', description: '7-day visual availability', targetModule: 'rooms' },
  { id: 'flash_report', label: 'Daily Flash Report', description: 'Executive printable digest' },
  { id: 'night_audit', label: 'Night Audit & GST', description: 'Close business day', targetModule: 'finance' },
  { id: 'pos_kds', label: 'POS & Kitchen KDS', description: 'Table orders & room KOTs', targetModule: 'pos' },
  { id: 'banquet_beo', label: 'Banquet & BEO', description: 'Events, halls & advances', targetModule: 'banquet' },
  { id: 'housekeeping', label: 'Housekeeping Desk', description: 'Room cleaning & MEP', targetModule: 'housekeeping' },
  { id: 'guest_crm', label: 'Guest CRM & B2B', description: 'VIPs, corporate & loyalty', targetModule: 'crm' },
  { id: 'whatsapp_desk', label: 'WhatsApp Desk', description: 'Automated guest messages', targetModule: 'whatsapp' },
  { id: 'enterprise_hub', label: 'Enterprise & Staff ID', description: 'Verification, CRS & chain', targetModule: 'enterprise' },
];

export const DASHBOARD_PRESETS: DashboardPresetMeta[] = [
  {
    id: 'full_command',
    name: 'Full Command Suite',
    tagline: 'Balanced visibility across front desk, F&B, yield, and night audit.',
    idealFor: 'Full-service hotels & multi-outlet properties',
  },
  {
    id: 'front_desk_focus',
    name: 'Front Desk & Rooms Focus',
    tagline: 'Prioritizes Room Rack, Tape Forecast, Dirty Rooms, and Shift Handover.',
    idealFor: 'City business hotels & high-turnover reception desks',
  },
  {
    id: 'banquet_fnb',
    name: 'Banquet & F&B Venue',
    tagline: 'Centers Banquets, Active KOTs, Revenue Mix, and Auto-Pilot alerts.',
    idealFor: 'Wedding lawns, convention halls & dining-led hotels',
  },
  {
    id: 'owner_executive',
    name: 'GM & Owner Financial Brief',
    tagline: 'Highlights TRevPAR, GOPPAR, Monthly Yield Simulator, and Night Audit.',
    idealFor: 'Owners, asset managers & general managers',
  },
  {
    id: 'boutique_minimal',
    name: 'Boutique Minimal',
    tagline: 'Airy 4-KPI strip, Live Room Rack, 7-Day Forecast, and Activity log.',
    idealFor: 'Boutique suites, homestays & compact express hotels',
  },
];

const WIDGET_MAP = new Map<DashboardWidgetId, DashboardWidgetMeta>(
  DASHBOARD_WIDGET_CATALOG.map((w) => [w.id, w])
);

const VALID_KPI_SET = new Set<DashboardKpiId>(DASHBOARD_KPI_CATALOG.map((k) => k.id));
const VALID_ACTION_SET = new Set<DashboardQuickActionId>(
  DASHBOARD_QUICK_ACTION_CATALOG.map((a) => a.id)
);

function buildWidgetList(
  visibleInOrder: Array<{ id: DashboardWidgetId; span?: DashboardWidgetSpan }>,
  hiddenIds?: DashboardWidgetId[]
): DashboardWidgetLayoutItem[] {
  const seen = new Set<DashboardWidgetId>();
  const list: DashboardWidgetLayoutItem[] = [];

  for (const item of visibleInOrder) {
    const meta = WIDGET_MAP.get(item.id);
    if (!meta || seen.has(item.id)) continue;
    seen.add(item.id);
    const span: DashboardWidgetSpan =
      item.span === 'half' && meta.supportsHalfSpan
        ? 'half'
        : item.span === 'full'
          ? 'full'
          : meta.defaultSpan;
    list.push({ id: item.id, visible: true, span });
  }

  for (const id of hiddenIds || []) {
    const meta = WIDGET_MAP.get(id);
    if (!meta || seen.has(id)) continue;
    seen.add(id);
    list.push({ id, visible: false, span: meta.defaultSpan });
  }

  for (const meta of DASHBOARD_WIDGET_CATALOG) {
    if (!seen.has(meta.id)) {
      list.push({ id: meta.id, visible: false, span: meta.defaultSpan });
    }
  }

  return list;
}

export function applyDashboardPreset(
  presetId: DashboardPresetId,
  existingGreeting = ''
): HotelDashboardConfig {
  const now = new Date().toISOString();
  switch (presetId) {
    case 'front_desk_focus':
      return {
        version: 1,
        presetId,
        density: 'comfortable',
        showHeroStrip: true,
        customGreeting: existingGreeting,
        kpis: ['occupancy', 'dirty_rooms', 'adr', 'pending_balance', 'gross_revenue'],
        quickActions: ['open_pms', 'tape_chart', 'housekeeping', 'night_audit', 'flash_report'],
        widgets: buildWidgetList([
          { id: 'kpi_strip' },
          { id: 'quick_actions_dock' },
          { id: 'room_rack' },
          { id: 'hospitality_pulse' },
          { id: 'seven_day_forecast' },
          { id: 'shift_handover', span: 'half' },
          { id: 'night_audit_readiness', span: 'half' },
          { id: 'recent_activity', span: 'full' },
        ]),
        updatedAt: now,
      };

    case 'banquet_fnb':
      return {
        version: 1,
        presetId,
        density: 'comfortable',
        showHeroStrip: true,
        customGreeting: existingGreeting,
        kpis: ['gross_revenue', 'banquets', 'active_kots', 'trevpar', 'occupancy'],
        quickActions: ['banquet_beo', 'pos_kds', 'open_pms', 'whatsapp_desk', 'flash_report'],
        widgets: buildWidgetList([
          { id: 'kpi_strip' },
          { id: 'quick_actions_dock' },
          { id: 'revenue_mix', span: 'half' },
          { id: 'shift_handover', span: 'half' },
          { id: 'operations_autopilot' },
          { id: 'hospitality_pulse' },
          { id: 'recent_activity', span: 'half' },
          { id: 'executive_yield', span: 'half' },
        ]),
        updatedAt: now,
      };

    case 'owner_executive':
      return {
        version: 1,
        presetId,
        density: 'comfortable',
        showHeroStrip: true,
        customGreeting: existingGreeting,
        kpis: ['gross_revenue', 'trevpar', 'revpar', 'adr', 'direct_mix', 'occupancy'],
        quickActions: ['flash_report', 'night_audit', 'open_pms', 'enterprise_hub'],
        widgets: buildWidgetList([
          { id: 'kpi_strip' },
          { id: 'executive_yield', span: 'half' },
          { id: 'revenue_mix', span: 'half' },
          { id: 'yield_simulator', span: 'half' },
          { id: 'night_audit_readiness', span: 'half' },
          { id: 'seven_day_forecast' },
          { id: 'shift_handover', span: 'half' },
          { id: 'recent_activity', span: 'half' },
        ]),
        updatedAt: now,
      };

    case 'boutique_minimal':
      return {
        version: 1,
        presetId,
        density: 'compact',
        showHeroStrip: true,
        customGreeting: existingGreeting,
        kpis: ['gross_revenue', 'occupancy', 'adr', 'dirty_rooms'],
        quickActions: ['open_pms', 'tape_chart', 'housekeeping', 'flash_report'],
        widgets: buildWidgetList([
          { id: 'kpi_strip' },
          { id: 'quick_actions_dock' },
          { id: 'room_rack' },
          { id: 'seven_day_forecast' },
          { id: 'recent_activity', span: 'full' },
        ]),
        updatedAt: now,
      };

    case 'full_command':
    default:
      return {
        version: 1,
        presetId: 'full_command',
        density: 'comfortable',
        showHeroStrip: true,
        customGreeting: existingGreeting,
        kpis: ['gross_revenue', 'occupancy', 'adr', 'revpar', 'active_kots', 'banquets'],
        quickActions: ['open_pms', 'tape_chart', 'flash_report', 'night_audit', 'pos_kds', 'banquet_beo'],
        widgets: buildWidgetList(
          [
            { id: 'kpi_strip' },
            { id: 'hospitality_pulse' },
            { id: 'executive_yield', span: 'half' },
            { id: 'shift_handover', span: 'half' },
            { id: 'operations_autopilot' },
            { id: 'room_rack' },
            { id: 'revenue_mix', span: 'half' },
            { id: 'recent_activity', span: 'half' },
            { id: 'seven_day_forecast' },
            { id: 'night_audit_readiness', span: 'half' },
            { id: 'yield_simulator', span: 'half' },
          ],
          ['quick_actions_dock']
        ),
        updatedAt: now,
      };
  }
}

export function inferDefaultPresetForProperty(propertyKind?: string): DashboardPresetId {
  const kind = (propertyKind || '').toLowerCase();
  if (kind.includes('banquet') && !kind.includes('hotel') && !kind.includes('resort')) {
    return 'banquet_fnb';
  }
  if (kind.includes('boutique') || kind.includes('express') || kind.includes('suites')) {
    return 'front_desk_focus';
  }
  return 'full_command';
}

export function createDefaultDashboardConfig(propertyKind?: string): HotelDashboardConfig {
  return applyDashboardPreset(inferDefaultPresetForProperty(propertyKind));
}

export function sanitizeDashboardConfig(
  raw: unknown,
  fallbackPropertyKind?: string
): HotelDashboardConfig {
  const fallback = createDefaultDashboardConfig(fallbackPropertyKind);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<HotelDashboardConfig>;

  const density: DashboardDensity = obj.density === 'compact' ? 'compact' : 'comfortable';
  const showHeroStrip = typeof obj.showHeroStrip === 'boolean' ? obj.showHeroStrip : true;
  const customGreeting =
    typeof obj.customGreeting === 'string'
      ? obj.customGreeting.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 140)
      : '';

  const validPresets = new Set<string>([
    'full_command',
    'front_desk_focus',
    'banquet_fnb',
    'owner_executive',
    'boutique_minimal',
    'custom',
  ]);
  const presetId =
    typeof obj.presetId === 'string' && validPresets.has(obj.presetId)
      ? (obj.presetId as HotelDashboardConfig['presetId'])
      : 'custom';

  // Sanitize KPIs (2 to 6 unique valid KPIs)
  const rawKpis = Array.isArray(obj.kpis) ? obj.kpis : fallback.kpis;
  const kpis: DashboardKpiId[] = [];
  for (const k of rawKpis) {
    if (typeof k === 'string' && VALID_KPI_SET.has(k as DashboardKpiId) && !kpis.includes(k as DashboardKpiId)) {
      kpis.push(k as DashboardKpiId);
      if (kpis.length >= MAX_VISIBLE_KPIS) break;
    }
  }
  for (const fk of fallback.kpis) {
    if (kpis.length >= MIN_VISIBLE_KPIS) break;
    if (!kpis.includes(fk)) kpis.push(fk);
  }

  // Sanitize quick actions (1 to 6 unique valid actions)
  const rawActions = Array.isArray(obj.quickActions) ? obj.quickActions : fallback.quickActions;
  const quickActions: DashboardQuickActionId[] = [];
  for (const a of rawActions) {
    if (
      typeof a === 'string' &&
      VALID_ACTION_SET.has(a as DashboardQuickActionId) &&
      !quickActions.includes(a as DashboardQuickActionId)
    ) {
      quickActions.push(a as DashboardQuickActionId);
      if (quickActions.length >= MAX_QUICK_ACTIONS) break;
    }
  }
  if (quickActions.length === 0) {
    quickActions.push('open_pms', 'flash_report', 'night_audit');
  }

  // Sanitize widgets preserving user order and filling in any new catalog widgets
  const seenWidgets = new Set<DashboardWidgetId>();
  const widgets: DashboardWidgetLayoutItem[] = [];
  if (Array.isArray(obj.widgets)) {
    for (const item of obj.widgets) {
      if (!item || typeof item !== 'object') continue;
      const wId = (item as DashboardWidgetLayoutItem).id;
      const meta = WIDGET_MAP.get(wId);
      if (!meta || seenWidgets.has(wId)) continue;
      seenWidgets.add(wId);
      const rawSpan = (item as DashboardWidgetLayoutItem).span;
      const span: DashboardWidgetSpan =
        rawSpan === 'half' && meta.supportsHalfSpan
          ? 'half'
          : rawSpan === 'full'
            ? 'full'
            : meta.defaultSpan;
      widgets.push({
        id: wId,
        visible: Boolean((item as DashboardWidgetLayoutItem).visible),
        span,
      });
    }
  }
  for (const fbItem of fallback.widgets) {
    if (!seenWidgets.has(fbItem.id)) {
      seenWidgets.add(fbItem.id);
      widgets.push({ ...fbItem });
    }
  }

  // Guarantee at least 1 widget remains visible
  if (!widgets.some((w) => w.visible) && widgets.length > 0) {
    widgets[0] = { ...widgets[0], visible: true };
  }

  return {
    version: 1,
    presetId,
    density,
    showHeroStrip,
    customGreeting,
    kpis,
    quickActions,
    widgets,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : new Date().toISOString(),
  };
}

export function toggleWidgetVisibility(
  config: HotelDashboardConfig,
  widgetId: DashboardWidgetId
): HotelDashboardConfig {
  const target = config.widgets.find((w) => w.id === widgetId);
  if (!target) return config;
  const visibleCount = config.widgets.filter((w) => w.visible).length;
  if (target.visible && visibleCount <= 1) {
    return config;
  }
  return {
    ...config,
    presetId: 'custom',
    widgets: config.widgets.map((w) =>
      w.id === widgetId ? { ...w, visible: !w.visible } : w
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function toggleWidgetSpan(
  config: HotelDashboardConfig,
  widgetId: DashboardWidgetId
): HotelDashboardConfig {
  const meta = WIDGET_MAP.get(widgetId);
  if (!meta || !meta.supportsHalfSpan) return config;
  return {
    ...config,
    presetId: 'custom',
    widgets: config.widgets.map((w) =>
      w.id === widgetId ? { ...w, span: w.span === 'half' ? 'full' : 'half' } : w
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function moveWidgetByStep(
  config: HotelDashboardConfig,
  widgetId: DashboardWidgetId,
  direction: 'up' | 'down',
  onlyAcrossVisible = false
): HotelDashboardConfig {
  const idx = config.widgets.findIndex((w) => w.id === widgetId);
  if (idx === -1) return config;

  let targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (onlyAcrossVisible) {
    const step = direction === 'up' ? -1 : 1;
    let cursor = idx + step;
    while (cursor >= 0 && cursor < config.widgets.length && !config.widgets[cursor].visible) {
      cursor += step;
    }
    targetIdx = cursor;
  }

  if (targetIdx < 0 || targetIdx >= config.widgets.length) return config;
  const next = [...config.widgets];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return {
    ...config,
    presetId: 'custom',
    widgets: next,
    updatedAt: new Date().toISOString(),
  };
}

export function reorderWidgetsById(
  config: HotelDashboardConfig,
  draggedId: DashboardWidgetId,
  targetId: DashboardWidgetId
): HotelDashboardConfig {
  if (draggedId === targetId) return config;
  const fromIdx = config.widgets.findIndex((w) => w.id === draggedId);
  const toIdx = config.widgets.findIndex((w) => w.id === targetId);
  if (fromIdx === -1 || toIdx === -1) return config;
  const next = [...config.widgets];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return {
    ...config,
    presetId: 'custom',
    widgets: next,
    updatedAt: new Date().toISOString(),
  };
}

export function toggleKpiMetric(
  config: HotelDashboardConfig,
  kpiId: DashboardKpiId
): HotelDashboardConfig {
  if (!VALID_KPI_SET.has(kpiId)) return config;
  const exists = config.kpis.includes(kpiId);
  if (exists) {
    if (config.kpis.length <= MIN_VISIBLE_KPIS) return config;
    return {
      ...config,
      presetId: 'custom',
      kpis: config.kpis.filter((k) => k !== kpiId),
      updatedAt: new Date().toISOString(),
    };
  }
  if (config.kpis.length >= MAX_VISIBLE_KPIS) return config;
  return {
    ...config,
    presetId: 'custom',
    kpis: [...config.kpis, kpiId],
    updatedAt: new Date().toISOString(),
  };
}

export function moveKpiMetric(
  config: HotelDashboardConfig,
  kpiId: DashboardKpiId,
  direction: 'left' | 'right'
): HotelDashboardConfig {
  const idx = config.kpis.indexOf(kpiId);
  if (idx === -1) return config;
  const targetIdx = direction === 'left' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= config.kpis.length) return config;
  const next = [...config.kpis];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return {
    ...config,
    presetId: 'custom',
    kpis: next,
    updatedAt: new Date().toISOString(),
  };
}

export function toggleQuickAction(
  config: HotelDashboardConfig,
  actionId: DashboardQuickActionId
): HotelDashboardConfig {
  if (!VALID_ACTION_SET.has(actionId)) return config;
  const exists = config.quickActions.includes(actionId);
  if (exists) {
    if (config.quickActions.length <= 1) return config;
    return {
      ...config,
      presetId: 'custom',
      quickActions: config.quickActions.filter((a) => a !== actionId),
      updatedAt: new Date().toISOString(),
    };
  }
  if (config.quickActions.length >= MAX_QUICK_ACTIONS) return config;
  return {
    ...config,
    presetId: 'custom',
    quickActions: [...config.quickActions, actionId],
    updatedAt: new Date().toISOString(),
  };
}

export function exportDashboardConfigJson(config: HotelDashboardConfig): string {
  return JSON.stringify(sanitizeDashboardConfig(config), null, 2);
}

export function importDashboardConfigJson(
  jsonText: string,
  fallbackPropertyKind?: string
): { ok: true; config: HotelDashboardConfig } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { widgets?: unknown }).widgets)) {
      return { ok: false, error: 'Invalid layout file: missing widgets list.' };
    }
    return { ok: true, config: sanitizeDashboardConfig(parsed, fallbackPropertyKind) };
  } catch {
    return { ok: false, error: 'Could not parse JSON layout template.' };
  }
}
