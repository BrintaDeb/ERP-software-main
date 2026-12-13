import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BedDouble,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Columns2,
  Copy,
  Cpu,
  EyeOff,
  FileSpreadsheet,
  GripVertical,
  Lock,
  Maximize2,
  MessageCircle,
  Moon,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { LiveEvent, OSModule, RoomStatus } from '../../types/hotel';
import { useAurestaStore } from '../../store/useAurestaStore';
import { useSecurityStore } from '../../store/useSecurityStore';
import { LockableFeatureKey } from '../../utils/featurePaywallEngine';
import {
  calculateDashboardKpis,
  calculateRoomFolioSummary,
  formatINR,
} from '../../utils/hotelLogic';
import {
  analyzeOperationalPrecision,
  AutomationExecutionSummary,
} from '../../utils/erpAutomationEngine';
import { buildTapeChartGrid } from '../../utils/erpIntelligenceEngine';
import {
  buildShiftHandoverBrief,
  computeExecutiveModelMetrics,
} from '../../utils/erpModelUpgradeEngine';
import {
  computeNightAuditReadiness,
  simulateMonthlyYieldProjection,
} from '../../utils/whiteLabelEngine';
import {
  createDefaultDashboardConfig,
  DASHBOARD_QUICK_ACTION_CATALOG,
  DASHBOARD_WIDGET_CATALOG,
  DashboardKpiId,
  DashboardQuickActionId,
  DashboardWidgetId,
  DashboardWidgetLayoutItem,
  HotelDashboardConfig,
  moveWidgetByStep,
  reorderWidgetsById,
  sanitizeDashboardConfig,
  toggleWidgetSpan,
  toggleWidgetVisibility,
} from '../../utils/dashboardCustomizationEngine';
import { PreCheckInKycModal } from './GuestKycVerificationPanel';
import { ExecutiveFlashReportModal } from './ExecutiveFlashReportModal';
import { InteractiveVisualsDeck } from './InteractiveVisualsDeck';
import { DashboardCustomizerDrawer } from './DashboardCustomizerDrawer';

interface CommandDashboardProps {
  onNavigateModule: (mod: OSModule) => void;
  onOpenTapeChart?: () => void;
}

const STREAM_FILTERS: ('All' | LiveEvent['module'])[] = [
  'All',
  'Front Desk',
  'Housekeeping',
  'POS / KDS',
  'QR Concierge',
  'Channels',
  'Procurement',
  'Banquet',
  'Night Audit',
];

const ROOM_STATUS_STYLE: Record<
  RoomStatus,
  { label: string; border: string; bg: string; text: string }
> = {
  occupied: {
    label: 'Occupied',
    border: 'border-[#09090B]/35',
    bg: 'bg-[#F4F4F5]',
    text: 'text-[#09090B]',
  },
  vacant_clean: {
    label: 'Vacant Clean',
    border: 'border-emerald-200',
    bg: 'bg-emerald-50/70',
    text: 'text-emerald-800',
  },
  reserved: {
    label: 'Reserved',
    border: 'border-sky-200',
    bg: 'bg-sky-50/70',
    text: 'text-sky-800',
  },
  housekeeping: {
    label: 'Dirty / HK',
    border: 'border-amber-200',
    bg: 'bg-amber-50/80',
    text: 'text-amber-900',
  },
  maintenance: {
    label: 'Out of Order',
    border: 'border-rose-200',
    bg: 'bg-rose-50/80',
    text: 'text-rose-800',
  },
};

const KPI_GRID_COLS: Record<number, string> = {
  2: 'grid-cols-2 lg:grid-cols-2',
  3: 'grid-cols-2 md:grid-cols-3 lg:grid-cols-3',
  4: 'grid-cols-2 md:grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-2 md:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 md:grid-cols-3 lg:grid-cols-6',
};

const QUICK_ACTION_GRID_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6',
};

const LOCKABLE_MODULES = new Set<string>([
  'rooms',
  'housekeeping',
  'channels',
  'pos',
  'concierge',
  'banquet',
  'crm',
  'finance',
  'inventory',
  'whatsapp',
]);

function readLocalHotelLayout(hotelId: string, propertyKind?: string): HotelDashboardConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`hotelos_dashboard_layout_v1_${hotelId}`);
    if (!raw) return null;
    return sanitizeDashboardConfig(JSON.parse(raw), propertyKind);
  } catch {
    return null;
  }
}

