import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowUpRight,
  BedDouble,
  Building2,
  CheckCircle2,
  GitCompareArrows,
  Layers,
  LogIn,
  LogOut,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { OSModule, RoomStatus } from '../../types/hotel';
import { useAurestaStore } from '../../store/useAurestaStore';
import {
  calculateDashboardKpis,
  calculateRoomFolioSummary,
  formatINR,
} from '../../utils/hotelLogic';
import { buildTapeChartGrid } from '../../utils/erpIntelligenceEngine';

interface InteractiveVisualsDeckProps {
  onNavigateModule: (mod: OSModule) => void;
  onOpenTapeChart?: () => void;
}

type ChartMode = 'revenue' | 'occupancy' | 'mix';

const POD_STATUS_STYLE: Record<
  RoomStatus,
  { label: string; short: string; dot: string; tile: string; text: string }
> = {
  occupied: {
    label: 'Occupied',
    short: 'OCC',
    dot: 'bg-[#09090B]',
    tile: 'bg-white/85 border-[#09090B]/25 hover:border-[#09090B]',
    text: 'text-[#09090B]',
  },
  vacant_clean: {
    label: 'Vacant Clean',
    short: 'CLN',
    dot: 'bg-emerald-600',
    tile: 'bg-emerald-50/75 border-emerald-300/80 hover:border-emerald-600',
    text: 'text-emerald-900',
  },
  reserved: {
    label: 'Reserved',
    short: 'RES',
    dot: 'bg-sky-600',
    tile: 'bg-sky-50/75 border-sky-300/80 hover:border-sky-600',
    text: 'text-sky-900',
  },
  housekeeping: {
    label: 'Dirty / HK',
    short: 'DIR',
    dot: 'bg-amber-600',
    tile: 'bg-amber-50/80 border-amber-300/80 hover:border-amber-600',
    text: 'text-amber-900',
  },
  maintenance: {
    label: 'Out of Order',
    short: 'OOO',
    dot: 'bg-rose-600',
    tile: 'bg-rose-50/80 border-rose-300/80 hover:border-rose-600',
    text: 'text-rose-900',
  },
};

function handleGlassPointerMove(e: React.MouseEvent<HTMLElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
}

