import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BellRing,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  ExternalLink,
  Plus,
  Printer,
  QrCode,
  Sparkles,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  ConciergeCategory,
  ConciergeStatus,
  OSModule,
  Room,
} from '../../types/hotel';
import { HOUSEKEEPING_ATTENDANTS } from '../../data/seedData';
import { useAurestaStore } from '../../store/useAurestaStore';
import { formatINR } from '../../utils/hotelLogic';
import {
  buildRoomQrUrl,
  computeQrConciergeMetrics,
  CONCIERGE_SERVICE_CATALOG,
} from '../../utils/qrConciergeEngine';
import { AurestaCrest } from '../AurestaLogo';
import { QrCodeSvg } from '../ui/QrCodeSvg';
import { SpringCurrencyCounter } from '../ui/SpringCurrencyCounter';

interface QrConciergeHubProps {
  onNavigateModule: (mod: OSModule) => void;
  onPreviewRoomQr?: (roomNumber: string) => void;
}

export function QrConciergeHub({
  onNavigateModule,
  onPreviewRoomQr,
}: QrConciergeHubProps) {
  const {
    state,
    submitQrConciergeRequest,
    updateConciergeRequestStatus,
    advanceKotStatus,
    settleKotOrder,
  } = useAurestaStore();

  const [tab, setTab] = useState<'dispatch' | 'studio'>('dispatch');
  const [statusFilter, setStatusFilter] = useState<'open' | 'all' | 'completed'>('open');
  const [floorFilter, setFloorFilter] = useState<'all' | number>('all');
  const [copiedRoom, setCopiedRoom] = useState<string | null>(null);
  const [tentCardRoom, setTentCardRoom] = useState<Room | null>(null);

  // Quick manual desk-log request form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newRoom, setNewRoom] = useState('201');
  const [newCategory, setNewCategory] = useState<ConciergeCategory>('Extra Towels & Linen');
  const [newPriority, setNewPriority] = useState<'Normal' | 'Urgent'>('Normal');
  const [newNotes, setNewNotes] = useState('');

  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : state.propertyConfig.portalDomain || 'https://portal.yourhotel.com';

  const metrics = useMemo(
    () => computeQrConciergeMetrics(state.conciergeRequests, state.kots),
    [state.conciergeRequests, state.kots]
  );

  const filteredRequests = useMemo(() => {
    if (statusFilter === 'open') {
      return state.conciergeRequests.filter((r) => r.status !== 'Completed');
    }
    if (statusFilter === 'completed') {
      return state.conciergeRequests.filter((r) => r.status === 'Completed');
    }
    return state.conciergeRequests;
  }, [state.conciergeRequests, statusFilter]);

  const qrDiningKots = useMemo(
    () =>
      state.kots.filter(
        (k) =>
          k.targetType === 'room' &&
          (k.orderSource === 'Room QR' ||
            k.captain === 'Guest QR Order' ||
            k.outlet === 'In-Room Dining')
      ),
    [state.kots]
  );

  const floors = useMemo(
    () => Array.from(new Set(state.rooms.map((r) => r.floor))).sort((a, b) => a - b),
    [state.rooms]
  );

  const filteredRooms = useMemo(
    () =>
      floorFilter === 'all'
        ? state.rooms
        : state.rooms.filter((r) => r.floor === floorFilter),
    [state.rooms, floorFilter]
  );

  const handleCopyRoomLink = async (roomNumber: string) => {
    const url = buildRoomQrUrl(origin, roomNumber);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard fallback ignored cleanly in headless contexts
    }
    setCopiedRoom(roomNumber);
    window.setTimeout(() => setCopiedRoom((cur) => (cur === roomNumber ? null : cur)), 2000);
  };

  const handleDeskCreateRequest = (e: React.FormEvent) => {
    e.preventDefault();
    submitQrConciergeRequest({
      roomNumber: newRoom,
      category: newCategory,
      priority: newPriority,
      notes: newNotes.trim() || `${newCategory} logged at Front Desk`,
      source: 'Front Desk',
    });
    setNewNotes('');
    setNewPriority('Normal');
    setShowNewForm(false);
  };

  const occupiedDefaultRoom =
    state.rooms.find((r) => r.status === 'occupied')?.number ?? state.rooms[0]?.number ?? '201';

  return (
    <div data-testid="qr-concierge-hub" className="space-y-6">
      {/* Software Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#E4E4E7]">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold text-[#09090B] tracking-tight">QR Concierge</h1>
          <span className="font-mono text-xs text-[#71717A] tabular-nums">
            {metrics.activeRequestsCount + metrics.activeQrDiningCount} open
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onPreviewRoomQr && (
            <button
              type="button"
              data-testid="qr-hub-preview-guest-btn"
              onClick={() => onPreviewRoomQr(occupiedDefaultRoom)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-[#D4D4D8] text-[#09090B] hover:border-[#09090B] text-xs font-medium transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Test Room {occupiedDefaultRoom} QR
            </button>
          )}

          <div className="flex items-center gap-1 rounded-md bg-white p-1 border border-[#E4E4E7]">
            <button
              type="button"
              data-testid="qr-hub-tab-dispatch"
              onClick={() => setTab('dispatch')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap tabular-nums ${
                tab === 'dispatch'
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              Dispatch ({metrics.activeRequestsCount + metrics.activeQrDiningCount})
            </button>
            <button
              type="button"
              data-testid="qr-hub-tab-studio"
              onClick={() => setTab('studio')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
                tab === 'studio'
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              QR Studio ({state.rooms.length})
            </button>
          </div>
        </div>
      </div>

      {/* 4 Unified Live KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#D4D4D8] p-4">
          <p className="text-[11px] text-[#52525B]">Active Concierge Requests</p>
          <p
            data-testid="qr-hub-active-requests"
            className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums"
          >
            {metrics.activeRequestsCount}
          </p>
          <p className="text-[11px] text-[#71717A] mt-1 tabular-nums">
            {metrics.urgentRequestsCount} urgent · {metrics.completedRequestsCount} completed today
          </p>
        </div>

        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[11px] text-[#52525B]">Live QR Kitchen Orders</p>
          <p
            data-testid="qr-hub-active-dining"
            className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums"
          >
            {metrics.activeQrDiningCount}
          </p>
          <p className="text-[11px] text-[#71717A] mt-1 tabular-nums">
            {metrics.totalQrDiningCount} total QR orders synced to KDS
          </p>
        </div>

        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[11px] text-[#52525B]">QR In-Room Dining Revenue</p>
          <p className="font-serif text-3xl text-gold-gradient mt-1 tabular-nums">
            <SpringCurrencyCounter value={metrics.qrDiningRevenue} />
          </p>
          <p className="text-[11px] text-[#71717A] mt-1">Auto-posts straight to Room Folio</p>
        </div>

        <div className="bg-white border border-emerald-300 p-4">
          <p className="text-[11px] text-emerald-800">Active Suite QR Endpoints</p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {state.rooms.length}
          </p>
          <p className="text-[11px] text-[#71717A] mt-1">Ready to print &amp; scan 24×7</p>
        </div>
      </div>

      {/* TAB 1: LIVE CROSS-DEPARTMENT DISPATCH BOARD */}
      {tab === 'dispatch' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 7 Cols: Housekeeping & Engineering Concierge Requests */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E4E4E7] px-4 py-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#09090B]" />
                <span className="text-xs font-medium text-[#09090B]">
                  Housekeeping &amp; Engineering Dispatch
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  {(
                    [
                      ['open', 'Open'],
                      ['all', 'All'],
                      ['completed', 'Completed'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`px-2.5 py-1 text-[11px] border transition-colors ${
                        statusFilter === val
                          ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                          : 'bg-[#FAFAFA] text-[#52525B] border-[#E4E4E7]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowNewForm((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FAFAFA] border border-[#09090B]/45 text-[#09090B] hover:bg-[#09090B] hover:text-white text-[11px] font-medium transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Log Call
                </button>

                <button
                  type="button"
                  onClick={() => onNavigateModule('housekeeping')}
                  className="inline-flex items-center gap-1 text-[11px] text-[#09090B] hover:underline whitespace-nowrap"
                >
                  Open Housekeeping <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            {showNewForm && (
              <form
                onSubmit={handleDeskCreateRequest}
                className="bg-white border border-[#D4D4D8] p-4 space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[#52525B] mb-1">Suite</label>
                    <select
                      value={newRoom}
                      onChange={(e) => setNewRoom(e.target.value)}
                      className="w-full px-2.5 py-2 bg-[#F7F7F8] border border-[#E4E4E7] text-[#09090B]"
                    >
                      {state.rooms.map((r) => (
                        <option key={r.number} value={r.number}>
                          Room {r.number}
                          {r.currentGuest ? ` · ${r.currentGuest.guestName}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#52525B] mb-1">Service Type</label>
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value as ConciergeCategory)}
                      className="w-full px-2.5 py-2 bg-[#F7F7F8] border border-[#E4E4E7] text-[#09090B]"
                    >
                      {CONCIERGE_SERVICE_CATALOG.map((c) => (
                        <option key={c.category} value={c.category}>
                          {c.category}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#52525B] mb-1">Priority</label>
                    <select
                      value={newPriority}
                      onChange={(e) => setNewPriority(e.target.value as 'Normal' | 'Urgent')}
                      className="w-full px-2.5 py-2 bg-[#F7F7F8] border border-[#E4E4E7] text-[#09090B]"
                    >
                      <option value="Normal">Standard</option>
                      <option value="Urgent">Urgent</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Specific request notes for housekeeping or engineering…"
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    className="flex-1 min-w-[200px] px-3 py-2 bg-[#F7F7F8] border border-[#E4E4E7] text-[#09090B]"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#09090B] text-white font-semibold uppercase tracking-[0.12em] whitespace-nowrap"
                  >
                    Dispatch Now
                  </button>
                </div>
              </form>
            )}

            {filteredRequests.length === 0 ? (
              <div className="bg-white border border-[#E4E4E7] p-10 text-center space-y-2">
                <CheckCircle2 className="w-7 h-7 text-emerald-700 mx-auto" />
                <p className="font-serif text-xl text-[#09090B]">All Requests Cleared</p>
                <p className="text-xs text-[#52525B]">
                  No matching concierge or housekeeping requests in this filter.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredRequests.map((req) => (
                  <div
                    key={req.id}
                    data-testid={`hub-req-card-${req.requestCode}`}
                    className={`bg-white border p-4 space-y-3 ${
                      req.status === 'Completed'
                        ? 'border-emerald-300 opacity-75'
                        : req.priority === 'Urgent'
                        ? 'border-amber-300'
                        : 'border-[#E4E4E7]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#52525B]">
                          <span className="font-mono font-semibold text-[#09090B]">
                            {req.requestCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#09090B]">
                            Room {req.roomNumber} ({req.guestName})
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{req.department}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Clock className="w-3 h-3 text-[#09090B]" />
                            {req.createdAtLabel}
                          </span>
                          {req.priority === 'Urgent' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-900 font-semibold">Urgent Priority</span>
                            </>
                          )}
                        </div>
                        <p className="text-sm font-medium text-[#09090B]">{req.category}</p>
                        <p className="text-xs text-[#52525B]">{req.notes}</p>
                      </div>

                      <select
                        aria-label={`Assign staff for ${req.requestCode}`}
                        value={req.assignedTo}
                        onChange={(e) =>
                          updateConciergeRequestStatus(req.id, req.status, e.target.value)
                        }
                        className="px-2.5 py-1.5 bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] text-[#09090B]"
                      >
                        {[
                          ...new Set([
                            req.assignedTo,
                            ...HOUSEKEEPING_ATTENDANTS,
                            'Tapas Paul (Chief Eng.)',
                            'Ananya Das (Front Office Concierge)',
                          ]),
                        ].map((staff) => (
                          <option key={staff} value={staff}>
                            {staff}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#E4E4E7]">
                      <span className="text-[11px] text-[#71717A]">
                        Source: {req.source} · Target SLA {req.slaTargetMins}m
                        {req.linkedTicketId ? ' · Linked Engineering Work Order' : ''}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['New', 'Dispatched', 'In Progress', 'Completed'] as ConciergeStatus[]).map(
                          (st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => updateConciergeRequestStatus(req.id, st)}
                              className={`px-2.5 py-1 text-[11px] border transition-colors whitespace-nowrap ${
                                req.status === st
                                  ? st === 'Completed'
                                    ? 'bg-emerald-700 border-emerald-300 text-white font-semibold'
                                    : 'bg-[#09090B] border-[#09090B] text-white font-semibold'
                                  : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B] hover:border-[#09090B]/45'
                              }`}
                            >
                              {st}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right 5 Cols: Live QR In-Room Dining Orders (POS & KDS Synced) */}
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between gap-3 bg-white border border-[#E4E4E7] px-4 py-3">
              <div className="flex items-center gap-2">
                <UtensilsCrossed className="w-4 h-4 text-[#09090B]" />
                <span className="text-xs font-medium text-[#09090B]">
                  In-Room Dining (POS &amp; KDS Feed)
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigateModule('pos')}
                className="inline-flex items-center gap-1 text-[11px] text-[#09090B] hover:underline whitespace-nowrap"
              >
                Open POS &amp; KDS <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>

            {qrDiningKots.length === 0 ? (
              <div className="bg-white border border-[#E4E4E7] p-10 text-center space-y-2">
                <ChefHat className="w-7 h-7 text-[#52525B] mx-auto" />
                <p className="font-serif text-xl text-[#09090B]">No Room Dining Orders Yet</p>
                <p className="text-xs text-[#52525B]">
                  Orders placed from any suite&rsquo;s QR code fire directly to Kitchen KDS and show up here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {qrDiningKots.map((kot) => (
                  <div
                    key={kot.id}
                    data-testid={`hub-kot-card-${kot.kotNumber}`}
                    className={`bg-white border p-4 space-y-3 text-xs ${
                      kot.settled
                        ? 'border-emerald-300 opacity-75'
                        : 'border-[#D4D4D8]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono font-semibold text-[#09090B]">
                          {kot.kotNumber} · {kot.targetLabel}
                        </p>
                        <p className="text-[11px] text-[#52525B] mt-0.5">
                          {kot.orderSource === 'Room QR' ? 'Guest QR Menu Order' : kot.outlet} · Status:{' '}
                          <strong className="text-[#09090B] uppercase">{kot.status}</strong>
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-[#09090B] tabular-nums">
                        {formatINR(kot.total)}
                      </span>
                    </div>

                    <ul className="space-y-1 text-[#27272A] border-t border-[#E4E4E7] pt-2">
                      {kot.items.map((item) => (
                        <li key={item.menuItemId} className="flex justify-between tabular-nums">
                          <span>
                            {item.quantity}× {item.name}
                          </span>
                          <span className="font-mono text-[#52525B]">
                            {formatINR(item.price * item.quantity)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {kot.kitchenNote && (
                      <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-300 px-2.5 py-1.5">
                        Note: {kot.kitchenNote}
                      </p>
                    )}

                    {!kot.settled ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {kot.status === 'new' && (
                          <button
                            type="button"
                            onClick={() => advanceKotStatus(kot.id, 'preparing')}
                            className="flex-1 py-2 bg-amber-600 hover:bg-amber-500 text-white font-semibold uppercase tracking-[0.12em]"
                          >
                            Start Preparing
                          </button>
                        )}
                        {kot.status === 'preparing' && (
                          <button
                            type="button"
                            onClick={() => advanceKotStatus(kot.id, 'ready')}
                            className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold uppercase tracking-[0.12em]"
                          >
                            Mark Ready
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => settleKotOrder(kot.id, 'Room Folio', kot.targetId)}
                          className="flex-1 py-2 bg-[#09090B] hover:bg-[#09090B] text-white font-semibold uppercase tracking-[0.12em] whitespace-nowrap"
                        >
                          Deliver &amp; Post to Rm {kot.targetId}
                        </button>
                      </div>
                    ) : (
                      <p className="text-emerald-700 inline-flex items-center gap-1.5 text-[11px]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Delivered &amp; Posted to Room {kot.targetId} Folio
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ROOM QR CODE STUDIO & PRINTABLE BEDSIDE TENT CARDS */}
      {tab === 'studio' && (
        <div data-testid="qr-studio-grid" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E4E4E7] px-4 py-3">
            <p className="text-xs text-[#52525B]">
              Every suite has a unique scannable QR code linked directly to that room&rsquo;s folio,
              Restaurant POS KDS, and assigned Housekeeping attendant.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFloorFilter('all')}
                className={`px-3 py-1.5 text-xs border ${
                  floorFilter === 'all'
                    ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                    : 'bg-[#FAFAFA] text-[#27272A] border-[#E4E4E7]'
                }`}
              >
                All Floors
              </button>
              {floors.map((fl) => (
                <button
                  key={fl}
                  type="button"
                  onClick={() => setFloorFilter(fl)}
                  className={`px-3 py-1.5 text-xs border ${
                    floorFilter === fl
                      ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                      : 'bg-[#FAFAFA] text-[#27272A] border-[#E4E4E7]'
                  }`}
                >
                  Floor {fl}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {filteredRooms.map((room) => {
              const cat = state.roomCategories.find((c) => c.id === room.categoryId);
              const qrUrl = buildRoomQrUrl(origin, room.number);
              const isCopied = copiedRoom === room.number;

              return (
                <div
                  key={room.number}
                  data-testid={`qr-studio-card-${room.number}`}
                  className="bg-white border border-[#E4E4E7] hover:border-[#09090B]/45 p-4 flex flex-col justify-between gap-4 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-base font-semibold text-[#09090B]">
                        Suite {room.number}
                      </p>
                      <p className="text-[11px] text-[#52525B]">{cat?.name}</p>
                      <p className="text-[11px] text-[#09090B] mt-0.5 truncate max-w-[165px]">
                        {room.currentGuest ? room.currentGuest.guestName : 'Vacant / Ready'}
                      </p>
                    </div>
                    <span className="text-[10px] font-mono uppercase text-[#52525B]">
                      Fl {room.floor}
                    </span>
                  </div>

                  <div className="bg-white p-3 flex items-center justify-center border border-[#09090B]/45">
                    <QrCodeSvg
                      value={qrUrl}
                      size={148}
                      label={`Scannable QR code for Suite ${room.number}`}
                      testId={`qr-svg-room-${room.number}`}
                    />
                  </div>

                  <div className="space-y-2">
                    {onPreviewRoomQr && (
                      <button
                        type="button"
                        data-testid={`qr-studio-preview-${room.number}`}
                        onClick={() => onPreviewRoomQr(room.number)}
                        className="w-full py-2 bg-[#09090B] hover:bg-[#09090B] text-white text-[11px] font-semibold uppercase tracking-[0.12em] inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Guest QR App
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyRoomLink(room.number)}
                        className="py-1.5 bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B]/45 text-[11px] text-[#27272A] inline-flex items-center justify-center gap-1 transition-colors"
                      >
                        {isCopied ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-700" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3 text-[#09090B]" />
                            Copy Link
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        data-testid={`qr-studio-print-${room.number}`}
                        onClick={() => setTentCardRoom(room)}
                        className="py-1.5 bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B]/45 text-[11px] text-[#27272A] inline-flex items-center justify-center gap-1 transition-colors"
                      >
                        <Printer className="w-3 h-3 text-[#09090B]" />
                        Tent Card
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Printable Bedside QR Tent Card Modal */}
      {tentCardRoom && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Printable QR Tent Card for Suite ${tentCardRoom.number}`}
          data-testid="qr-tent-card-modal"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white border border-[#09090B]/45 p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <p className="text-xs uppercase tracking-[0.2em] text-[#09090B]">
                Printable Bedside Tent Card · Suite {tentCardRoom.number}
              </p>
              <button
                type="button"
                aria-label="Close tent card preview"
                onClick={() => setTentCardRoom(null)}
                className="p-1 text-[#52525B] hover:text-[#09090B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Gold-framed print card preview */}
            <div className="bg-[#FAF7F0] text-[#111114] border-2 border-[#09090B] p-6 text-center space-y-4">
              <div className="flex flex-col items-center gap-1.5">
                <AurestaCrest monochrome className="w-6 h-8" />
                <p className="font-ceremonial text-base tracking-[0.18em] uppercase text-[#111114]">
                  {state.propertyConfig.hotelName}
                </p>
                <p className="text-[11px] uppercase tracking-[0.22em] text-[#8E6C23] font-semibold">
                  Suite {tentCardRoom.number} · Digital In-Room Butler
                </p>
              </div>

              <div className="inline-block p-3 bg-white border border-[#09090B]/45">
                <QrCodeSvg
                  value={buildRoomQrUrl(origin, tentCardRoom.number)}
                  size={184}
                  darkColor="#111114"
                  lightColor="#FFFFFF"
                  label={`Bedside tent card QR code for Suite ${tentCardRoom.number}`}
                />
              </div>

              <div className="space-y-1">
                <p className="font-serif text-lg text-[#111114]">
                  Scan for In-Room Dining &amp; Housekeeping
                </p>
                <p className="text-[11px] text-[#111114]/70 leading-relaxed">
                  Order fresh dishes directly from our kitchen or request extra towels, room
                  cleaning, water, laundry, and airport transfers in one tap.
                </p>
              </div>
              <p className="font-mono text-[10px] text-[#111114]/55 break-all">
                {buildRoomQrUrl(origin, tentCardRoom.number)}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setTentCardRoom(null)}
                className="px-4 py-2 bg-[#FAFAFA] border border-[#E4E4E7] text-xs text-[#27272A]"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="btn-luxury-gold inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold uppercase tracking-[0.14em]"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Tent Card
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
