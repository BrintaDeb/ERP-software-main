import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Globe,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { Room, RoomCategory } from '../../types/hotel';
import { buildTapeChartGrid } from '../../utils/erpIntelligenceEngine';
import { formatINR } from '../../utils/hotelLogic';

interface RoomTapeChartProps {
  rooms: Room[];
  roomCategories: RoomCategory[];
  businessDate: string;
  onSelectRoom: (roomNumber: string) => void;
  onBookSlot: (roomNumber: string, checkInDate: string) => void;
}

export function RoomTapeChart({
  rooms,
  roomCategories,
  businessDate,
  onSelectRoom,
  onBookSlot,
}: RoomTapeChartProps) {
  const [floorFilter, setFloorFilter] = useState<'all' | number>('all');

  const tape = useMemo(
    () => buildTapeChartGrid(rooms, roomCategories, businessDate, 7),
    [rooms, roomCategories, businessDate]
  );

  const floors = useMemo(
    () => Array.from(new Set(rooms.map((r) => r.floor))).sort((a, b) => a - b),
    [rooms]
  );

  const visibleRows = useMemo(
    () =>
      floorFilter === 'all'
        ? tape.rows
        : tape.rows.filter((r) => r.room.floor === floorFilter),
    [tape.rows, floorFilter]
  );

  return (
    <div data-testid="pms-tape-chart" className="space-y-4 min-w-0 max-w-full">
      {/* Compact 7-Day Pickup Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="erp-panel px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-[#71717A]">7-Day Avg Occupancy</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#09090B] tabular-nums">
            {tape.avgSevenDayOccupancyPct}%
          </div>
        </div>
        <div className="erp-panel px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-[#71717A]">7-Day Room Pickup</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#09090B] tabular-nums">
            {formatINR(tape.sevenDayProjectedRoomRevenue)}
          </div>
        </div>
        <div className="erp-panel px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-[#71717A]">Arrivals Due Today</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-lg font-semibold text-[#09090B] tabular-nums">
              {tape.queues.arrivalsDueRooms.length}
            </span>
            <span className="text-[11px] text-[#71717A]">reserved</span>
          </div>
        </div>
        <div className="erp-panel px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-[#71717A]">Departures Due Today</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-lg font-semibold text-[#09090B] tabular-nums">
              {tape.queues.departuresDueRooms.length}
            </span>
            <span className="text-[11px] text-[#71717A]">in-house</span>
          </div>
        </div>
        <div className="erp-panel px-3.5 py-2.5 col-span-2 md:col-span-1">
          <div className="text-[11px] font-medium text-[#71717A]">KYC / FRRO Pending</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`font-mono text-lg font-semibold tabular-nums ${
                tape.queues.kycPendingRooms.length + tape.queues.frroPendingRooms.length > 0
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              }`}
            >
              {tape.queues.kycPendingRooms.length} / {tape.queues.frroPendingRooms.length}
            </span>
            <span className="text-[11px] text-[#71717A]">ID · Form-C</span>
          </div>
        </div>
      </div>

      {/* Floor Filter & Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFloorFilter('all')}
            className={`px-2.5 py-1 rounded text-xs border transition-colors ${
              floorFilter === 'all'
                ? 'bg-[#09090B] text-white border-[#09090B] font-medium'
                : 'bg-white text-[#52525B] border-[#E4E4E7] hover:border-[#09090B] hover:text-[#09090B]'
            }`}
          >
            All Floors ({rooms.length})
          </button>
          {floors.map((fl) => (
            <button
              key={fl}
              type="button"
              onClick={() => setFloorFilter(fl)}
              className={`px-2.5 py-1 rounded text-xs border transition-colors tabular-nums ${
                floorFilter === fl
                  ? 'bg-[#09090B] text-white border-[#09090B] font-medium'
                  : 'bg-white text-[#52525B] border-[#E4E4E7] hover:border-[#09090B] hover:text-[#09090B]'
              }`}
            >
              Floor 0{fl}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#52525B]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#09090B]" />
            Occupied
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-sky-100 border border-sky-500" />
            Reserved
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-100 border border-amber-500" />
            Dirty / HK
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#71717A]">
            <Plus className="w-3 h-3" />
            Click any vacant date cell to book
          </span>
        </div>
      </div>

      {/* Interactive 7-Day Multi-Room Tape Chart Matrix */}
      <div className="erp-panel overflow-hidden">
        <div className="overflow-x-auto">
          <div className="min-w-[860px]">
            {/* Header Row */}
            <div className="grid grid-cols-[190px_repeat(7,minmax(0,1fr))] border-b border-[#E4E4E7] bg-[#FAFAFA]">
              <div className="px-3.5 py-2.5 border-r border-[#E4E4E7] flex items-center gap-2">
                <CalendarRange className="w-3.5 h-3.5 text-[#52525B]" />
                <div>
                  <div className="text-xs font-semibold text-[#09090B]">Room / Category</div>
                  <div className="text-[10px] text-[#71717A]">7-Day Availability</div>
                </div>
              </div>

              {tape.dayMetrics.map((col) => (
                <div
                  key={col.date}
                  className={`px-2.5 py-2 border-r last:border-r-0 border-[#E4E4E7] ${
                    col.isToday ? 'bg-[#09090B] text-white' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[11px] font-semibold ${
                        col.isToday ? 'text-white' : 'text-[#09090B]'
                      }`}
                    >
                      {col.dayShort} {col.dayNum} {col.monthShort}
                    </span>
                    {col.isToday && (
                      <span className="text-[9px] font-mono uppercase px-1 py-0.5 rounded bg-white/15 text-white">
                        Today
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] font-mono tabular-nums">
                    <span className={col.isToday ? 'text-zinc-300' : 'text-[#52525B]'}>
                      {col.occupancyPct}% occ
                    </span>
                    <span className={col.isToday ? 'text-emerald-300' : 'text-emerald-700'}>
                      {col.availableCount} free
                    </span>
                  </div>
                  {(col.arrivalsCount > 0 || col.departuresCount > 0) && (
                    <div
                      className={`mt-0.5 text-[9px] font-mono tabular-nums ${
                        col.isToday ? 'text-zinc-400' : 'text-[#71717A]'
                      }`}
                    >
                      {col.arrivalsCount > 0 ? `+${col.arrivalsCount} arr` : ''}
                      {col.arrivalsCount > 0 && col.departuresCount > 0 ? ' · ' : ''}
                      {col.departuresCount > 0 ? `-${col.departuresCount} dep` : ''}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Room Rows */}
            <div className="divide-y divide-[#E4E4E7]">
              {visibleRows.map(({ room, categoryName, rackRate, stayBar }) => {
                const isDirty = room.status === 'housekeeping';
                const isOoo = room.status === 'maintenance';

                return (
                  <div
                    key={room.number}
                    data-testid={`tape-row-${room.number}`}
                    className="grid grid-cols-[190px_1fr] hover:bg-[#FAFAFA]/70 transition-colors"
                  >
                    {/* Left Room Meta Cell */}
                    <button
                      type="button"
                      onClick={() => onSelectRoom(room.number)}
                      className="text-left px-3.5 py-2.5 border-r border-[#E4E4E7] flex items-center justify-between gap-2 hover:bg-[#F4F4F5] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-sm font-semibold text-[#09090B] tabular-nums">
                            {room.number}
                          </span>
                          {isDirty && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[9px] font-medium text-amber-800">
                              <Sparkles className="w-2.5 h-2.5" />
                              HK
                            </span>
                          )}
                          {isOoo && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-[9px] font-medium text-rose-800">
                              <Wrench className="w-2.5 h-2.5" />
                              OOO
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#71717A] truncate max-w-[110px]">
                          {categoryName}
                        </div>
                      </div>
                      <span className="font-mono text-[10px] text-[#71717A] tabular-nums shrink-0">
                        {formatINR(rackRate)}
                      </span>
                    </button>

                    {/* 7-Day Grid Cells + Stay Bar Overlay */}
                    <div className="relative grid grid-cols-7 min-h-[54px]">
                      {/* Interactive background day cells */}
                      {tape.dayMetrics.map((col, colIdx) => {
                        const coveredByStay =
                          stayBar !== null &&
                          colIdx >= stayBar.startCol &&
                          colIdx < stayBar.startCol + stayBar.spanCols;
                        const hasActiveStay = stayBar !== null;
                        const blockedToday = colIdx === 0 && (isDirty || isOoo);
                        const canBookCell = room.status === 'vacant_clean' && !hasActiveStay;

                        return (
                          <button
                            key={col.date}
                            type="button"
                            disabled={!canBookCell}
                            data-testid={`tape-cell-${room.number}-${col.date}`}
                            onClick={() => canBookCell && onBookSlot(room.number, col.date)}
                            title={
                              blockedToday
                                ? `Room ${room.number} is ${isOoo ? 'Under Maintenance' : 'Awaiting Housekeeping'}`
                                : !canBookCell
                                  ? undefined
                                  : `Book Room ${room.number} starting ${col.date}`
                            }
                            className={`group relative border-r last:border-r-0 border-[#E4E4E7] flex items-center justify-center transition-colors ${
                              col.isToday ? 'bg-[#F4F4F5]/45' : 'bg-white'
                            } ${
                              blockedToday
                                ? isOoo
                                  ? 'bg-rose-50/70 cursor-not-allowed'
                                  : 'bg-amber-50/70 cursor-not-allowed'
                                : !canBookCell
                                  ? 'cursor-default'
                                  : 'hover:bg-[#F4F4F5] cursor-pointer'
                            }`}
                          >
                            {blockedToday ? (
                              <span
                                className={`text-[10px] font-medium ${
                                  isOoo ? 'text-rose-700' : 'text-amber-800'
                                }`}
                              >
                                {isOoo ? 'OOO' : 'Dirty'}
                              </span>
                            ) : canBookCell && !coveredByStay ? (
                              <span className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-0.5 text-[10px] font-medium text-[#09090B]">
                                <Plus className="w-3 h-3" />
                                Book
                              </span>
                            ) : null}
                          </button>
                        );
                      })}

                      {/* Positioned Stay Span Bar */}
                      {stayBar && (
                        <div className="pointer-events-none absolute inset-0 grid grid-cols-7 items-center px-1 py-1.5">
                          <button
                            type="button"
                            data-testid={`tape-stay-${room.number}`}
                            onClick={() => onSelectRoom(room.number)}
                            style={{
                              gridColumn: `${stayBar.startCol + 1} / span ${stayBar.spanCols}`,
                            }}
                            className={`pointer-events-auto h-full w-full rounded px-2.5 py-1 text-left flex flex-col justify-center overflow-hidden transition-all border ${
                              stayBar.status === 'occupied'
                                ? stayBar.isDepartureToday
                                  ? 'bg-[#18181B] text-white border-amber-400 hover:bg-black'
                                  : 'bg-[#09090B] text-white border-[#09090B] hover:bg-[#27272A]'
                                : 'bg-sky-50 text-[#09090B] border-sky-400 hover:bg-sky-100'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5 min-w-0">
                              <span className="text-[11px] font-semibold truncate">
                                {stayBar.continuesBefore ? '← ' : ''}
                                {stayBar.guestName}
                                {stayBar.continuesAfter ? ' →' : ''}
                              </span>
                              <span className="inline-flex items-center gap-1 shrink-0">
                                {stayBar.kycVerified ? (
                                  <ShieldCheck
                                    className={`w-3 h-3 ${
                                      stayBar.status === 'occupied'
                                        ? 'text-emerald-400'
                                        : 'text-emerald-700'
                                    }`}
                                  />
                                ) : (
                                  <ShieldAlert
                                    className={`w-3 h-3 ${
                                      stayBar.status === 'occupied'
                                        ? 'text-amber-400'
                                        : 'text-amber-700'
                                    }`}
                                  />
                                )}
                                {stayBar.frroPending && (
                                  <Globe
                                    className={`w-3 h-3 ${
                                      stayBar.status === 'occupied'
                                        ? 'text-amber-300'
                                        : 'text-amber-700'
                                    }`}
                                  />
                                )}
                              </span>
                            </div>
                            <div
                              className={`flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums truncate ${
                                stayBar.status === 'occupied' ? 'text-zinc-300' : 'text-[#52525B]'
                              }`}
                            >
                              <span className="truncate">
                                {stayBar.isDepartureToday
                                  ? 'Due Out Today'
                                  : `${stayBar.bookingSource} · ${stayBar.mealPlan}`}
                              </span>
                              {stayBar.pendingBalance > 0 && (
                                <span
                                  className={`shrink-0 ${
                                    stayBar.status === 'occupied'
                                      ? 'text-amber-300'
                                      : 'text-[#09090B] font-semibold'
                                  }`}
                                >
                                  Due {formatINR(stayBar.pendingBalance)}
                                </span>
                              )}
                            </div>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Daily Projected Room Revenue Row */}
            <div className="grid grid-cols-[190px_repeat(7,minmax(0,1fr))] border-t border-[#E4E4E7] bg-[#FAFAFA]">
              <div className="px-3.5 py-2 border-r border-[#E4E4E7] text-[11px] font-semibold text-[#09090B]">
                Projected Room Rev
              </div>
              {tape.dayMetrics.map((col) => (
                <div
                  key={`rev-${col.date}`}
                  className={`px-2.5 py-2 border-r last:border-r-0 border-[#E4E4E7] font-mono text-[11px] font-semibold tabular-nums ${
                    col.isToday ? 'bg-[#F4F4F5] text-[#09090B]' : 'text-[#52525B]'
                  }`}
                >
                  {formatINR(col.projectedRoomRevenue)}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Actionable Departures / KYC Notice if any */}
      {(tape.queues.departuresDueRooms.length > 0 || tape.queues.kycPendingRooms.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-md border border-[#E4E4E7] bg-white text-xs text-[#52525B]">
          <div className="flex flex-wrap items-center gap-3">
            {tape.queues.departuresDueRooms.length > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[#09090B]">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                Departures due today:{' '}
                {tape.queues.departuresDueRooms.map((r) => (
                  <button
                    key={r.number}
                    type="button"
                    onClick={() => onSelectRoom(r.number)}
                    className="font-mono font-semibold underline underline-offset-2 hover:text-black"
                  >
                    Rm {r.number}
                  </button>
                ))}
              </span>
            )}
            {tape.queues.kycPendingRooms.length > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[#09090B]">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                ID check pending:{' '}
                {tape.queues.kycPendingRooms.map((r) => (
                  <button
                    key={r.number}
                    type="button"
                    onClick={() => onSelectRoom(r.number)}
                    className="font-mono font-semibold underline underline-offset-2 hover:text-black"
                  >
                    Rm {r.number}
                  </button>
                ))}
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Live Synced with Folio &amp; KYC Vault
          </span>
        </div>
      )}
    </div>
  );
}
