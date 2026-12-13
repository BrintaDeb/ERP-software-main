import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Plus,
  QrCode,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  ConciergeStatus,
  HousekeepingRecord,
  MaintenanceCategory,
  MaintenanceStatus,
  MaintenanceTicket,
} from '../../types/hotel';
import { HOUSEKEEPING_ATTENDANTS } from '../../data/seedData';
import { useAurestaStore } from '../../store/useAurestaStore';
import { formatINR } from '../../utils/hotelLogic';

const CLEAN_STATES: HousekeepingRecord['cleanState'][] = [
  'Inspected',
  'Clean',
  'In Progress',
  'Dirty',
  'OOO',
];

const MAINT_CATEGORIES: MaintenanceCategory[] = [
  'HVAC / AC',
  'Plumbing',
  'Electrical',
  'Furniture',
  'IT & Wi-Fi',
];

export function HousekeepingModule() {
  const {
    state,
    updateHousekeepingRecord,
    createMaintenanceTicket,
    updateMaintenanceTicketStatus,
    addLostFoundItem,
    updateLostFoundStatus,
    updateConciergeRequestStatus,
  } = useAurestaStore();

  const [tab, setTab] = useState<'turnover' | 'concierge' | 'maintenance' | 'lostfound'>('turnover');
  const [cleanFilter, setCleanFilter] = useState<'all' | HousekeepingRecord['cleanState']>('all');

  // New Maintenance Work Order form
  const [mtRoom, setMtRoom] = useState('104');
  const [mtCategory, setMtCategory] = useState<MaintenanceCategory>('HVAC / AC');
  const [mtPriority, setMtPriority] = useState<MaintenanceTicket['priority']>('Medium');
  const [mtDesc, setMtDesc] = useState('');
  const [mtAssignee, setMtAssignee] = useState('Tapas Paul (Chief Eng.)');
  const [mtCost, setMtCost] = useState('1500');
  const [mtBlockRoom, setMtBlockRoom] = useState(false);

  // New Lost & Found form
  const [lfItem, setLfItem] = useState('');
  const [lfLocation, setLfLocation] = useState('Room 201');
  const [lfFoundBy, setLfFoundBy] = useState(HOUSEKEEPING_ATTENDANTS[0]);
  const [lfGuest, setLfGuest] = useState('');
  const [lfRemarks, setLfRemarks] = useState('');

  const summary = useMemo(() => {
    const inspected = state.housekeeping.filter((h) => h.cleanState === 'Inspected').length;
    const dirty = state.housekeeping.filter(
      (h) => h.cleanState === 'Dirty' || h.cleanState === 'In Progress'
    ).length;
    const ooo = state.housekeeping.filter((h) => h.cleanState === 'OOO').length;
    const openTickets = state.maintenanceTickets.filter((t) => t.status !== 'Resolved').length;
    const storedLf = state.lostAndFound.filter((l) => l.status === 'Stored').length;
    const openQrRequests = state.conciergeRequests.filter((r) => r.status !== 'Completed').length;
    return { inspected, dirty, ooo, openTickets, storedLf, openQrRequests };
  }, [state.housekeeping, state.maintenanceTickets, state.lostAndFound, state.conciergeRequests]);

  const filteredHk = useMemo(
    () =>
      cleanFilter === 'all'
        ? state.housekeeping
        : state.housekeeping.filter((h) => h.cleanState === cleanFilter),
    [state.housekeeping, cleanFilter]
  );

  const handleCreateTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mtDesc.trim()) return;
    createMaintenanceTicket({
      roomOrArea: mtRoom,
      category: mtCategory,
      priority: mtPriority,
      description: mtDesc,
      assignedTo: mtAssignee,
      estimatedCost: Math.max(0, Number(mtCost) || 0),
      blockRoom: mtBlockRoom,
    });
    setMtDesc('');
    setMtCost('1500');
    setMtBlockRoom(false);
  };

  const handleCreateLostFound = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lfItem.trim() || !lfLocation.trim()) return;
    addLostFoundItem({
      itemName: lfItem.trim(),
      foundLocation: lfLocation.trim(),
      foundBy: lfFoundBy,
      foundDate: state.businessDate,
      guestName: lfGuest.trim() || undefined,
      remarks: lfRemarks.trim() || 'Stored in Housekeeping Vault',
    });
    setLfItem('');
    setLfGuest('');
    setLfRemarks('');
  };

  return (
    <div className="space-y-6">
      {/* Software Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#E4E4E7]">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold text-[#09090B] tracking-tight">
            Housekeeping &amp; MEP
          </h1>
          <span className="font-mono text-xs text-[#71717A] tabular-nums">
            {summary.dirty} dirty · {summary.openTickets} open tickets
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-md bg-white p-1 border border-[#E4E4E7]">
          <button
            type="button"
            data-testid="hk-tab-turnover"
            onClick={() => setTab('turnover')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'turnover'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Turnover ({summary.dirty})
          </button>
          <button
            type="button"
            data-testid="hk-tab-concierge"
            onClick={() => setTab('concierge')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap tabular-nums ${
              tab === 'concierge'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            QR Dispatch ({summary.openQrRequests})
          </button>
          <button
            type="button"
            data-testid="hk-tab-maintenance"
            onClick={() => setTab('maintenance')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'maintenance'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            Engineering ({summary.openTickets})
          </button>
          <button
            type="button"
            data-testid="hk-tab-lostfound"
            onClick={() => setTab('lostfound')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
              tab === 'lostfound'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            Lost &amp; Found ({summary.storedLf})
          </button>
        </div>
      </div>

      {/* KPI Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-emerald-300 p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-emerald-700">Inspected Ready</p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">{summary.inspected}</p>
        </div>
        <div className="bg-white border border-amber-300 p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-amber-700">Dirty / In Progress</p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">{summary.dirty}</p>
        </div>
        <button
          type="button"
          onClick={() => setTab('concierge')}
          className="text-left bg-white border border-[#09090B]/45 hover:border-[#09090B] p-4 transition-colors"
        >
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B] flex items-center gap-1.5">
            <BellRing className="w-3 h-3" />
            Live QR Requests
          </p>
          <p
            data-testid="hk-open-qr-count"
            className="font-serif text-3xl text-gold-gradient mt-1 tabular-nums"
          >
            {summary.openQrRequests}
          </p>
        </button>
        <div className="bg-white border border-rose-300 p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-rose-700">Out of Order (OOO)</p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">{summary.ooo}</p>
        </div>
        <div className="bg-white border border-[#D4D4D8] p-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B]">Open MEP Tickets</p>
          <p className="font-serif text-3xl text-[#09090B] mt-1 tabular-nums">
            {summary.openTickets}
          </p>
        </div>
      </div>

      {/* TAB 1: ROOM TURNOVER BOARD */}
      {tab === 'turnover' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCleanFilter('all')}
              className={`px-3 py-1.5 text-xs border ${
                cleanFilter === 'all'
                  ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                  : 'bg-white text-[#27272A] border-[#E4E4E7]'
              }`}
            >
              All Suites ({state.housekeeping.length})
            </button>
            {CLEAN_STATES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setCleanFilter(st)}
                className={`px-3 py-1.5 text-xs border ${
                  cleanFilter === st
                    ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                    : 'bg-white text-[#27272A] border-[#E4E4E7]'
                }`}
              >
                {st} ({state.housekeeping.filter((h) => h.cleanState === st).length})
              </button>
            ))}
          </div>

          <div className="overflow-x-auto bg-white border border-[#D4D4D8]">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B] uppercase tracking-wider">
                  <th className="p-3.5">Room &amp; PMS Status</th>
                  <th className="p-3.5">Attendant</th>
                  <th className="p-3.5">Priority</th>
                  <th className="p-3.5">HK Status</th>
                  <th className="p-3.5">Room Inspection Checklist</th>
                  <th className="p-3.5 text-right">Quick Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {filteredHk.map((hk) => {
                  const room = state.rooms.find((r) => r.number === hk.roomNumber);
                  const cat = state.roomCategories.find((c) => c.id === room?.categoryId);
                  return (
                    <tr key={hk.roomNumber} className="hover:bg-[#F4F4F5]">
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-[#09090B]">
                            {hk.roomNumber}
                          </span>
                          <span className="text-[10px] uppercase px-1.5 py-0.5 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]">
                            {room?.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#71717A] mt-0.5">
                          {cat?.name}
                          {room?.currentGuest ? ` · ${room.currentGuest.guestName}` : ''}
                        </p>
                      </td>

                      <td className="p-3.5">
                        <select
                          aria-label={`Attendant for room ${hk.roomNumber}`}
                          value={hk.attendant}
                          onChange={(e) =>
                            updateHousekeepingRecord(hk.roomNumber, { attendant: e.target.value })
                          }
                          className="px-2.5 py-1.5 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]"
                        >
                          {HOUSEKEEPING_ATTENDANTS.map((att) => (
                            <option key={att} value={att}>
                              {att}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="p-3.5">
                        <select
                          aria-label={`Priority for room ${hk.roomNumber}`}
                          value={hk.priority}
                          onChange={(e) =>
                            updateHousekeepingRecord(hk.roomNumber, {
                              priority: e.target.value as HousekeepingRecord['priority'],
                            })
                          }
                          className={`px-2 py-1.5 bg-[#FAFAFA] border text-xs ${
                            hk.priority === 'Urgent'
                              ? 'border-rose-300 text-rose-800'
                              : hk.priority === 'High VIP'
                                ? 'border-[#09090B]/45 text-[#09090B]'
                                : 'border-[#E4E4E7] text-[#27272A]'
                          }`}
                        >
                          <option value="Normal">Normal</option>
                          <option value="High VIP">High VIP</option>
                          <option value="Urgent">Urgent</option>
                        </select>
                      </td>

                      <td className="p-3.5">
                        <select
                          aria-label={`Clean state for room ${hk.roomNumber}`}
                          value={hk.cleanState}
                          onChange={(e) =>
                            updateHousekeepingRecord(hk.roomNumber, {
                              cleanState: e.target.value as HousekeepingRecord['cleanState'],
                            })
                          }
                          className="px-2.5 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                        >
                          {CLEAN_STATES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="p-3.5">
                        <div className="flex flex-wrap gap-3 text-[11px]">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={hk.linenChanged}
                              onChange={(e) =>
                                updateHousekeepingRecord(hk.roomNumber, {
                                  linenChanged: e.target.checked,
                                })
                              }
                              className="accent-[#09090B]"
                            />
                            Linen
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={hk.minibarChecked}
                              onChange={(e) =>
                                updateHousekeepingRecord(hk.roomNumber, {
                                  minibarChecked: e.target.checked,
                                })
                              }
                              className="accent-[#09090B]"
                            />
                            Minibar
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={hk.amenitiesRestocked}
                              onChange={(e) =>
                                updateHousekeepingRecord(hk.roomNumber, {
                                  amenitiesRestocked: e.target.checked,
                                })
                              }
                              className="accent-[#09090B]"
                            />
                            Amenities
                          </label>
                        </div>
                      </td>

                      <td className="p-3.5 text-right">
                        {hk.cleanState !== 'Inspected' ? (
                          <button
                            type="button"
                            onClick={() =>
                              updateHousekeepingRecord(hk.roomNumber, {
                                cleanState: 'Inspected',
                                linenChanged: true,
                                minibarChecked: true,
                                amenitiesRestocked: true,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-semibold uppercase tracking-wider"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            Inspect &amp; Release
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 text-[11px]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {hk.lastCleanedAt}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 1B: LIVE QR CONCIERGE & HOUSEKEEPING DISPATCH QUEUE */}
      {tab === 'concierge' && (
        <div data-testid="hk-concierge-dispatch-board" className="space-y-4">
          {state.conciergeRequests.length === 0 ? (
            <div className="bg-white border border-[#D4D4D8] p-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-700 mx-auto" />
              <p className="font-serif text-2xl text-[#09090B]">No Room QR Requests Pending</p>
              <p className="text-xs text-[#52525B]">
                When guests scan their in-room QR card for towels, cleaning, water, or AC support,
                requests arrive here instantaneously.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {state.conciergeRequests.map((req) => (
                <div
                  key={req.id}
                  data-testid={`hk-concierge-card-${req.requestCode}`}
                  className={`bg-white border p-5 flex flex-wrap items-start justify-between gap-4 ${
                    req.status === 'Completed'
                      ? 'border-emerald-300 opacity-75'
                      : req.priority === 'Urgent'
                      ? 'border-amber-300'
                      : 'border-[#D4D4D8]'
                  }`}
                >
                  <div className="space-y-1.5 max-w-2xl">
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
                        {req.createdAtLabel} (SLA {req.slaTargetMins}m)
                      </span>
                      {req.priority === 'Urgent' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-900 font-semibold">Urgent Priority</span>
                        </>
                      )}
                    </div>
                    <p className="text-base font-medium text-[#09090B]">{req.category}</p>
                    <p className="text-xs text-[#52525B]">{req.notes}</p>
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-[#52525B]">
                      <label className="inline-flex items-center gap-2">
                        <span>Assigned Staff:</span>
                        <select
                          aria-label={`Assign staff for ${req.requestCode}`}
                          value={req.assignedTo}
                          onChange={(e) =>
                            updateConciergeRequestStatus(req.id, req.status, e.target.value)
                          }
                          className="px-2.5 py-1 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B] text-xs"
                        >
                          {[
                            ...new Set([
                              req.assignedTo,
                              ...HOUSEKEEPING_ATTENDANTS,
                              'Tapas Paul (Chief Eng.)',
                              'Ananya Das (Front Office Concierge)',
                            ]),
                          ].map((person) => (
                            <option key={person} value={person}>
                              {person}
                            </option>
                          ))}
                        </select>
                      </label>
                      {req.completedAtLabel && (
                        <span className="text-emerald-700">
                          Completed at {req.completedAtLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['New', 'Dispatched', 'In Progress', 'Completed'] as ConciergeStatus[]).map(
                      (st) => (
                        <button
                          key={st}
                          type="button"
                          data-testid={`hk-concierge-status-${req.requestCode}-${st.toLowerCase().replace(/\s+/g, '-')}`}
                          onClick={() => updateConciergeRequestStatus(req.id, st)}
                          className={`px-3 py-1.5 text-[11px] border transition-colors whitespace-nowrap ${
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
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ENGINEERING & MAINTENANCE WORK ORDERS */}
      {tab === 'maintenance' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateTicket}
            className="lg:col-span-4 bg-white border border-[#D4D4D8] p-5 space-y-4 text-xs"
          >
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#09090B] flex items-center gap-2">
              <Plus className="w-3.5 h-3.5" />
              Log Engineering Work Order
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-[#52525B] mb-1">Room Number or Property Area</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 104, 303, Grand Banquet Hall"
                  value={mtRoom}
                  onChange={(e) => setMtRoom(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#52525B] mb-1">Category</label>
                  <select
                    value={mtCategory}
                    onChange={(e) => setMtCategory(e.target.value as MaintenanceCategory)}
                    className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                  >
                    {MAINT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[#52525B] mb-1">Priority</label>
                  <select
                    value={mtPriority}
                    onChange={(e) =>
                      setMtPriority(e.target.value as MaintenanceTicket['priority'])
                    }
                    className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="Critical">Critical</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[#52525B] mb-1">Fault Description *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Describe the repair or calibration required..."
                  value={mtDesc}
                  onChange={(e) => setMtDesc(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[#52525B] mb-1">Assign Technician</label>
                  <input
                    type="text"
                    value={mtAssignee}
                    onChange={(e) => setMtAssignee(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
                  />
                </div>
                <div>
                  <label className="block text-[#52525B] mb-1">Est. Spares Cost ₹</label>
                  <input
                    type="number"
                    min={0}
                    value={mtCost}
                    onChange={(e) => setMtCost(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B] font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[#27272A] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={mtBlockRoom}
                  onChange={(e) => setMtBlockRoom(e.target.checked)}
                  className="accent-[#09090B]"
                />
                Block room as Out-of-Order (Maintenance) on PMS Rack
              </label>
            </div>
            <button
              type="submit"
              className="w-full py-3 bg-[#09090B] text-white font-semibold uppercase tracking-[0.14em] hover:bg-[#09090B]"
            >
              Create Work Order
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {state.maintenanceTickets.map((ticket) => (
              <div
                key={ticket.id}
                className="bg-white border border-[#E4E4E7] p-5 flex flex-wrap items-start justify-between gap-4"
              >
                <div className="space-y-1.5 max-w-xl">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-mono font-semibold text-[#09090B]">
                      {ticket.ticketCode}
                    </span>
                    <span className="px-2 py-0.5 bg-[#FAFAFA] border border-[#E4E4E7] text-[#09090B]">
                      {ticket.roomOrArea}
                    </span>
                    <span className="text-[#52525B]">{ticket.category}</span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        ticket.priority === 'Critical'
                          ? 'text-rose-700'
                          : ticket.priority === 'Medium'
                            ? 'text-amber-900'
                            : 'text-emerald-700'
                      }`}
                    >
                      {ticket.priority === 'Critical' && <AlertTriangle className="w-3 h-3" />}
                      {ticket.priority}
                    </span>
                  </div>
                  <p className="text-sm text-[#09090B]">{ticket.description}</p>
                  <p className="text-xs text-[#52525B]">
                    Assigned: {ticket.assignedTo} · Est. {formatINR(ticket.estimatedCost)} ·{' '}
                    {ticket.createdAt}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  {(['Open', 'In Progress', 'Resolved'] as MaintenanceStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => updateMaintenanceTicketStatus(ticket.id, st)}
                      className={`px-3 py-1.5 text-[11px] border transition-colors ${
                        ticket.status === st
                          ? st === 'Resolved'
                            ? 'bg-emerald-700 border-emerald-300 text-white font-semibold'
                            : 'bg-[#09090B] border-[#09090B] text-white font-semibold'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B] hover:border-[#09090B]/45'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: LOST & FOUND REGISTER */}
      {tab === 'lostfound' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateLostFound}
            className="lg:col-span-4 bg-white border border-[#D4D4D8] p-5 space-y-3.5 text-xs"
          >
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#09090B]">
              Log Lost &amp; Found Article
            </p>
            <div>
              <label className="block text-[#52525B] mb-1">Item Description *</label>
              <input
                type="text"
                required
                placeholder="e.g. Titanium Watch, Passport Holder..."
                value={lfItem}
                onChange={(e) => setLfItem(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Found Location *</label>
              <input
                type="text"
                required
                value={lfLocation}
                onChange={(e) => setLfLocation(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Found By Staff</label>
              <select
                value={lfFoundBy}
                onChange={(e) => setLfFoundBy(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              >
                {HOUSEKEEPING_ATTENDANTS.map((att) => (
                  <option key={att} value={att}>
                    {att}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Suspected Guest Name (Optional)</label>
              <input
                type="text"
                placeholder="Guest name if identified"
                value={lfGuest}
                onChange={(e) => setLfGuest(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <div>
              <label className="block text-[#52525B] mb-1">Safe / Vault Storage Remarks</label>
              <input
                type="text"
                placeholder="e.g. Front Office Safe Locker #3"
                value={lfRemarks}
                onChange={(e) => setLfRemarks(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-[#09090B]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 bg-[#09090B] text-white font-semibold uppercase tracking-[0.14em] hover:bg-[#09090B]"
            >
              Register Article
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {state.lostAndFound.map((lf) => (
              <div
                key={lf.id}
                className="bg-white border border-[#E4E4E7] p-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[#09090B]">{lf.itemName}</p>
                  <p className="text-xs text-[#52525B]">
                    Found at <span className="text-[#09090B]">{lf.foundLocation}</span> by{' '}
                    {lf.foundBy} on {lf.foundDate}
                  </p>
                  {lf.remarks && <p className="text-xs text-[#71717A]">{lf.remarks}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {(['Stored', 'Claimed', 'Disposed'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => updateLostFoundStatus(lf.id, st)}
                      className={`px-3 py-1.5 text-[11px] border ${
                        lf.status === st
                          ? st === 'Claimed'
                            ? 'bg-emerald-700 border-emerald-300 text-white font-semibold'
                            : 'bg-[#09090B] border-[#09090B] text-white font-semibold'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