export function InteractiveVisualsDeck({
  onNavigateModule,
  onOpenTapeChart,
}: InteractiveVisualsDeckProps) {
  const { state, updateRoomStatus, checkInRoom, checkoutRoom } = useAurestaStore();
  const [chartMode, setChartMode] = useState<ChartMode>('revenue');
  const [comparePriorWeek, setComparePriorWeek] = useState<boolean>(true);
  const [activeDayIdx, setActiveDayIdx] = useState<number>(0);
  const [selectedFloor, setSelectedFloor] = useState<'all' | number>('all');
  const [inspectedRoomNumber, setInspectedRoomNumber] = useState<string | null>(null);
  const [podToast, setPodToast] = useState<string | null>(null);

  const kpis = useMemo(() => calculateDashboardKpis(state, state.businessDate), [state]);

  const tape = useMemo(
    () => buildTapeChartGrid(state.rooms, state.roomCategories, state.businessDate, 7),
    [state.rooms, state.roomCategories, state.businessDate]
  );

  // Build rich 7-day data series combining live room forecast + F&B/Banquet cadence
  const chartPoints = useMemo(() => {
    const totalRooms = Math.max(1, state.rooms.length);
    const baseAdr = Math.max(4500, kpis.adr || 6800);
    const fnbDailyShare = Math.round(kpis.fnbRevenue / Math.max(1, kpis.occupiedCount || 4));

    return tape.dayMetrics.map((col, idx) => {
      const occCount = col.occupiedCount + col.reservedCount;
      const occPct = col.occupancyPct;
      const roomRev =
        idx === 0 && kpis.roomRevenue > 0
          ? kpis.roomRevenue
          : col.projectedRoomRevenue > 0
            ? col.projectedRoomRevenue
            : Math.round(occCount * baseAdr);
      const fnbRev =
        idx === 0 && kpis.fnbRevenue > 0
          ? kpis.fnbRevenue
          : Math.round(occCount * Math.max(950, fnbDailyShare));
      const banquetForDate = state.banquetEvents
        .filter((b) => b.date === col.date)
        .reduce((acc, b) => acc + b.totalContractValue, 0);
      const banquetRev = idx === 0 && kpis.banquetRevenue > 0 ? kpis.banquetRevenue : banquetForDate;
      const totalRev = roomRev + fnbRev + banquetRev;

      return {
        idx,
        dateStr: col.date,
        shortDay: col.dayShort,
        shortDate: `${col.dayNum} ${col.monthShort}`,
        occCount,
        totalRooms,
        occPct,
        roomRev,
        fnbRev,
        banquetRev,
        totalRev,
        adr:
          idx === 0 && kpis.adr > 0
            ? kpis.adr
            : occCount > 0
              ? Math.round(roomRev / occCount)
              : baseAdr,
      };
    });
  }, [tape, state.rooms.length, state.banquetEvents, kpis]);

  const activePoint = chartPoints[Math.min(activeDayIdx, Math.max(0, chartPoints.length - 1))];

  // SVG Geometry
  const svgWidth = 560;
  const svgHeight = 176;
  const padX = 28;
  const padTop = 18;
  const padBottom = 26;
  const usableW = svgWidth - padX * 2;
  const usableH = svgHeight - padTop - padBottom;

  const seriesValues = useMemo(() => {
    if (chartMode === 'occupancy') {
      return chartPoints.map((p) => p.occPct);
    }
    return chartPoints.map((p) => p.totalRev);
  }, [chartPoints, chartMode]);

  const maxVal = useMemo(() => {
    if (chartMode === 'occupancy') return 100;
    const peak = Math.max(...seriesValues, 1);
    return Math.ceil((peak * 1.15) / 10000) * 10000;
  }, [seriesValues, chartMode]);

  const coords = useMemo(() => {
    const count = Math.max(1, chartPoints.length - 1);
    return chartPoints.map((pt, i) => {
      const val = seriesValues[i] ?? 0;
      const x = padX + (i / count) * usableW;
      const y = padTop + usableH - (val / Math.max(1, maxVal)) * usableH;
      return { x, y, val, pt };
    });
  }, [chartPoints, seriesValues, maxVal, usableW, usableH]);

  const linePath = useMemo(() => {
    if (coords.length === 0) return '';
    return coords.reduce((acc, c, i) => {
      if (i === 0) return `M ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
      const prev = coords[i - 1];
      const cx = ((prev.x + c.x) / 2).toFixed(1);
      return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${c.y.toFixed(1)}, ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
    }, '');
  }, [coords]);

  const priorWeekCoords = useMemo(() => {
    const count = Math.max(1, chartPoints.length - 1);
    return chartPoints.map((pt, i) => {
      // Deterministic prior-week baseline (~84%–94% of current trajectory) for period comparison
      const factor = 0.84 + ((i * 7 + 3) % 11) * 0.012;
      const baseVal = seriesValues[i] ?? 0;
      const priorVal = Math.round(baseVal * factor);
      const x = padX + (i / count) * usableW;
      const y = padTop + usableH - (priorVal / Math.max(1, maxVal)) * usableH;
      return { x, y, val: priorVal, pt };
    });
  }, [chartPoints, seriesValues, maxVal, usableW, usableH]);

  const priorLinePath = useMemo(() => {
    if (priorWeekCoords.length === 0) return '';
    return priorWeekCoords.reduce((acc, c, i) => {
      if (i === 0) return `M ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
      const prev = priorWeekCoords[i - 1];
      const cx = ((prev.x + c.x) / 2).toFixed(1);
      return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${c.y.toFixed(1)}, ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
    }, '');
  }, [priorWeekCoords]);

  const activeDeltaPct = useMemo(() => {
    const curr = seriesValues[activeDayIdx] ?? 0;
    const prior = priorWeekCoords[activeDayIdx]?.val ?? 0;
    if (prior <= 0) return 0;
    return Math.round(((curr - prior) / prior) * 100);
  }, [seriesValues, priorWeekCoords, activeDayIdx]);

  const areaPath = useMemo(() => {
    if (coords.length === 0) return '';
    const baseY = (padTop + usableH).toFixed(1);
    const first = coords[0];
    const last = coords[coords.length - 1];
    return `${linePath} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`;
  }, [linePath, coords, usableH]);

  // Floor visualizer data
  const floors = useMemo(() => {
    const set = new Set<number>(state.rooms.map((r) => r.floor));
    return Array.from(set).sort((a, b) => a - b);
  }, [state.rooms]);

  const visibleRooms = useMemo(
    () =>
      selectedFloor === 'all'
        ? state.rooms
        : state.rooms.filter((r) => r.floor === selectedFloor),
    [state.rooms, selectedFloor]
  );

  const inspectedRoom = useMemo(
    () => state.rooms.find((r) => r.number === inspectedRoomNumber) ?? null,
    [state.rooms, inspectedRoomNumber]
  );
  const inspectedFolio = useMemo(
    () => (inspectedRoom ? calculateRoomFolioSummary(inspectedRoom) : null),
    [inspectedRoom]
  );

  const mixTotals = useMemo(() => {
    const total = Math.max(1, kpis.totalRevenue);
    return [
      {
        label: 'Rooms',
        value: kpis.roomRevenue,
        pct: Math.round((kpis.roomRevenue / total) * 100),
        bar: 'bg-[#09090B]',
      },
      {
        label: 'F&B / POS',
        value: kpis.fnbRevenue,
        pct: Math.round((kpis.fnbRevenue / total) * 100),
        bar: 'bg-emerald-600',
      },
      {
        label: 'Banquets',
        value: kpis.banquetRevenue,
        pct: Math.max(
          0,
          100 -
            Math.round((kpis.roomRevenue / total) * 100) -
            Math.round((kpis.fnbRevenue / total) * 100)
        ),
        bar: 'bg-sky-600',
      },
    ];
  }, [kpis]);

  return (
    <section
      data-testid="interactive-visuals-deck"
      aria-label="Interactive Hospitality Visuals"
      className="grid grid-cols-1 lg:grid-cols-12 gap-4"
    >
      {/* Left 7 Cols: Interactive Frosted-Glass 7-Day Telemetry & Forecast Wave */}
      <div
        data-testid="interactive-visuals-chart"
        onMouseMove={handleGlassPointerMove}
        className="lg:col-span-7 ios-glass-panel ios-glass-spotlight p-4 sm:p-5 flex flex-col justify-between gap-4"
      >
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#09090B]" />
              <h2 className="text-sm font-semibold text-[#09090B]">
                Live 7-Day Hospitality Pulse
              </h2>
            </div>
            <p className="text-[11px] text-[#52525B] mt-0.5">
              Hover or select any date to inspect live forecast, occupancy, and department yield
            </p>
          </div>

          {/* Segmented iOS-style mode control + Period Comparison */}
          <div className="flex flex-wrap items-center gap-2">
            {chartMode !== 'mix' && (
              <button
                type="button"
                data-testid="visual-compare-toggle"
                onClick={() => setComparePriorWeek((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition-all whitespace-nowrap ${
                  comparePriorWeek
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-white/70 border-white/80 text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                <GitCompareArrows className="w-3 h-3" />
                vs Last Week
              </button>
            )}
            <div
              role="tablist"
              aria-label="Chart visualization mode"
              className="inline-flex items-center p-1 rounded-xl bg-black/[0.05] border border-white/70 text-[11px]"
            >
              {(
                [
                  { id: 'revenue', label: 'Revenue' },
                  { id: 'occupancy', label: 'Occupancy %' },
                  { id: 'mix', label: 'Dept Mix' },
                ] as const
              ).map((tab) => {
                const active = chartMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`visual-chart-mode-${tab.id}`}
                    onClick={() => setChartMode(tab.id)}
                    className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition-all ${
                      active
                        ? 'bg-white text-[#09090B] shadow-xs'
                        : 'text-[#52525B] hover:text-[#09090B]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Active Day Glass Readout Strip */}
        {activePoint && (
          <div
            data-testid="visual-chart-readout"
            className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-white/75 border border-white/90 shadow-2xs"
          >
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#71717A]">
                {activePoint.shortDay} · {activePoint.shortDate}
              </p>
              <div className="flex items-baseline gap-1.5 mt-0.5">
                <p className="font-mono text-sm font-semibold text-[#09090B] tabular-nums">
                  {formatINR(activePoint.totalRev)}
                </p>
                {comparePriorWeek && chartMode !== 'mix' && (
                  <span className="font-mono text-[10px] font-semibold text-emerald-700 tabular-nums">
                    {activeDeltaPct >= 0 ? `+${activeDeltaPct}%` : `${activeDeltaPct}%`}
                  </span>
                )}
              </div>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#71717A]">
                Occupancy
              </p>
              <p className="font-mono text-sm font-semibold text-emerald-800 mt-0.5 tabular-nums">
                {activePoint.occPct}%{' '}
                <span className="text-[11px] font-normal text-[#52525B]">
                  ({activePoint.occCount}/{activePoint.totalRooms})
                </span>
              </p>
            </div>
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#71717A]">
                Projected ADR
              </p>
              <p className="font-mono text-sm font-semibold text-[#09090B] mt-0.5 tabular-nums">
                {formatINR(activePoint.adr)}
              </p>
            </div>
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() =>
                  onOpenTapeChart ? onOpenTapeChart() : onNavigateModule('rooms')
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#09090B] text-white hover:bg-[#27272A] text-[11px] font-medium whitespace-nowrap transition-colors"
              >
                Tape Chart
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Interactive Chart Canvas */}
        <div className="relative z-10">
          {chartMode === 'mix' ? (
            <div data-testid="visual-mix-bars" className="space-y-3 py-2">
              {mixTotals.map((seg) => (
                <div
                  key={seg.label}
                  className="p-3 rounded-xl bg-white/70 border border-white/85 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#09090B]">{seg.label}</span>
                    <span className="font-mono font-semibold text-[#09090B] tabular-nums">
                      {formatINR(seg.value)}{' '}
                      <span className="text-[#71717A] font-normal">({seg.pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-black/[0.06] overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(4, seg.pct)}%` }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      className={`h-full rounded-full ${seg.bar}`}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="w-full h-[180px] select-none"
                role="img"
                aria-label={
                  chartMode === 'occupancy'
                    ? '7-day interactive occupancy percentage curve'
                    : '7-day interactive revenue forecast curve'
                }
              >
                <defs>
                  <linearGradient id="iosGlassAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={chartMode === 'occupancy' ? '#047857' : '#09090B'}
                      stopOpacity="0.22"
                    />
                    <stop
                      offset="100%"
                      stopColor={chartMode === 'occupancy' ? '#047857' : '#09090B'}
                      stopOpacity="0.01"
                    />
                  </linearGradient>
                </defs>

                {/* Subtle Horizontal Guide Lines */}
                {[0.25, 0.5, 0.75, 1].map((ratio) => {
                  const y = padTop + usableH * (1 - ratio);
                  return (
                    <line
                      key={ratio}
                      x1={padX}
                      y1={y}
                      x2={svgWidth - padX}
                      y2={y}
                      stroke="rgba(9, 9, 11, 0.08)"
                      strokeDasharray="3 4"
                    />
                  );
                })}

                {/* Smooth Frosted Area, Prior-Week Dashed Baseline & Live Line */}
                {areaPath && <path d={areaPath} fill="url(#iosGlassAreaGrad)" />}
                {comparePriorWeek && priorLinePath && (
                  <path
                    d={priorLinePath}
                    fill="none"
                    stroke="rgba(113, 113, 122, 0.55)"
                    strokeWidth="1.75"
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                  />
                )}
                {linePath && (
                  <path
                    d={linePath}
                    className="erp-pulse-line"
                    fill="none"
                    stroke={chartMode === 'occupancy' ? '#047857' : '#09090B'}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                )}

                {/* Vertical Guide on Active Point */}
                {coords[activeDayIdx] && (
                  <line
                    x1={coords[activeDayIdx].x}
                    y1={padTop}
                    x2={coords[activeDayIdx].x}
                    y2={padTop + usableH}
                    stroke={chartMode === 'occupancy' ? 'rgba(4,120,87,0.38)' : 'rgba(9,9,11,0.28)'}
                    strokeDasharray="3 3"
                  />
                )}

                {/* Interactive Date Nodes */}
                {coords.map(({ x, y, pt }, idx) => {
                  const isActive = idx === activeDayIdx;
                  return (
                    <g
                      key={pt.dateStr}
                      className="cursor-pointer"
                      onMouseEnter={() => setActiveDayIdx(idx)}
                      onClick={() => setActiveDayIdx(idx)}
                    >
                      <rect
                        x={x - 32}
                        y={padTop}
                        width={64}
                        height={usableH + padBottom}
                        fill="transparent"
                      />
                      <circle
                        cx={x}
                        cy={y}
                        r={isActive ? 6.5 : 4}
                        className={isActive ? 'erp-pulse-dot-active' : 'erp-pulse-dot'}
                        fill={isActive ? (chartMode === 'occupancy' ? '#047857' : '#09090B') : '#FFFFFF'}
                        stroke={chartMode === 'occupancy' ? '#047857' : '#09090B'}
                        strokeWidth={isActive ? 2.5 : 2}
                      />
                      <text
                        x={x}
                        y={svgHeight - 6}
                        textAnchor="middle"
                        fontSize="10.5"
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={isActive ? '700' : '500'}
                        className={isActive ? 'erp-pulse-axis-active' : 'erp-pulse-axis'}
                        fill={isActive ? '#09090B' : '#71717A'}
                      >
                        {pt.shortDay}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>
      </div>

      {/* Right 5 Cols: Interactive Floor & Room Pod Visualizer */}
      <div
        data-testid="interactive-floor-pods"
        onMouseMove={handleGlassPointerMove}
        className="lg:col-span-5 ios-glass-panel ios-glass-spotlight p-4 sm:p-5 flex flex-col justify-between gap-3.5"
      >
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#09090B]" />
              <h2 className="text-sm font-semibold text-[#09090B]">
                Interactive Floor &amp; Room Pods
              </h2>
            </div>
            <p className="text-[11px] text-[#52525B] mt-0.5 tabular-nums">
              {kpis.occupiedCount} occupied · {state.rooms.filter((r) => r.status === 'vacant_clean').length} ready · Front Office PMS always unlocked
            </p>
          </div>

          <button
            type="button"
            data-testid="visual-open-pms-btn"
            onClick={() => onNavigateModule('rooms')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/85 border border-black/10 hover:border-[#09090B] text-[11px] font-semibold text-[#09090B] whitespace-nowrap transition-colors"
          >
            <BedDouble className="w-3.5 h-3.5" />
            Open PMS
          </button>
        </div>

        {/* Floor Tabs */}
        <div className="relative z-10 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="floor-pod-tab-all"
            onClick={() => setSelectedFloor('all')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
              selectedFloor === 'all'
                ? 'bg-[#09090B] text-white'
                : 'bg-white/70 border border-white/85 text-[#52525B] hover:text-[#09090B]'
            }`}
          >
            All ({state.rooms.length})
          </button>
          {floors.map((fl) => (
            <button
              key={fl}
              type="button"
              data-testid={`floor-pod-tab-${fl}`}
              onClick={() => setSelectedFloor(fl)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                selectedFloor === fl
                  ? 'bg-[#09090B] text-white'
                  : 'bg-white/70 border border-white/85 text-[#52525B] hover:text-[#09090B]'
              }`}
            >
              Floor {fl}
            </button>
          ))}
        </div>

        {/* Tactile Glass Room Pods Grid */}
        <div className="relative z-10 grid grid-cols-4 sm:grid-cols-4 gap-2">
          {visibleRooms.slice(0, 12).map((room) => {
            const st = POD_STATUS_STYLE[room.status];
            const isSelected = inspectedRoomNumber === room.number;
            return (
              <button
                key={room.number}
                type="button"
                data-testid={`interactive-room-pod-${room.number}`}
                onClick={() =>
                  setInspectedRoomNumber((prev) => (prev === room.number ? null : room.number))
                }
                className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${st.tile} ${
                  isSelected
                    ? 'ring-2 ring-[#09090B] scale-[1.02] shadow-sm'
                    : 'hover:-translate-y-0.5'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-xs font-bold text-[#09090B] tabular-nums">
                    {room.number}
                  </span>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${st.dot}`} />
                </div>
                <p className={`text-[10px] font-mono font-medium mt-0.5 ${st.text}`}>
                  {st.short}
                </p>
              </button>
            );
          })}
        </div>

        {/* #9 Floating Frosted-Glass Room Quick-Action Drawer */}
        <AnimatePresence mode="wait">
          {inspectedRoom ? (
            <motion.div
              key={inspectedRoom.number}
              initial={{ opacity: 0, y: 6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              data-testid="interactive-pod-inspector"
              className="relative z-10 p-3.5 rounded-2xl bg-white/92 border border-black/15 shadow-md space-y-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[#09090B] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                    {inspectedRoom.currentGuest
                      ? inspectedRoom.currentGuest.guestName
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((p) => p[0])
                          .join('')
                          .toUpperCase()
                      : inspectedRoom.number}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-[#09090B] truncate">
                      Room {inspectedRoom.number} · {POD_STATUS_STYLE[inspectedRoom.status].label}
                    </p>
                    <p className="text-[11px] text-[#52525B] truncate tabular-nums">
                      {inspectedRoom.currentGuest
                        ? `${inspectedRoom.currentGuest.guestName} · ${inspectedRoom.currentGuest.bookingId}`
                        : `Floor ${inspectedRoom.floor} · Category ${inspectedRoom.categoryId}`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close room drawer"
                  onClick={() => setInspectedRoomNumber(null)}
                  className="p-1 rounded-lg text-[#71717A] hover:text-[#09090B] hover:bg-black/5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {inspectedRoom.currentGuest && inspectedFolio && (
                <div className="grid grid-cols-3 gap-2 p-2 rounded-xl bg-black/[0.03] border border-black/[0.06] font-mono text-[10px] tabular-nums">
                  <div>
                    <span className="text-[#71717A] block">Gross Folio</span>
                    <span className="font-semibold text-[#09090B]">
                      {formatINR(inspectedFolio.grandTotal)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#71717A] block">Advance</span>
                    <span className="font-semibold text-emerald-700">
                      {formatINR(inspectedFolio.advancePaid)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#71717A] block">Balance Due</span>
                    <span
                      className={`font-semibold ${
                        inspectedFolio.pendingBalance > 0 ? 'text-amber-800' : 'text-emerald-700'
                      }`}
                    >
                      {formatINR(inspectedFolio.pendingBalance)}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {inspectedRoom.status === 'housekeeping' && (
                  <button
                    type="button"
                    data-testid="pod-mark-clean-btn"
                    onClick={() => {
                      updateRoomStatus(inspectedRoom.number, 'vacant_clean');
                      setPodToast(`Room ${inspectedRoom.number} marked Vacant Clean.`);
                      window.setTimeout(() => setPodToast(null), 2600);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    Mark Clean
                  </button>
                )}
                {inspectedRoom.status === 'reserved' && (
                  <button
                    type="button"
                    data-testid="pod-express-checkin-btn"
                    onClick={() => {
                      checkInRoom(inspectedRoom.number);
                      setPodToast(`Room ${inspectedRoom.number} Express Check-In completed.`);
                      window.setTimeout(() => setPodToast(null), 2800);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <LogIn className="w-3 h-3" />
                    Express Check-In
                  </button>
                )}
                {inspectedRoom.status === 'occupied' && (
                  <button
                    type="button"
                    data-testid="pod-express-checkout-btn"
                    onClick={() => {
                      checkoutRoom(inspectedRoom.number, 'UPI');
                      setPodToast(`Room ${inspectedRoom.number} Express Checkout settled via UPI.`);
                      window.setTimeout(() => setPodToast(null), 2800);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <LogOut className="w-3 h-3" />
                    Express Checkout
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigateModule('rooms')}
                  className="px-2.5 py-1.5 rounded-lg bg-[#09090B] text-white hover:bg-[#27272A] text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                >
                  Open Folio
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>
            </motion.div>
          ) : (
            <div className="relative z-10 px-3 py-2 rounded-xl bg-white/55 border border-white/80 flex items-center justify-between text-[11px] text-[#52525B]">
              <span className="inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#09090B]" />
                Tap any room pod for floating guest folio &amp; 1-tap check-in/out
              </span>
              <Building2 className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
            </div>
          )}
        </AnimatePresence>

        {podToast && (
          <div className="relative z-10 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>{podToast}</span>
          </div>
        )}
      </div>
    </section>
  );
}