function writeLocalHotelLayout(hotelId: string, config: HotelDashboardConfig) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`hotelos_dashboard_layout_v1_${hotelId}`, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function CommandDashboard({
  onNavigateModule,
  onOpenTapeChart,
}: CommandDashboardProps) {
  const {
    state,
    updateRoomStatus,
    checkInRoom,
    runSmartAutoPilot,
    applyDynamicYieldRates,
    openWhatsAppModal,
    updateDashboardLayout,
  } = useAurestaStore();
  const { activeHotel, hotelEntitlements, session, getAuthHeaders, checkFeatureAccess } =
    useSecurityStore();

  const activeHotelId = activeHotel?.id || state.propertyConfig.propertyId || 'default-property';
  const activeHotelName = activeHotel?.businessName || state.propertyConfig.hotelName;
  const activePropertyKind = activeHotel?.propertyKind;

  // Per-Hotel Customizable Dashboard Config State
  const [dashboardConfig, setDashboardConfig] = useState<HotelDashboardConfig>(() => {
    const localSaved = readLocalHotelLayout(activeHotelId, activePropertyKind);
    if (localSaved) return localSaved;
    if (state.propertyConfig.dashboardLayout) {
      return sanitizeDashboardConfig(state.propertyConfig.dashboardLayout, activePropertyKind);
    }
    return createDefaultDashboardConfig(activePropertyKind);
  });
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);
  const [draggedCanvasWidgetId, setDraggedCanvasWidgetId] = useState<DashboardWidgetId | null>(
    null
  );
  const saveTimerRef = useRef<number | null>(null);

  // Sync per-hotel layout when switching hotels or once hotel Bearer session is established
  useEffect(() => {
    let cancelled = false;
    const localSaved = readLocalHotelLayout(activeHotelId, activePropertyKind);
    if (localSaved) {
      setDashboardConfig(localSaved);
    } else if (state.propertyConfig.dashboardLayout) {
      setDashboardConfig(
        sanitizeDashboardConfig(state.propertyConfig.dashboardLayout, activePropertyKind)
      );
    } else {
      setDashboardConfig(createDefaultDashboardConfig(activePropertyKind));
    }

    if (!session?.hotelToken) return () => { cancelled = true; };

    (async () => {
      try {
        const res = await fetch('/api/hotel/dashboard-layout', {
          headers: getAuthHeaders(),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { customized?: boolean; layout?: HotelDashboardConfig };
        if (data.customized && data.layout && !cancelled) {
          const sanitized = sanitizeDashboardConfig(data.layout, activePropertyKind);
          setDashboardConfig(sanitized);
          writeLocalHotelLayout(activeHotelId, sanitized);
        }
      } catch {
        // Offline / local fallback remains active
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeHotelId, activePropertyKind, session?.hotelToken]);

  const handleDashboardConfigChange = useCallback(
    (next: HotelDashboardConfig) => {
      const clean = sanitizeDashboardConfig(next, activePropertyKind);
      setDashboardConfig(clean);
      writeLocalHotelLayout(activeHotelId, clean);
      updateDashboardLayout(clean);

      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (session?.hotelToken) {
        setSavingLayout(true);
        saveTimerRef.current = window.setTimeout(async () => {
          try {
            await fetch('/api/hotel/dashboard-layout', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                ...getAuthHeaders(),
              },
              body: JSON.stringify({ layout: clean }),
            });
          } catch {
            // Encrypted local persistence already saved
          } finally {
            setSavingLayout(false);
          }
        }, 280);
      }
    },
    [activeHotelId, activePropertyKind, getAuthHeaders, session?.hotelToken, updateDashboardLayout]
  );

  const isModuleUnlocked = useCallback(
    (mod: OSModule): boolean => {
      if (mod === 'dashboard' || mod === 'rooms' || mod === 'settings') return true;
      if (mod === 'enterprise') {
        return (
          checkFeatureAccess('staff_id_payroll').allowed ||
          checkFeatureAccess('chain_crs').allowed ||
          checkFeatureAccess('payment_gateway').allowed
        );
      }
      if (LOCKABLE_MODULES.has(mod)) {
        return checkFeatureAccess(mod as LockableFeatureKey).allowed;
      }
      return true;
    },
    [checkFeatureAccess]
  );

  const [activeSegmentKey, setActiveSegmentKey] = useState<string | null>(null);
  const [streamFilter, setStreamFilter] = useState<'All' | LiveEvent['module']>('All');
  const [streamQuery, setStreamQuery] = useState('');
  const [roomFilter, setRoomFilter] = useState<'all' | RoomStatus>('all');
  const [selectedRoomNumber, setSelectedRoomNumber] = useState<string | null>(null);
  const [kycGateRoomNumber, setKycGateRoomNumber] = useState<string | null>(null);
  const [showFlashModal, setShowFlashModal] = useState(false);
  const [selectedForecastDate, setSelectedForecastDate] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [autoPilotResult, setAutoPilotResult] = useState<AutomationExecutionSummary | null>(null);
  const [yieldNotice, setYieldNotice] = useState<string | null>(null);
  const [copiedHandover, setCopiedHandover] = useState(false);

  const kycGateRoom = useMemo(
    () => state.rooms.find((r) => r.number === kycGateRoomNumber) ?? null,
    [state.rooms, kycGateRoomNumber]
  );

  const kpis = useMemo(() => calculateDashboardKpis(state, state.businessDate), [state]);
  const precision = useMemo(() => analyzeOperationalPrecision(state), [state]);
  const readiness = useMemo(() => computeNightAuditReadiness(state), [state]);
  const executiveModel = useMemo(() => computeExecutiveModelMetrics(state), [state]);
  const shiftBrief = useMemo(
    () => buildShiftHandoverBrief(state, state.lastSyncedAt || 'Live'),
    [state]
  );
  const [simOccPct, setSimOccPct] = useState(78);
  const [simAdr, setSimAdr] = useState(8200);
  const [simBanquets, setSimBanquets] = useState(6);
  const [simFnbPerRoom, setSimFnbPerRoom] = useState(1450);

  const yieldProjection = useMemo(
    () =>
      simulateMonthlyYieldProjection({
        totalRooms: state.rooms.length,
        targetOccupancyPct: simOccPct,
        targetAdr: simAdr,
        monthlyBanquetEvents: simBanquets,
        avgBanquetValue: 185000,
        fnbCapturePerOccupiedRoom: simFnbPerRoom,
      }),
    [state.rooms.length, simOccPct, simAdr, simBanquets, simFnbPerRoom]
  );

  const forecastTape = useMemo(
    () => buildTapeChartGrid(state.rooms, state.roomCategories, state.businessDate, 7),
    [state.rooms, state.roomCategories, state.businessDate]
  );

  const selectedRoom = useMemo(
    () => state.rooms.find((r) => r.number === selectedRoomNumber) ?? null,
    [state.rooms, selectedRoomNumber]
  );

  const selectedRoomFolio = useMemo(
    () => (selectedRoom ? calculateRoomFolioSummary(selectedRoom) : null),
    [selectedRoom]
  );

  const filteredRooms = useMemo(
    () =>
      roomFilter === 'all' ? state.rooms : state.rooms.filter((r) => r.status === roomFilter),
    [state.rooms, roomFilter]
  );

  const segments = useMemo(() => {
    const total = Math.max(1, kpis.totalRevenue);
    const roomPct = Math.round((kpis.roomRevenue / total) * 100);
    const fnbPct = Math.round((kpis.fnbRevenue / total) * 100);
    return [
      {
        key: 'rooms',
        shortLabel: 'ROOMS',
        label: 'Room Tariff & Add-ons',
        amount: kpis.roomRevenue,
        pct: roomPct,
        color: '#09090B',
        targetModule: 'rooms' as OSModule,
      },
      {
        key: 'fnb',
        shortLabel: 'DINING',
        label: 'Restaurant & In-Room Dining',
        amount: kpis.fnbRevenue,
        pct: fnbPct,
        color: '#047857',
        targetModule: 'pos' as OSModule,
      },
      {
        key: 'banquet',
        shortLabel: 'BANQUET',
        label: 'Banquet Collections',
        amount: kpis.banquetRevenue,
        pct: Math.max(0, 100 - roomPct - fnbPct),
        color: '#71717A',
        targetModule: 'banquet' as OSModule,
      },
    ];
  }, [kpis]);

  const focusedSegment = segments.find((s) => s.key === activeSegmentKey) ?? null;

  const filteredStream = useMemo(() => {
    const q = streamQuery.trim().toLowerCase();
    return state.liveEvents.filter((ev) => {
      if (streamFilter !== 'All' && ev.module !== streamFilter) return false;
      if (
        q &&
        !ev.title.toLowerCase().includes(q) &&
        !ev.detail.toLowerCase().includes(q) &&
        !ev.module.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [state.liveEvents, streamFilter, streamQuery]);

  const widgetMetaMap = useMemo(
    () => new Map(DASHBOARD_WIDGET_CATALOG.map((w) => [w.id, w])),
    []
  );
  const quickActionMap = useMemo(
    () => new Map(DASHBOARD_QUICK_ACTION_CATALOG.map((a) => [a.id, a])),
    []
  );

  const flashAction = (msg: string) => {
    setActionToast(msg);
    window.setTimeout(() => setActionToast(null), 3200);
  };

  const handleTriggerQuickAction = (actionId: DashboardQuickActionId) => {
    switch (actionId) {
      case 'open_pms':
        onNavigateModule('rooms');
        break;
      case 'tape_chart':
        if (onOpenTapeChart) onOpenTapeChart();
        else onNavigateModule('rooms');
        break;
      case 'flash_report':
        setShowFlashModal(true);
        break;
      case 'night_audit':
        onNavigateModule('finance');
        break;
      case 'pos_kds':
        onNavigateModule('pos');
        break;
      case 'banquet_beo':
        onNavigateModule('banquet');
        break;
      case 'housekeeping':
        onNavigateModule('housekeeping');
        break;
      case 'guest_crm':
        onNavigateModule('crm');
        break;
      case 'whatsapp_desk':
        onNavigateModule('whatsapp');
        break;
      case 'enterprise_hub':
        onNavigateModule('enterprise');
        break;
    }
  };

  const isCompact = dashboardConfig.density === 'compact';
  const cellPad = isCompact ? 'p-3' : 'p-4';
  const panelPad = isCompact ? 'p-3.5' : 'p-4 sm:p-5';
  const visibleWidgets = useMemo(
    () => dashboardConfig.widgets.filter((w) => w.visible),
    [dashboardConfig.widgets]
  );

  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const renderKpiCard = (kpiId: DashboardKpiId) => {
    switch (kpiId) {
      case 'gross_revenue':
        return (
          <div key={kpiId} data-testid="kpi-card-gross_revenue" className={`${cellPad} bg-white/50`}>
            <p className="text-[11px] font-medium text-[#52525B]">Gross Revenue</p>
            <p
              data-testid="kpi-total-revenue"
              className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums"
            >
              {formatINR(kpis.totalRevenue)}
            </p>
            <p className="text-[11px] text-[#71717A] mt-1">Rooms · F&amp;B · Banquet</p>
          </div>
        );

      case 'occupancy':
        return (
          <button
            key={kpiId}
            type="button"
            data-testid="kpi-card-occupancy"
            onClick={() => onNavigateModule('rooms')}
            className={`text-left ${cellPad} hover:bg-[#FAFAFA] transition-colors group`}
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#52525B]">Occupancy</p>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B]" />
            </div>
            <p
              data-testid="kpi-occupancy"
              className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums"
            >
              {kpis.occupancyPct}%
            </p>
            <div className="mt-1.5 h-1 w-full rounded-full bg-[#E4E4E7] overflow-hidden">
              <div
                className="h-full bg-[#09090B] transition-all duration-300"
                style={{ width: `${kpis.occupancyPct}%` }}
              />
            </div>
            <p className="text-[11px] text-[#71717A] mt-1 tabular-nums">
              {kpis.occupiedCount}/{kpis.totalRooms} rooms
            </p>
          </button>
        );

      case 'adr':
        return (
          <button
            key={kpiId}
            type="button"
            data-testid="kpi-card-adr"
            onClick={() => onNavigateModule('channels')}
            className={`text-left ${cellPad} hover:bg-[#FAFAFA] transition-colors group`}
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#52525B]">ADR</p>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B]" />
            </div>
            <p
              data-testid="kpi-adr"
              className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums"
            >
              {formatINR(kpis.adr)}
            </p>
            <p className="text-[11px] text-[#71717A] mt-1">Avg. Daily Rate</p>
          </button>
        );

      case 'revpar':
        return (
          <button
            key={kpiId}
            type="button"
            data-testid="kpi-card-revpar"
            onClick={() => onNavigateModule('finance')}
            className={`text-left ${cellPad} hover:bg-[#FAFAFA] transition-colors group`}
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#52525B]">RevPAR</p>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B]" />
            </div>
            <p
              data-testid="kpi-revpar"
              className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums"
            >
              {formatINR(kpis.revpar)}
            </p>
            <p className="text-[11px] text-[#71717A] mt-1">Rev / Avail. Room</p>
          </button>
        );

      case 'active_kots':
        return (
          <button
            key={kpiId}
            type="button"
            data-testid="kpi-card-active_kots"
            onClick={() => onNavigateModule('pos')}
            className={`text-left ${cellPad} hover:bg-[#FAFAFA] transition-colors group`}
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#52525B]">Active KOTs</p>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B]" />
            </div>
            <p
              data-testid="kpi-pending-kots"
              className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums"
            >
              {kpis.pendingKotCount}
            </p>
            <p className="text-[11px] text-amber-800 mt-1 tabular-nums">
              {kpis.activeTablesCount}/{kpis.totalTablesCount} tables busy
            </p>
          </button>
        );

      case 'banquets':
        return (
          <button
            key={kpiId}
            type="button"
            data-testid="kpi-card-banquets"
            onClick={() => onNavigateModule('banquet')}
            className={`text-left ${cellPad} hover:bg-[#FAFAFA] transition-colors group`}
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#52525B]">Banquets</p>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B]" />
            </div>
            <p className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums">
              {state.banquetEvents.length}
            </p>
            <p className="text-[11px] text-[#71717A] mt-1 tabular-nums">
              {kpis.banquetTodayCount} scheduled today
            </p>
          </button>
        );

      case 'trevpar':
        return (
          <button
            key={kpiId}
            type="button"
            data-testid="kpi-card-trevpar"
            onClick={() => onNavigateModule('finance')}
            className={`text-left ${cellPad} hover:bg-[#FAFAFA] transition-colors group`}
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#52525B]">TRevPAR</p>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B]" />
            </div>
            <p className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums">
              {formatINR(executiveModel.trevpar)}
            </p>
            <p className="text-[11px] text-emerald-800 mt-1 tabular-nums">
              {executiveModel.estimatedOperatingMarginPct}% est. margin
            </p>
          </button>
        );

      case 'dirty_rooms':
        return (
          <button
            key={kpiId}
            type="button"
            data-testid="kpi-card-dirty_rooms"
            onClick={() => onNavigateModule('housekeeping')}
            className={`text-left ${cellPad} hover:bg-[#FAFAFA] transition-colors group`}
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#52525B]">Dirty Rooms</p>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B]" />
            </div>
            <p className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums">
              {shiftBrief.dirtyRooms}
            </p>
            <p className="text-[11px] text-amber-800 mt-1">Pending housekeeping</p>
          </button>
        );

      case 'direct_mix':
        return (
          <button
            key={kpiId}
            type="button"
            data-testid="kpi-card-direct_mix"
            onClick={() => onNavigateModule('channels')}
            className={`text-left ${cellPad} hover:bg-[#FAFAFA] transition-colors group`}
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#52525B]">Direct Mix</p>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B]" />
            </div>
            <p className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums">
              {executiveModel.directSharePct}%
            </p>
            <p className="text-[11px] text-emerald-800 mt-1 tabular-nums">
              {formatINR(executiveModel.otaCommissionSavedInr)} saved
            </p>
          </button>
        );

      case 'pending_balance':
        return (
          <button
            key={kpiId}
            type="button"
            data-testid="kpi-card-pending_balance"
            onClick={() => onNavigateModule('rooms')}
            className={`text-left ${cellPad} hover:bg-[#FAFAFA] transition-colors group`}
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-[#52525B]">High-Bal Due</p>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B]" />
            </div>
            <p className="font-mono text-xl font-semibold text-[#09090B] mt-1 tabular-nums">
              {formatINR(shiftBrief.highBalanceTotalInr)}
            </p>
            <p className="text-[11px] text-[#71717A] mt-1 tabular-nums">
              {shiftBrief.highBalanceFoliosCount} open folios
            </p>
          </button>
        );
    }
  };

  const renderWidgetBody = (widgetId: DashboardWidgetId) => {
    switch (widgetId) {
      case 'kpi_strip': {
        const colsClass = KPI_GRID_COLS[dashboardConfig.kpis.length] || KPI_GRID_COLS[6];
        return (
          <div
            data-testid="dashboard-kpi-strip"
            className={`ios-glass-panel grid ${colsClass} divide-y md:divide-y-0 md:divide-x divide-black/[0.06] overflow-hidden`}
          >
            {dashboardConfig.kpis.map((kpiId) => renderKpiCard(kpiId))}
          </div>
        );
      }

      case 'quick_actions_dock':
        return (
          <section
            data-testid="dashboard-quick-actions-dock"
            aria-label="Quick Action Shortcuts"
            className={`ios-glass-panel ${panelPad} space-y-2.5`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#09090B]">
                Quick-Action Shortcuts
              </h2>
              <span className="text-[11px] text-[#71717A]">
                Pinned for {activeHotelName}
              </span>
            </div>
            <div
              className={`grid gap-2 ${
                QUICK_ACTION_GRID_COLS[dashboardConfig.quickActions.length] ||
                QUICK_ACTION_GRID_COLS[6]
              }`}
            >
              {dashboardConfig.quickActions.map((actionId) => {
                const meta = quickActionMap.get(actionId);
                if (!meta) return null;
                const locked = meta.targetModule ? !isModuleUnlocked(meta.targetModule) : false;
                return (
                  <button
                    key={actionId}
                    type="button"
                    data-testid={`dock-action-${actionId}`}
                    onClick={() => handleTriggerQuickAction(actionId)}
                    className="text-left px-3 py-2.5 rounded-xl bg-white/85 border border-black/10 hover:border-[#09090B] hover:bg-white transition-colors group"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[#09090B] truncate">
                        {meta.label}
                      </span>
                      {locked ? (
                        <Lock className="w-3 h-3 text-amber-700 shrink-0" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#09090B] shrink-0" />
                      )}
                    </div>
                    <p className="text-[10px] text-[#71717A] mt-0.5 truncate">
                      {meta.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        );

      case 'hospitality_pulse':
        return (
          <InteractiveVisualsDeck
            onNavigateModule={onNavigateModule}
            onOpenTapeChart={onOpenTapeChart}
          />
        );

      case 'executive_yield':
        return (
          <section
            data-testid="executive-model-upgrade-panel"
            aria-label="Executive Yield and Profitability Model"
            className="erp-panel p-4 h-full flex flex-col justify-between space-y-3.5"
          >
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-2.5">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#09090B]" />
                  <h2 className="text-xs font-semibold text-[#09090B]">
                    Executive Yield &amp; Profitability Model
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[#71717A]">Property Health</span>
                  <span
                    data-testid="executive-performance-grade"
                    className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold border tabular-nums ${
                      executiveModel.performanceScore >= 80
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : executiveModel.performanceScore >= 65
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {executiveModel.performanceGrade} · {executiveModel.performanceScore}/100
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-2.5 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                  <p className="text-[10px] uppercase tracking-wider text-[#71717A]">TRevPAR</p>
                  <p className="font-mono text-sm font-semibold text-[#09090B] mt-0.5 tabular-nums">
                    {formatINR(executiveModel.trevpar)}
                  </p>
                  <p className="text-[10px] text-[#71717A] mt-0.5">Total Rev / Room</p>
                </div>
                <div className="p-2.5 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                  <p className="text-[10px] uppercase tracking-wider text-[#71717A]">Est. GOPPAR</p>
                  <p className="font-mono text-sm font-semibold text-emerald-800 mt-0.5 tabular-nums">
                    {formatINR(executiveModel.goppar)}
                  </p>
                  <p className="text-[10px] text-[#71717A] mt-0.5">
                    {executiveModel.estimatedOperatingMarginPct}% Op. Margin
                  </p>
                </div>
                <div className="p-2.5 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                  <p className="text-[10px] uppercase tracking-wider text-[#71717A]">Direct Mix</p>
                  <p className="font-mono text-sm font-semibold text-[#09090B] mt-0.5 tabular-nums">
                    {executiveModel.directSharePct}% Direct
                  </p>
                  <p className="text-[10px] text-emerald-800 mt-0.5 tabular-nums">
                    {formatINR(executiveModel.otaCommissionSavedInr)} OTA saved
                  </p>
                </div>
                <div className="p-2.5 rounded-md bg-[#FAFAFA] border border-[#E4E4E7]">
                  <p className="text-[10px] uppercase tracking-wider text-[#71717A]">30-Day Run-Rate</p>
                  <p className="font-mono text-sm font-semibold text-[#09090B] mt-0.5 tabular-nums">
                    {formatINR(executiveModel.projectedMonthlyRunRateInr)}
                  </p>
                  <p className="text-[10px] text-[#71717A] mt-0.5">
                    F&amp;B Capture {executiveModel.fnbCapturePct}%
                  </p>
                </div>
              </div>
            </div>

            <div className="px-3 py-2 rounded-md bg-[#FAFAFA] border border-[#E4E4E7] flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52525B]">
              <span className="font-semibold text-[#09090B]">Focus Watch:</span>
              {executiveModel.bottlenecks.slice(0, 2).map((b, idx) => (
                <span key={idx} className="inline-flex items-center gap-1">
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  {b}
                </span>
              ))}
            </div>
          </section>
        );

      case 'shift_handover':
        return (
          <section
            data-testid="shift-handover-panel"
            aria-label="Smart Shift Handover Brief"
            className="erp-panel p-4 h-full flex flex-col justify-between gap-3"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 border-b border-[#E4E4E7] pb-2.5">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-[#09090B]" />
                  <h2 className="text-xs font-semibold text-[#09090B]">
                    Smart Shift Handover Brief
                  </h2>
                </div>
                <span className="font-mono text-[10px] text-[#71717A] tabular-nums">
                  {shiftBrief.businessDate}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="p-2 rounded bg-[#FAFAFA] border border-[#E4E4E7]">
                  <p className="font-mono text-sm font-semibold text-[#09090B] tabular-nums">
                    {shiftBrief.dirtyRooms}
                  </p>
                  <p className="text-[10px] text-[#71717A]">Dirty Rooms</p>
                </div>
                <div className="p-2 rounded bg-[#FAFAFA] border border-[#E4E4E7]">
                  <p className="font-mono text-sm font-semibold text-amber-900 tabular-nums">
                    {shiftBrief.highBalanceFoliosCount}
                  </p>
                  <p className="text-[10px] text-[#71717A]">High-Bal Folios</p>
                </div>
                <div className="p-2 rounded bg-[#FAFAFA] border border-[#E4E4E7]">
                  <p className="font-mono text-sm font-semibold text-[#09090B] tabular-nums">
                    {shiftBrief.lowStockItemsCount}
                  </p>
                  <p className="text-[10px] text-[#71717A]">Low Stock SKUs</p>
                </div>
              </div>

              <p className="text-[11px] text-[#52525B] leading-snug">
                High-balance exposure:{' '}
                <strong className="font-mono text-[#09090B]">
                  {formatINR(shiftBrief.highBalanceTotalInr)}
                </strong>{' '}
                · {shiftBrief.openKots} active KOTs · {shiftBrief.upcomingBanquetsCount} active banquets.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E4E4E7]">
              <button
                type="button"
                data-testid="copy-shift-handover-btn"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shiftBrief.whatsappText);
                    setCopiedHandover(true);
                    flashAction('Copied Shift Handover Brief to clipboard.');
                    window.setTimeout(() => setCopiedHandover(false), 2000);
                  } catch {
                    flashAction('Clipboard unavailable — use Send Owner WhatsApp.');
                  }
                }}
                className="flex-1 py-1.5 px-2.5 rounded-md border border-[#D4D4D8] bg-white text-[#09090B] hover:border-[#09090B] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedHandover ? 'Copied' : 'Copy Shift Brief'}
              </button>
              <button
                type="button"
                data-testid="whatsapp-shift-handover-btn"
                onClick={() =>
                  openWhatsAppModal({
                    title: `Shift Handover Brief · ${shiftBrief.businessDate}`,
                    recipientName: `${state.propertyConfig.hotelName} Owner`,
                    recipientPhone: state.whatsappConfig.ownerPhone || state.propertyConfig.phone,
                    triggerType: 'Shift Handover',
                    message: shiftBrief.whatsappText,
                  })
                }
                className="flex-1 py-1.5 px-2.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                Owner WhatsApp
              </button>
            </div>
          </section>
        );

      case 'operations_autopilot':
        return (
          <section
            data-testid="erp-precision-autopilot-panel"
            aria-label="Operations Automation"
            className="erp-panel overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#E4E4E7] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#09090B]">
                  <Cpu className="w-3.5 h-3.5" />
                  Operations Auto-Pilot
                </span>
                <span
                  data-testid="erp-precision-score"
                  className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium border tabular-nums ${
                    precision.precisionScorePct >= 90
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : precision.precisionScorePct >= 70
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {precision.precisionScorePct}% Precision
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono text-[#52525B] tabular-nums">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  {precision.totalFolioLinesChecked} GST lines · {precision.folioDiscrepancies} errors
                </span>
              </div>

              <button
                type="button"
                data-testid="run-smart-autopilot-btn"
                onClick={() => {
                  const summary = runSmartAutoPilot();
                  setYieldNotice(null);
                  setAutoPilotResult(summary);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Zap className="w-3.5 h-3.5" />
                {precision.totalAutomatedActionsPending > 0
                  ? `Run Auto-Pilot (${precision.totalAutomatedActionsPending})`
                  : 'Run Auto-Pilot'}
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[#E4E4E7] bg-white">
              <button
                type="button"
                onClick={() => onNavigateModule('housekeeping')}
                className="text-left px-4 py-3 hover:bg-[#FAFAFA] transition-colors group"
              >
                <div className="flex items-center justify-between text-[11px] text-[#52525B]">
                  <span>Dirty Rooms</span>
                  <ArrowUpRight className="w-3 h-3 text-[#A1A1AA] group-hover:text-[#09090B]" />
                </div>
                <p
                  data-testid="autopilot-dirty-pending"
                  className="font-mono text-lg font-semibold text-[#09090B] mt-0.5 tabular-nums"
                >
                  {precision.pendingDirtyRoomNumbers.length}
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigateModule('inventory')}
                className="text-left px-4 py-3 hover:bg-[#FAFAFA] transition-colors group"
              >
                <div className="flex items-center justify-between text-[11px] text-[#52525B]">
                  <span>Low-Stock POs</span>
                  <ArrowUpRight className="w-3 h-3 text-[#A1A1AA] group-hover:text-[#09090B]" />
                </div>
                <p
                  data-testid="autopilot-po-pending"
                  className="font-mono text-lg font-semibold text-[#09090B] mt-0.5 tabular-nums"
                >
                  {precision.lowStockNeedingPo.length}
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigateModule('pos')}
                className="text-left px-4 py-3 hover:bg-[#FAFAFA] transition-colors group"
              >
                <div className="flex items-center justify-between text-[11px] text-[#52525B]">
                  <span>Unbilled Room KOTs</span>
                  <ArrowUpRight className="w-3 h-3 text-[#A1A1AA] group-hover:text-[#09090B]" />
                </div>
                <p
                  data-testid="autopilot-kot-pending"
                  className="font-mono text-lg font-semibold text-[#09090B] mt-0.5 tabular-nums"
                >
                  {precision.readyRoomKotsToPost.length}
                  {precision.unbilledRoomKotValue > 0 && (
                    <span className="text-xs font-normal text-[#71717A] ml-1.5">
                      ({formatINR(precision.unbilledRoomKotValue)})
                    </span>
                  )}
                </p>
              </button>

              <button
                type="button"
                onClick={() => onNavigateModule('concierge')}
                className="text-left px-4 py-3 hover:bg-[#FAFAFA] transition-colors group"
              >
                <div className="flex items-center justify-between text-[11px] text-[#52525B]">
                  <span>QR Tickets</span>
                  <ArrowUpRight className="w-3 h-3 text-[#A1A1AA] group-hover:text-[#09090B]" />
                </div>
                <p
                  data-testid="autopilot-qr-pending"
                  className="font-mono text-lg font-semibold text-[#09090B] mt-0.5 tabular-nums"
                >
                  {precision.newConciergeRequests.length}
                </p>
              </button>
            </div>

            <div className="px-4 py-2.5 border-t border-[#E4E4E7] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <TrendingUp className="w-3.5 h-3.5 text-[#52525B] shrink-0" />
                <span className="font-medium text-[#09090B] truncate">
                  BAR Yield: {precision.dynamicYield.label}
                </span>
                <span className="hidden md:inline text-[#71717A] truncate">
                  · {precision.dynamicYield.rationale}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {precision.dynamicYield.suggestedDeltaPct !== 0 ? (
                  <button
                    type="button"
                    data-testid="apply-dynamic-yield-btn"
                    onClick={() => {
                      const res = applyDynamicYieldRates(precision.dynamicYield.suggestedDeltaPct);
                      setAutoPilotResult(null);
                      setYieldNotice(res.message);
                    }}
                    className="px-2.5 py-1 rounded bg-[#09090B] text-white hover:bg-[#27272A] text-[11px] font-medium transition-colors whitespace-nowrap"
                  >
                    Apply {precision.dynamicYield.suggestedDeltaPct > 0 ? '+' : ''}
                    {precision.dynamicYield.suggestedDeltaPct}% BAR
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      data-testid="apply-dynamic-yield-btn"
                      onClick={() => {
                        const res = applyDynamicYieldRates(10);
                        setAutoPilotResult(null);
                        setYieldNotice(res.message);
                      }}
                      className="px-2.5 py-1 rounded bg-white border border-[#D4D4D8] text-[#09090B] hover:border-[#09090B] text-[11px] font-medium transition-colors whitespace-nowrap"
                    >
                      +10% Surge BAR
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const res = applyDynamicYieldRates(-8);
                        setAutoPilotResult(null);
                        setYieldNotice(res.message);
                      }}
                      className="px-2.5 py-1 rounded bg-white border border-[#E4E4E7] text-[#52525B] hover:border-[#09090B] hover:text-[#09090B] text-[11px] font-medium transition-colors whitespace-nowrap"
                    >
                      -8% Boost
                    </button>
                  </>
                )}
              </div>
            </div>

            {(autoPilotResult || yieldNotice) && (
              <div
                role="status"
                data-testid="autopilot-execution-summary"
                className="px-4 py-2.5 border-t border-emerald-200 bg-emerald-50 text-xs text-emerald-900 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span className="font-medium truncate">
                    {autoPilotResult ? autoPilotResult.summaryLine : yieldNotice}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAutoPilotResult(null);
                    setYieldNotice(null);
                  }}
                  aria-label="Dismiss notice"
                  className="p-0.5 text-emerald-800 hover:text-emerald-950"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>
        );

      case 'room_rack':
        return (
          <div data-testid="command-floor-matrix" className={`erp-panel ${panelPad} space-y-3.5`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-3">
              <div className="flex items-baseline gap-2">
                <h2 className="text-sm font-semibold text-[#09090B]">Live Room Rack</h2>
                <span className="font-mono text-xs text-[#71717A] tabular-nums">
                  {state.rooms.length} rooms
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ['all', `All (${state.rooms.length})`],
                    ['occupied', `Occupied (${state.rooms.filter((r) => r.status === 'occupied').length})`],
                    [
                      'vacant_clean',
                      `Vacant (${state.rooms.filter((r) => r.status === 'vacant_clean').length})`,
                    ],
                    ['reserved', `Reserved (${state.rooms.filter((r) => r.status === 'reserved').length})`],
                    [
                      'housekeeping',
                      `Dirty (${state.rooms.filter((r) => r.status === 'housekeeping').length})`,
                    ],
                  ] as const
                ).map(([statusKey, label]) => (
                  <button
                    key={statusKey}
                    type="button"
                    onClick={() => setRoomFilter(statusKey)}
                    className={`px-2.5 py-1 rounded text-[11px] border transition-colors whitespace-nowrap tabular-nums ${
                      roomFilter === statusKey
                        ? 'bg-[#09090B] text-white border-[#09090B] font-medium'
                        : 'bg-[#FAFAFA] text-[#52525B] border-[#E4E4E7] hover:border-[#09090B]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
              {filteredRooms.map((room) => {
                const st = ROOM_STATUS_STYLE[room.status];
                const isSelected = selectedRoomNumber === room.number;
                return (
                  <button
                    key={room.number}
                    type="button"
                    data-testid={`matrix-room-${room.number}`}
                    onClick={() =>
                      setSelectedRoomNumber((prev) => (prev === room.number ? null : room.number))
                    }
                    className={`erp-interactive-tile p-2.5 border text-left ${st.bg} ${
                      isSelected ? 'border-[#09090B] ring-1 ring-[#09090B]' : st.border
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-xs font-semibold text-[#09090B] tabular-nums">
                        {room.number}
                      </span>
                      <span className={`text-[9px] uppercase font-mono font-medium ${st.text}`}>
                        {room.status === 'vacant_clean'
                          ? 'CLEAN'
                          : room.status === 'housekeeping'
                            ? 'DIRTY'
                            : room.status === 'maintenance'
                              ? 'OOO'
                              : room.status.slice(0, 3).toUpperCase()}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#52525B] truncate mt-1">
                      {room.currentGuest?.guestName ?? st.label}
                    </p>
                  </button>
                );
              })}
            </div>

            <AnimatePresence>
              {selectedRoom && (
                <motion.div
                  initial={{ opacity: 0, y: -3 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.12 }}
                  data-testid="matrix-room-inspector"
                  className="p-3.5 rounded-md bg-[#FAFAFA] border border-[#D4D4D8] flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#09090B]">
                        Room {selectedRoom.number}
                      </span>
                      <span className="text-[#A1A1AA]">·</span>
                      <span className="text-[#27272A]">
                        {state.roomCategories.find((c) => c.id === selectedRoom.categoryId)?.name ??
                          selectedRoom.categoryId}
                      </span>
                      <span className="text-[#A1A1AA]">·</span>
                      <span className={`font-medium ${ROOM_STATUS_STYLE[selectedRoom.status].text}`}>
                        {ROOM_STATUS_STYLE[selectedRoom.status].label}
                      </span>
                    </div>
                    {selectedRoom.currentGuest && selectedRoomFolio ? (
                      <p className="text-[#52525B] tabular-nums">
                        <strong className="text-[#09090B]">{selectedRoom.currentGuest.guestName}</strong>{' '}
                        · Out {selectedRoom.currentGuest.checkOut} · Due:{' '}
                        <span className="font-mono font-medium text-[#09090B]">
                          {formatINR(selectedRoomFolio.pendingBalance)}
                        </span>
                      </p>
                    ) : (
                      <p className="text-[#52525B]">Floor {selectedRoom.floor}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedRoom.status === 'housekeeping' && (
                      <button
                        type="button"
                        data-testid="matrix-mark-clean-btn"
                        onClick={() => {
                          updateRoomStatus(selectedRoom.number, 'vacant_clean');
                          flashAction(`Room ${selectedRoom.number} marked Vacant Clean.`);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Clean
                      </button>
                    )}
                    {selectedRoom.status === 'reserved' && (
                      <button
                        type="button"
                        data-testid="matrix-checkin-btn"
                        onClick={() => {
                          if (
                            selectedRoom.currentGuest?.kycStatus === 'verified' &&
                            selectedRoom.currentGuest?.kycVaultRecordId
                          ) {
                            checkInRoom(selectedRoom.number);
                            flashAction(`Checked in Room ${selectedRoom.number}.`);
                          } else {
                            setKycGateRoomNumber(selectedRoom.number);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-medium"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {selectedRoom.currentGuest?.kycStatus === 'verified'
                          ? 'Check-In'
                          : 'Verify ID & Check-In'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigateModule('rooms')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-white border border-[#D4D4D8] text-[#09090B] hover:border-[#09090B] text-xs font-medium transition-colors"
                    >
                      Open PMS
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRoomNumber(null)}
                      aria-label="Close room inspector"
                      className="p-1 text-[#71717A] hover:text-[#09090B]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {actionToast && (
              <div className="p-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{actionToast}</span>
              </div>
            )}
          </div>
        );

      case 'revenue_mix': {
        let cumulativeOffset = 0;
        return (
          <section
            data-testid="revenue-mix-panel"
            aria-label="Revenue Mix"
            className={`erp-panel ${panelPad} h-full space-y-4`}
          >
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <h2 className="text-sm font-semibold text-[#09090B]">Revenue Mix</h2>
              {focusedSegment ? (
                <button
                  type="button"
                  onClick={() => onNavigateModule(focusedSegment.targetModule)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#09090B] text-white text-[11px] font-medium"
                >
                  Open {focusedSegment.shortLabel}
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              ) : (
                <span className="font-mono text-[11px] text-[#71717A]">Click segment to filter</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
              <div className="sm:col-span-5 flex items-center justify-center">
                <svg
                  viewBox="0 0 160 160"
                  className="w-40 h-40"
                  role="img"
                  aria-label="Revenue breakdown chart"
                >
                  <circle cx="80" cy="80" r={radius} fill="none" stroke="#F4F4F5" strokeWidth="14" />
                  {segments.map((seg) => {
                    const dashLength = (seg.pct / 100) * circumference;
                    const dashOffset = -cumulativeOffset;
                    cumulativeOffset += dashLength;
                    const isFocused = activeSegmentKey === seg.key;
                    const dimmed = activeSegmentKey !== null && !isFocused;
                    return (
                      <circle
                        key={seg.key}
                        cx="80"
                        cy="80"
                        r={radius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={isFocused ? 17 : 14}
                        opacity={dimmed ? 0.28 : 1}
                        strokeDasharray={`${dashLength} ${circumference - dashLength}`}
                        strokeDashoffset={dashOffset}
                        transform="rotate(-90 80 80)"
                        className="cursor-pointer transition-all duration-200"
                        onClick={() =>
                          setActiveSegmentKey((prev) => (prev === seg.key ? null : seg.key))
                        }
                      />
                    );
                  })}
                  <text
                    x="80"
                    y="73"
                    textAnchor="middle"
                    fill="#71717A"
                    fontSize="8"
                    fontWeight="600"
                    letterSpacing="1"
                  >
                    {focusedSegment ? focusedSegment.shortLabel : 'TOTAL'}
                  </text>
                  <text
                    x="80"
                    y="92"
                    textAnchor="middle"
                    fill="#09090B"
                    fontSize="13.5"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="600"
                  >
                    {formatINR(focusedSegment ? focusedSegment.amount : kpis.totalRevenue)}
                  </text>
                </svg>
              </div>

              <div className="sm:col-span-7 space-y-2.5">
                {segments.map((seg) => {
                  const isFocused = activeSegmentKey === seg.key;
                  return (
                    <button
                      key={seg.key}
                      type="button"
                      onClick={() =>
                        setActiveSegmentKey((prev) => (prev === seg.key ? null : seg.key))
                      }
                      className={`w-full text-left p-2.5 rounded-md border transition-colors space-y-1.5 ${
                        isFocused
                          ? 'bg-[#FAFAFA] border-[#09090B]'
                          : 'border-transparent hover:bg-[#FAFAFA] hover:border-[#E4E4E7]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="text-[#27272A] font-medium truncate">{seg.label}</span>
                        <span className="font-mono text-[#09090B] font-medium tabular-nums shrink-0">
                          {formatINR(seg.amount)}{' '}
                          <span className="text-[#71717A] font-normal">({seg.pct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#F4F4F5] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${Math.max(3, seg.pct)}%`, backgroundColor: seg.color }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        );
      }

      case 'recent_activity':
        return (
          <section
            data-testid="recent-activity-panel"
            aria-label="Recent Activity"
            className={`erp-panel ${panelPad} h-full flex flex-col`}
          >
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3 mb-3 gap-2">
              <h2 className="text-sm font-semibold text-[#09090B]">Recent Activity</h2>
              <span className="font-mono text-[11px] text-[#71717A] tabular-nums shrink-0">
                {filteredStream.length} events
              </span>
            </div>

            <div className="relative mb-2.5">
              <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={streamQuery}
                onChange={(e) => setStreamQuery(e.target.value)}
                placeholder="Filter activity…"
                aria-label="Filter live activity"
                className="w-full pl-8 pr-3 py-1.5 bg-[#FAFAFA] border border-[#E4E4E7] text-xs text-[#09090B] placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#09090B]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 pb-2.5 mb-2.5 border-b border-[#E4E4E7]">
              {STREAM_FILTERS.map((mod) => {
                const active = streamFilter === mod;
                return (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => setStreamFilter(mod)}
                    className={`px-2 py-0.5 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#09090B] text-white font-medium'
                        : 'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B]'
                    }`}
                  >
                    {mod}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2.5 max-h-[240px] overflow-y-auto pr-1">
              {filteredStream.length === 0 ? (
                <div className="py-6 text-center space-y-1">
                  <AlertTriangle className="w-4 h-4 text-[#71717A] mx-auto" />
                  <p className="text-xs text-[#71717A]">No matching events.</p>
                </div>
              ) : (
                filteredStream.slice(0, 12).map((ev) => (
                  <div
                    key={ev.id}
                    className="pb-2.5 border-b border-[#F4F4F5] last:border-b-0 flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[10px] text-[#71717A]">
                        <span className="font-medium text-[#27272A]">{ev.module}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{ev.timestamp}</span>
                      </div>
                      <p className="text-xs text-[#09090B] font-medium mt-0.5">{ev.title}</p>
                      <p className="text-[11px] text-[#71717A] truncate">{ev.detail}</p>
                    </div>
                    {typeof ev.amount === 'number' && (
                      <span className="font-mono text-xs font-medium text-[#09090B] tabular-nums shrink-0 mt-0.5">
                        {formatINR(ev.amount)}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        );

      case 'seven_day_forecast':
        return (
          <div data-testid="dashboard-7day-forecast" className={`erp-panel ${panelPad} space-y-3.5`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-3">
              <div className="flex items-center gap-2">
                <CalendarRange className="w-4 h-4 text-[#09090B]" />
                <h2 className="text-sm font-semibold text-[#09090B]">
                  7-Day Occupancy &amp; Pickup Forecast
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-mono text-[#52525B] tabular-nums">
                  Avg <strong className="text-[#09090B]">{forecastTape.avgSevenDayOccupancyPct}%</strong>
                </span>
                <span className="font-mono text-[#52525B] tabular-nums">
                  7D Pickup{' '}
                  <strong className="text-[#09090B]">
                    {formatINR(forecastTape.sevenDayProjectedRoomRevenue)}
                  </strong>
                </span>
                <button
                  type="button"
                  data-testid="dashboard-open-tape-chart-btn"
                  onClick={() => (onOpenTapeChart ? onOpenTapeChart() : onNavigateModule('rooms'))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D4D4D8] bg-white text-[11px] font-medium text-[#09090B] hover:border-[#09090B] transition-colors"
                >
                  Open Tape Chart
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {forecastTape.dayMetrics.map((day) => {
                const isSelected =
                  selectedForecastDate === day.date || (!selectedForecastDate && day.isToday);
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setSelectedForecastDate(day.date)}
                    className={`text-left p-3 rounded-md border transition-colors ${
                      isSelected
                        ? 'bg-[#09090B] text-white border-[#09090B]'
                        : 'bg-[#FAFAFA] text-[#09090B] border-[#E4E4E7] hover:border-[#09090B]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold">
                        {day.dayShort} {day.dayNum}
                      </span>
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          isSelected ? 'text-zinc-300' : 'text-[#71717A]'
                        }`}
                      >
                        {day.monthShort}
                      </span>
                    </div>

                    <div className="mt-2.5 h-10 flex items-end">
                      <div
                        className={`w-full rounded-xs overflow-hidden h-full flex items-end ${
                          isSelected ? 'bg-white/15' : 'bg-[#E4E4E7]'
                        }`}
                      >
                        <div
                          className={`w-full transition-all duration-300 ${
                            isSelected ? 'bg-white' : 'bg-[#09090B]'
                          }`}
                          style={{ height: `${Math.max(8, day.occupancyPct)}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-2 flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-sm font-semibold">{day.occupancyPct}%</span>
                      <span
                        className={`text-[10px] ${
                          isSelected ? 'text-emerald-300' : 'text-emerald-700'
                        }`}
                      >
                        {day.availableCount} free
                      </span>
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-[10px] tabular-nums ${
                        isSelected ? 'text-zinc-300' : 'text-[#52525B]'
                      }`}
                    >
                      {formatINR(day.projectedRoomRevenue)}
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-[9px] tabular-nums ${
                        isSelected ? 'text-zinc-400' : 'text-[#71717A]'
                      }`}
                    >
                      +{day.arrivalsCount} arr · -{day.departuresCount} dep
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );

      case 'night_audit_readiness':
        return (
          <section
            data-testid="night-audit-readiness-panel"
            className={`erp-panel ${panelPad} h-full space-y-3.5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-3">
              <div>
                <h2 className="text-sm font-semibold text-[#09090B]">
                  Night-Audit Readiness &amp; Departmental Health
                </h2>
                <p className="text-[11px] text-[#71717A] mt-0.5">
                  Live pre-close blockers across Housekeeping, KDS, FRRO/KYC, Stock &amp; Engineering
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-semibold text-[#09090B] tabular-nums">
                  {readiness.readinessScore}%
                </span>
                <span
                  className={`text-[11px] font-mono px-2 py-0.5 border ${
                    readiness.blockersCount === 0
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-900 border-amber-200'
                  }`}
                >
                  {readiness.blockersCount === 0
                    ? 'Audit Clear'
                    : `${readiness.blockersCount} Pending`}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {readiness.checks.map((check) => (
                <button
                  key={check.id}
                  type="button"
                  data-testid={`readiness-check-${check.id}`}
                  onClick={() => onNavigateModule(check.targetModule)}
                  className="text-left p-3 rounded border border-[#E4E4E7] bg-[#FAFAFA] hover:border-[#09090B] hover:bg-white transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#52525B]">{check.label}</span>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums ${
                        check.severity === 'ok'
                          ? 'text-emerald-700'
                          : check.severity === 'critical'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {check.count}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#71717A] mt-1 leading-snug">{check.detail}</p>
                </button>
              ))}
              <button
                type="button"
                onClick={() => onNavigateModule('finance')}
                className="text-left p-3 rounded border border-[#09090B] bg-[#09090B] text-white hover:bg-[#18181B] transition-colors flex flex-col justify-between"
              >
                <span className="text-[11px] uppercase tracking-wider text-zinc-300 font-mono">
                  Close Business Day
                </span>
                <span className="text-xs font-semibold mt-1 inline-flex items-center justify-between">
                  Open Night Audit
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </span>
              </button>
            </div>
          </section>
        );

      case 'yield_simulator':
        return (
          <section
            data-testid="yield-simulator-panel"
            className={`erp-panel ${panelPad} h-full space-y-3.5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-3">
              <div>
                <h2 className="text-sm font-semibold text-[#09090B]">
                  Monthly Yield &amp; GOP Simulator
                </h2>
                <p className="text-[11px] text-[#71717A] mt-0.5">
                  Interactive 30-day revenue &amp; operating profit model across {state.rooms.length} keys
                </p>
              </div>
              <span className="font-mono text-[11px] text-[#52525B] tabular-nums">
                {yieldProjection.monthlyRoomNights} room-nights / mo
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <label className="block space-y-1">
                <span className="flex items-center justify-between text-[11px] text-[#52525B]">
                  <span>Occupancy</span>
                  <strong className="font-mono text-[#09090B] tabular-nums">{simOccPct}%</strong>
                </span>
                <input
                  type="range"
                  min={20}
                  max={100}
                  step={2}
                  value={simOccPct}
                  onChange={(e) => setSimOccPct(Number(e.target.value))}
                  className="w-full accent-[#09090B]"
                  aria-label="Target Occupancy Percent"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#52525B] block">Target ADR (INR)</span>
                <input
                  type="number"
                  min={1500}
                  max={50000}
                  step={250}
                  value={simAdr}
                  onChange={(e) => setSimAdr(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-2 py-1 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono text-xs text-[#09090B] tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#52525B] block">Banquets / Mo</span>
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={simBanquets}
                  onChange={(e) => setSimBanquets(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-2 py-1 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono text-xs text-[#09090B] tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#52525B] block">F&amp;B / Occ. Room</span>
                <input
                  type="number"
                  min={0}
                  max={15000}
                  step={100}
                  value={simFnbPerRoom}
                  onChange={(e) => setSimFnbPerRoom(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-2 py-1 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono text-xs text-[#09090B] tabular-nums"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="p-2.5 rounded border border-[#E4E4E7] bg-[#FAFAFA]">
                <p className="text-[10px] uppercase tracking-wider text-[#71717A] font-mono">
                  Projected RevPAR
                </p>
                <p className="font-mono text-sm font-semibold text-[#09090B] tabular-nums mt-1">
                  {formatINR(yieldProjection.projectedRevpar)}
                </p>
              </div>
              <div className="p-2.5 rounded border border-[#E4E4E7] bg-[#FAFAFA]">
                <p className="text-[10px] uppercase tracking-wider text-[#71717A] font-mono">
                  Monthly Revenue
                </p>
                <p className="font-mono text-sm font-semibold text-[#09090B] tabular-nums mt-1">
                  {formatINR(yieldProjection.totalMonthlyRevenue)}
                </p>
              </div>
              <div className="p-2.5 rounded border border-emerald-200 bg-emerald-50/70">
                <p className="text-[10px] uppercase tracking-wider text-emerald-800 font-mono">
                  Est. Monthly GOP
                </p>
                <p className="font-mono text-sm font-semibold text-emerald-900 tabular-nums mt-1">
                  {formatINR(yieldProjection.projectedMonthlyGop)}
                </p>
              </div>
              <div className="p-2.5 rounded border border-[#E4E4E7] bg-[#FAFAFA]">
                <p className="text-[10px] uppercase tracking-wider text-[#71717A] font-mono">
                  Annual Run Rate
                </p>
                <p className="font-mono text-sm font-semibold text-[#09090B] tabular-nums mt-1">
                  {formatINR(yieldProjection.annualizedRunRate)}
                </p>
              </div>
            </div>
          </section>
        );
    }
  };

  return (
    <div
      className={`${isCompact ? 'space-y-3' : 'space-y-4'} ${
        isCustomizing ? 'xl:pr-[440px] transition-[padding] duration-200' : ''
      }`}
    >
      {/* Active Live Edit Banner */}
      {isCustomizing && (
        <div
          data-testid="dashboard-edit-mode-bar"
          className="px-4 py-2.5 rounded-xl bg-[#09090B] text-white flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="font-medium truncate">
              Editing Dashboard for {activeHotelName} — drag cards or use the studio panel to tailor your workspace.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsCustomizing(false)}
            className="px-3 py-1 rounded-lg bg-white text-[#09090B] font-semibold text-[11px] hover:bg-zinc-100 transition-colors whitespace-nowrap shrink-0"
          >
            Finish Editing
          </button>
        </div>
      )}

      {/* Compact Frosted-Glass Property & ERP Model Header */}
      {dashboardConfig.showHeroStrip ? (
        <div
          data-testid="dashboard-erp-model-strip"
          className="ios-glass-panel px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-lg sm:text-xl font-semibold text-[#09090B] tracking-tight truncate">
                {activeHotelName}
              </h1>
              <span className="font-mono text-xs text-[#52525B] tabular-nums">
                {state.businessDate}
              </span>
            </div>
            <p className="text-xs text-[#52525B] flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-medium text-[#09090B]">
                {hotelEntitlements?.erpModelLabel || 'Front Office PMS Base'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-emerald-800 font-medium">
                {hotelEntitlements
                  ? `${hotelEntitlements.unlockedCount} of ${hotelEntitlements.totalFeatures} modules open`
                  : '1 of 16 modules open'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Front Office PMS Always Unlocked</span>
            </p>
            {dashboardConfig.customGreeting && (
              <p
                data-testid="dashboard-custom-greeting"
                className="text-xs font-medium text-[#09090B] pt-1"
              >
                {dashboardConfig.customGreeting}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            <button
              type="button"
              data-testid="dashboard-open-pms-primary"
              onClick={() => onNavigateModule('rooms')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#09090B] text-white hover:bg-[#27272A] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <BedDouble className="w-3.5 h-3.5 text-emerald-400" />
              Front Office PMS
            </button>
            <button
              type="button"
              data-testid="open-flash-report-btn"
              onClick={() => setShowFlashModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/85 border border-black/12 text-[#09090B] hover:border-[#09090B] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Daily Flash Report
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule('finance')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/85 border border-black/12 text-[#09090B] hover:border-[#09090B] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Moon className="w-3.5 h-3.5" />
              Night Audit
            </button>
            <button
              type="button"
              data-testid="open-dashboard-customizer-btn"
              onClick={() => setIsCustomizing((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isCustomizing
                  ? 'bg-[#09090B] text-white border-[#09090B]'
                  : 'bg-white/85 border-black/12 text-[#09090B] hover:border-[#09090B]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Customize Dashboard
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#52525B] truncate">
              {activeHotelName} · {state.businessDate}
              {dashboardConfig.customGreeting ? ` · ${dashboardConfig.customGreeting}` : ''}
            </p>
          </div>
          <button
            type="button"
            data-testid="open-dashboard-customizer-btn"
            onClick={() => setIsCustomizing((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-black/12 text-[#09090B] hover:border-[#09090B] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Customize Dashboard
          </button>
        </div>
      )}

      {/* Dynamic Per-Hotel Customizable 12-Column Widget Grid */}
      <div
        data-testid="customizable-dashboard-grid"
        className={`grid grid-cols-1 lg:grid-cols-12 items-stretch ${isCompact ? 'gap-3' : 'gap-4'}`}
      >
        {visibleWidgets.map((item: DashboardWidgetLayoutItem, visIdx) => {
          const meta = widgetMetaMap.get(item.id);
          const colClass =
            item.span === 'half' && meta?.supportsHalfSpan ? 'lg:col-span-6' : 'lg:col-span-12';
          const isLastVisible = visibleWidgets.length <= 1;

          return (
            <div
              key={item.id}
              data-testid={`dashboard-widget-slot-${item.id}`}
              data-widget-order={visIdx}
              draggable={isCustomizing}
              onDragStart={() => {
                if (isCustomizing) setDraggedCanvasWidgetId(item.id);
              }}
              onDragOver={(e) => {
                if (isCustomizing) e.preventDefault();
              }}
              onDrop={() => {
                if (isCustomizing && draggedCanvasWidgetId && draggedCanvasWidgetId !== item.id) {
                  handleDashboardConfigChange(
                    reorderWidgetsById(dashboardConfig, draggedCanvasWidgetId, item.id)
                  );
                }
                setDraggedCanvasWidgetId(null);
              }}
              onDragEnd={() => setDraggedCanvasWidgetId(null)}
              className={`${colClass} flex flex-col ${
                isCustomizing
                  ? `rounded-2xl ring-1 ring-black/15 bg-black/[0.02] p-1.5 transition-all ${
                      draggedCanvasWidgetId === item.id ? 'opacity-60 ring-2 ring-[#09090B]' : ''
                    }`
                  : ''
              }`}
            >
              {isCustomizing && meta && (
                <div className="px-2.5 py-1.5 mb-1.5 rounded-xl bg-white border border-black/10 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0 cursor-grab active:cursor-grabbing">
                    <GripVertical className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                    <span className="font-semibold text-[#09090B] truncate">{meta.title}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {meta.supportsHalfSpan && (
                      <button
                        type="button"
                        onClick={() =>
                          handleDashboardConfigChange(toggleWidgetSpan(dashboardConfig, item.id))
                        }
                        aria-label={`Toggle width of ${meta.title}`}
                        className="px-2 py-0.5 rounded border border-black/12 bg-[#FAFAFA] text-[#27272A] hover:border-[#09090B] inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        {item.span === 'half' ? (
                          <>
                            <Columns2 className="w-3 h-3" />
                            Half
                          </>
                        ) : (
                          <>
                            <Maximize2 className="w-3 h-3" />
                            Full
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={visIdx === 0}
                      onClick={() =>
                        handleDashboardConfigChange(
                          moveWidgetByStep(dashboardConfig, item.id, 'up', true)
                        )
                      }
                      aria-label={`Move ${meta.title} up on dashboard`}
                      className="p-1 rounded border border-black/10 bg-white text-[#52525B] hover:text-[#09090B] hover:border-[#09090B] disabled:opacity-30"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={visIdx === visibleWidgets.length - 1}
                      onClick={() =>
                        handleDashboardConfigChange(
                          moveWidgetByStep(dashboardConfig, item.id, 'down', true)
                        )
                      }
                      aria-label={`Move ${meta.title} down on dashboard`}
                      className="p-1 rounded border border-black/10 bg-white text-[#52525B] hover:text-[#09090B] hover:border-[#09090B] disabled:opacity-30"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={isLastVisible}
                      onClick={() =>
                        handleDashboardConfigChange(
                          toggleWidgetVisibility(dashboardConfig, item.id)
                        )
                      }
                      aria-label={`Hide ${meta.title} from dashboard`}
                      className="p-1 rounded border border-black/10 bg-white text-rose-700 hover:bg-rose-50 hover:border-rose-300 disabled:opacity-30"
                    >
                      <EyeOff className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}

              <div className="flex-1">{renderWidgetBody(item.id)}</div>
            </div>
          );
        })}
      </div>

      {/* Per-Hotel Dashboard Customizer Studio Slide-Over Drawer */}
      <DashboardCustomizerDrawer
        open={isCustomizing}
        hotelName={activeHotelName}
        propertyKind={activePropertyKind}
        config={dashboardConfig}
        savingCloud={savingLayout}
        isModuleUnlocked={isModuleUnlocked}
        onChange={handleDashboardConfigChange}
        onClose={() => setIsCustomizing(false)}
      />

      <PreCheckInKycModal
        room={kycGateRoom}
        onClose={() => setKycGateRoomNumber(null)}
        onCompleted={(record, roomNumber) => {
          setKycGateRoomNumber(null);
          flashAction(
            `ID Verified (${record.documentType} ${record.maskedNumber}) & Room ${roomNumber} Checked In.`
          );
        }}
      />

      <ExecutiveFlashReportModal
        open={showFlashModal}
        onClose={() => setShowFlashModal(false)}
      />
    </div>
  );
}
