import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BedDouble,
  BellRing,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  MessageCircle,
  Minus,
  Package,
  Plus,
  QrCode,
  Search,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Zap,
  ZapOff,
} from 'lucide-react';
import { CartItem, MenuCategory, MenuItem, PaymentMethod, PosOutlet } from '../../types/hotel';
import { POS_CAPTAINS } from '../../data/seedData';
import { useAurestaStore } from '../../store/useAurestaStore';
import { calculateFnbOrderTotals, formatINR } from '../../utils/hotelLogic';
import {
  DEFAULT_KDS_FLASH_WINDOW_MS,
  KdsAlertPreferences,
  KdsOrderAlertKind,
  classifyKdsAlertKind,
  computeActiveFlashingIds,
  detectNewlyDispatchedKots,
  formatKdsAlertAnnouncement,
  loadKdsAlertPreferences,
  playKdsChime,
  saveKdsAlertPreferences,
} from '../../utils/kdsAlerts';
import {
  evaluateKdsTicketSla,
  inferKitchenStation,
  KitchenStation,
} from '../../utils/flagshipUpgradesEngine';
import {
  BILLING_ITEM_SPRING,
  BILLING_TAP_SPRING,
  SettlementReceiptBanner,
  SpringCountBadge,
  SpringCurrencyCounter,
} from '../ui/SpringCurrencyCounter';

const MENU_CATEGORIES: ('All' | MenuCategory)[] = [
  'All',
  'Starters',
  'Main Course',
  'Indian Breads',
  'Desserts',
  'Beverages',
];

const DEFAULT_POS_OUTLETS: PosOutlet[] = [
  'The Grand Kitchen',
  'The Onyx & Brass Lounge',
  'In-Room Dining',
];

const QUICK_NOTES = ['Less spicy', 'Jain prep', 'No onion/garlic', 'Serve with main'];

function formatElapsed(createdAt: number, nowMs: number): { label: string; minutes: number } {
  const diffSec = Math.max(0, Math.floor((nowMs - createdAt) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    minutes: mins,
  };
}

export function RestaurantPosKds() {
  const {
    state,
    fireKotOrder,
    advanceKotStatus,
    settleKotOrder,
    updateInventoryStock,
    toggleMenuItemAvailability,
    openWhatsAppModal,
  } = useAurestaStore();
  const [posStockEditMode, setPosStockEditMode] = useState(false);

  const POS_OUTLETS = useMemo<PosOutlet[]>(
    () => [
      state.propertyConfig.primaryOutletName?.trim() || DEFAULT_POS_OUTLETS[0],
      state.propertyConfig.loungeOutletName?.trim() || DEFAULT_POS_OUTLETS[1],
      'In-Room Dining',
    ],
    [state.propertyConfig.primaryOutletName, state.propertyConfig.loungeOutletName]
  );
  const [subView, setSubView] = useState<'pos' | 'kds' | 'inventory'>('pos');
  const [kdsSourceFilter, setKdsSourceFilter] = useState<'all' | 'room-qr'>('all');
  const [kdsStationFilter, setKdsStationFilter] = useState<'All' | KitchenStation>('All');
  const [waiterReadyPings, setWaiterReadyPings] = useState<
    Array<{ id: string; kotNumber: string; targetLabel: string; station: KitchenStation; pingedAt: string }>
  >([]);
  const [tabletCounterMode, setTabletCounterMode] = useState<boolean>(false);
  const [outlet, setOutlet] = useState<PosOutlet>(
    () => state.propertyConfig.primaryOutletName?.trim() || DEFAULT_POS_OUTLETS[0]
  );
  useEffect(() => {
    if (!POS_OUTLETS.includes(outlet)) {
      setOutlet(POS_OUTLETS[0]);
    }
  }, [POS_OUTLETS, outlet]);
  const [captain, setCaptain] = useState<string>(POS_CAPTAINS[0]);
  const [discountPct, setDiscountPct] = useState<number>(0);
  const [targetType, setTargetType] = useState<'table' | 'room'>('table');
  const [selectedTargetId, setSelectedTargetId] = useState<string>('T3');
  const [menuCategory, setMenuCategory] = useState<'All' | MenuCategory>('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [kitchenNote, setKitchenNote] = useState('');
  const [lastFiredKot, setLastFiredKot] = useState<string | null>(null);
  const [settleMethodByKot, setSettleMethodByKot] = useState<Record<string, PaymentMethod>>({});
  const [folioRoomByKot, setFolioRoomByKot] = useState<Record<string, string>>({});
  const [lastPosSettlement, setLastPosSettlement] = useState<{
    kotNumber: string;
    targetLabel: string;
    methodLabel: string;
    amount: number;
  } | null>(null);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // KDS Audible Chime & Visual Flash Alert State
  const [alertPrefs, setAlertPrefs] = useState<KdsAlertPreferences>(() =>
    loadKdsAlertPreferences()
  );
  const [acknowledgedKotIds, setAcknowledgedKotIds] = useState<Set<string>>(() => new Set());
  const [explicitAlertIds, setExplicitAlertIds] = useState<Set<string>>(() => new Set());
  const [lastChimeEvent, setLastChimeEvent] = useState<{
    kind: KdsOrderAlertKind;
    headline: string;
    detail: string;
    count: number;
    isPreview?: boolean;
  } | null>(null);
  const [chimeCounter, setChimeCounter] = useState<number>(0);

  const prevKotIdsRef = useRef<Set<string>>(new Set(state.kots.map((k) => k.id)));
  const chimedKotIdsRef = useRef<Set<string>>(new Set());
  const previewTimerRef = useRef<number | null>(null);

  const updateAlertPrefs = useCallback(
    (updater: (prev: KdsAlertPreferences) => KdsAlertPreferences) => {
      setAlertPrefs((prev) => {
        const next = updater(prev);
        saveKdsAlertPreferences(next);
        return next;
      });
    },
    []
  );

  // Detect newly dispatched KOTs in real time (from POS Terminal, Guest Room QR, or live sync)
  useEffect(() => {
    const newlyDispatched = detectNewlyDispatchedKots(prevKotIdsRef.current, state.kots);
    prevKotIdsRef.current = new Set(state.kots.map((k) => k.id));

    if (newlyDispatched.length === 0) return;

    const newest = newlyDispatched[0];
    const announcement = formatKdsAlertAnnouncement(newest);
    newlyDispatched.forEach((k) => chimedKotIdsRef.current.add(k.id));

    setExplicitAlertIds((prev) => {
      const next = new Set(prev);
      newlyDispatched.forEach((k) => next.add(k.id));
      return next;
    });

    playKdsChime(announcement.kind, {
      enabled: alertPrefs.soundEnabled,
      volume: alertPrefs.volume,
    });
    setChimeCounter((c) => c + 1);
    setLastChimeEvent({
      kind: announcement.kind,
      headline: announcement.headline,
      detail: announcement.detail,
      count: newlyDispatched.length,
    });
  }, [state.kots, alertPrefs.soundEnabled, alertPrefs.volume]);

  const activeFlashingKotIds = useMemo(
    () =>
      computeActiveFlashingIds(
        state.kots,
        acknowledgedKotIds,
        nowMs,
        DEFAULT_KDS_FLASH_WINDOW_MS,
        explicitAlertIds
      ),
    [state.kots, acknowledgedKotIds, nowMs, explicitAlertIds]
  );

  // If a fresh Room QR or POS order arrived seconds before switching into Live KDS, chime once on entry
  useEffect(() => {
    if (subView !== 'kds') return;
    const unchimedFresh = state.kots
      .filter((k) => activeFlashingKotIds.has(k.id) && !chimedKotIdsRef.current.has(k.id))
      .sort((a, b) => b.createdAt - a.createdAt);

    if (unchimedFresh.length === 0) return;

    const newest = unchimedFresh[0];
    const announcement = formatKdsAlertAnnouncement(newest);
    unchimedFresh.forEach((k) => chimedKotIdsRef.current.add(k.id));

    playKdsChime(announcement.kind, {
      enabled: alertPrefs.soundEnabled,
      volume: alertPrefs.volume,
    });
    setChimeCounter((c) => c + 1);
    setLastChimeEvent({
      kind: announcement.kind,
      headline: announcement.headline,
      detail: announcement.detail,
      count: unchimedFresh.length,
    });
  }, [subView, state.kots, activeFlashingKotIds, alertPrefs.soundEnabled, alertPrefs.volume]);

  useEffect(() => {
    return () => {
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
    };
  }, []);

  const acknowledgeKotAlert = useCallback((kotId: string) => {
    setAcknowledgedKotIds((prev) => {
      const next = new Set(prev);
      next.add(kotId);
      return next;
    });
    setExplicitAlertIds((prev) => {
      if (!prev.has(kotId)) return prev;
      const next = new Set(prev);
      next.delete(kotId);
      return next;
    });
  }, []);

  const acknowledgeAllKdsAlerts = useCallback(() => {
    setAcknowledgedKotIds((prev) => {
      const next = new Set(prev);
      activeFlashingKotIds.forEach((id) => next.add(id));
      return next;
    });
    setExplicitAlertIds(new Set());
    setLastChimeEvent(null);
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
  }, [activeFlashingKotIds]);

  const handleTestChime = useCallback(
    (kind: KdsOrderAlertKind) => {
      playKdsChime(kind, {
        enabled: true,
        volume: alertPrefs.volume,
      });
      setChimeCounter((c) => c + 1);
      setLastChimeEvent({
        kind,
        headline:
          kind === 'room-service'
            ? 'Room Service Chime Preview'
            : 'Dine-In Kitchen Bell Preview',
        detail:
          kind === 'room-service'
            ? '4-tone ascending suite chime · Emerald-gold flash cue active'
            : '2-tone classic kitchen pass bell · Amber-gold flash cue active',
        count: 1,
        isPreview: true,
      });
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
      previewTimerRef.current = window.setTimeout(() => {
        setLastChimeEvent((prev) => (prev?.isPreview ? null : prev));
        previewTimerRef.current = null;
      }, 4500);
    },
    [alertPrefs.volume]
  );

  const activeBannerAlert = useMemo(() => {
    if (lastChimeEvent?.isPreview) {
      return lastChimeEvent;
    }
    const flashingKots = state.kots
      .filter((k) => activeFlashingKotIds.has(k.id))
      .sort((a, b) => b.createdAt - a.createdAt);
    if (flashingKots.length === 0) return null;
    const newest = flashingKots[0];
    const announcement = formatKdsAlertAnnouncement(newest);
    return {
      kind: announcement.kind,
      headline:
        flashingKots.length > 1
          ? `${flashingKots.length} New Kitchen Orders Dispatched`
          : announcement.headline,
      detail: announcement.detail,
      count: flashingKots.length,
      isPreview: false,
    };
  }, [lastChimeEvent, state.kots, activeFlashingKotIds]);

  const occupiedRooms = useMemo(
    () => state.rooms.filter((r) => r.status === 'occupied' || r.status === 'reserved'),
    [state.rooms]
  );

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return state.menuItems.filter((item) => {
      if (menuCategory !== 'All' && item.category !== menuCategory) return false;
      if (vegOnly && !item.isVeg) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.cuisine.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [state.menuItems, menuCategory, vegOnly, menuSearch]);

  const cartCalc = useMemo(() => calculateFnbOrderTotals(cart, discountPct), [cart, discountPct]);

  const activeKotsForTarget = useMemo(
    () =>
      state.kots.filter(
        (k) => !k.settled && k.targetType === targetType && k.targetId === selectedTargetId
      ),
    [state.kots, targetType, selectedTargetId]
  );

  const activeKdsTickets = useMemo(
    () => state.kots.filter((k) => !k.settled && k.status !== 'served'),
    [state.kots]
  );

  const activeQrKdsCount = useMemo(
    () =>
      activeKdsTickets.filter(
        (k) => k.orderSource === 'Room QR' || k.captain === 'Guest QR Order'
      ).length,
    [activeKdsTickets]
  );

  const visibleKdsTickets = useMemo(() => {
    const bySource =
      kdsSourceFilter === 'room-qr'
        ? activeKdsTickets.filter(
            (k) => k.orderSource === 'Room QR' || k.captain === 'Guest QR Order'
          )
        : activeKdsTickets;
    if (kdsStationFilter === 'All') return bySource;
    return bySource.filter((k) =>
      k.items.some((item) => inferKitchenStation(item.name) === kdsStationFilter)
    );
  }, [activeKdsTickets, kdsSourceFilter, kdsStationFilter]);

  const pingWaiterReady = (kot: (typeof activeKdsTickets)[number], station: KitchenStation) => {
    if (kot.status !== 'ready') {
      advanceKotStatus(kot.id, 'ready');
    }
    setWaiterReadyPings((prev) => [
      {
        id: `${kot.id}-${Date.now()}`,
        kotNumber: kot.kotNumber,
        targetLabel: kot.targetLabel,
        station,
        pingedAt: new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }),
      },
      ...prev.filter((p) => p.kotNumber !== kot.kotNumber),
    ].slice(0, 6));
  };

  const addItem = (item: MenuItem) => {
    setLastFiredKot(null);
    setCart((prev) => {
      const existing = prev.find((c) => c.menuItemId === item.id);
      if (existing) {
        return prev.map((c) => (c.menuItemId === item.id ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        { menuItemId: item.id, name: item.name, price: item.price, quantity: 1, isVeg: item.isVeg },
      ];
    });
  };

  const changeQty = (menuItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.menuItemId === menuItemId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const handleFireKot = () => {
    if (cart.length === 0) return;
    const kot = fireKotOrder({
      targetType,
      targetId: selectedTargetId,
      items: cart,
      kitchenNote,
      outlet,
      captain,
      discountPct,
    });
    setLastFiredKot(kot.kotNumber);
    setCart([]);
    setKitchenNote('');
    setDiscountPct(0);
  };

  const handleSettle = (kotId: string, defaultRoom?: string) => {
    const kot = state.kots.find((k) => k.id === kotId);
    const method = settleMethodByKot[kotId] ?? (defaultRoom ? 'Room Folio' : 'UPI');
    const targetRoom =
      method === 'Room Folio'
        ? folioRoomByKot[kotId] ?? defaultRoom ?? occupiedRooms[0]?.number
        : undefined;
    settleKotOrder(kotId, method, targetRoom);
    if (kot) {
      setLastPosSettlement({
        kotNumber: kot.kotNumber,
        targetLabel: kot.targetLabel,
        methodLabel: method === 'Room Folio' && targetRoom ? `Posted to Room ${targetRoom} Folio` : `Settled via ${method}`,
        amount: kot.total,
      });
    }
  };

  const handleLowStockAlert = () => {
    const lowItems = state.inventory.filter((i) => i.stock <= i.reorderLevel);
    const lines = [
      `*${(state.propertyConfig.softwareName || 'HotelOS Enterprise').toUpperCase()} — LOW INVENTORY ALERT*`,
      `${state.propertyConfig.hotelName} · Kitchen & Bar Procurement`,
      '--------------------------------',
      ...(lowItems.length > 0
        ? lowItems.map((i) => `• ${i.name}: ${i.stock} ${i.unit} (Reorder < ${i.reorderLevel} ${i.unit})`)
        : ['All tracked items are currently above reorder threshold.']),
      '--------------------------------',
      `Dispatched from ${state.propertyConfig.softwareName || 'HotelOS Enterprise'} Live POS.`,
    ].join('\n');

    openWhatsAppModal({
      title: 'Low Inventory Procurement Alert',
      recipientName: 'Procurement & Reception Desk',
      recipientPhone: state.whatsappConfig.receptionPhone,
      triggerType: 'Low Inventory Alert',
      message: lines,
    });
  };

  return (
    <div className={`space-y-6 ${tabletCounterMode ? 'erp-tablet-touch' : ''}`}>
      {/* Software Header & Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#E4E4E7]">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold text-[#09090B] tracking-tight">POS &amp; Kitchen KDS</h1>
          <span className="font-mono text-xs text-[#71717A] tabular-nums">
            {activeKdsTickets.length} active KOTs
          </span>
        </div>

        <div className="erp-scroll-tabs items-center gap-1 rounded-md bg-white p-1 border border-[#E4E4E7] w-full lg:w-auto">
          <button
            type="button"
            onClick={() => setSubView('pos')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              subView === 'pos'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <UtensilsCrossed className="w-3.5 h-3.5" />
            POS Terminal
          </button>
          <button
            type="button"
            data-testid="pos-subview-kds"
            onClick={() => setSubView('kds')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap tabular-nums border ${
              subView === 'kds'
                ? 'bg-[#09090B] text-white border-[#09090B]'
                : activeFlashingKotIds.size > 0 && alertPrefs.flashEnabled
                ? 'bg-amber-100 text-amber-950 border-amber-500 kds-tab-alert-flash font-semibold'
                : 'text-[#52525B] border-transparent hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <ChefHat className="w-3.5 h-3.5" />
            Live KDS ({activeKdsTickets.length})
            {subView !== 'kds' && activeFlashingKotIds.size > 0 && (
              <span
                data-testid="kds-tab-new-count"
                className="text-[10px] font-mono uppercase text-amber-900"
              >
                · {activeFlashingKotIds.size} New
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubView('inventory')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              subView === 'inventory'
                ? 'bg-[#09090B] text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            Pantry Stock
          </button>
          <button
            type="button"
            data-testid="pos-tablet-mode-toggle"
            onClick={() => setTabletCounterMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              tabletCounterMode
                ? 'bg-emerald-700 text-white'
                : 'text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5]'
            }`}
          >
            {tabletCounterMode ? 'Tablet POS: ON' : 'Tablet Counter Mode'}
          </button>
        </div>
      </div>

      {/* Spring-Animated POS Settlement Receipt Banner (shown at top when in KDS/Inventory views) */}
      {subView !== 'pos' && (
        <SettlementReceiptBanner
          visible={lastPosSettlement !== null}
          testId="pos-settlement-banner"
          title={
            lastPosSettlement
              ? `${lastPosSettlement.targetLabel} Bill Settled`
              : ''
          }
          reference={lastPosSettlement?.kotNumber}
          subtitle={lastPosSettlement?.methodLabel ?? ''}
          amount={lastPosSettlement?.amount ?? 0}
          onDismiss={() => setLastPosSettlement(null)}
        />
      )}

      {/* Outlet & Captain Ribbon */}
      {subView === 'pos' && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#D4D4D8] px-4 py-3 text-xs">
          <div className="erp-scroll-tabs items-center gap-2 w-full sm:w-auto">
            <span className="text-[10px] uppercase tracking-[0.18em] text-[#09090B] mr-1 whitespace-nowrap shrink-0">
              Outlet:
            </span>
            {POS_OUTLETS.map((out) => (
              <button
                key={out}
                type="button"
                onClick={() => {
                  setOutlet(out);
                  if (out === 'In-Room Dining') {
                    setTargetType('room');
                    if (occupiedRooms[0]) setSelectedTargetId(occupiedRooms[0].number);
                  } else {
                    setTargetType('table');
                  }
                }}
                className={`px-3 py-1.5 border transition-colors whitespace-nowrap shrink-0 ${
                  outlet === out
                    ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                    : 'bg-[#FAFAFA] text-[#52525B] border-[#E4E4E7] hover:border-[#09090B]/45'
                }`}
              >
                {out}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="pos-captain" className="text-[10px] uppercase tracking-[0.16em] text-[#52525B]">
              Captain:
            </label>
            <select
              id="pos-captain"
              value={captain}
              onChange={(e) => setCaptain(e.target.value)}
              className="px-3 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] text-xs text-[#09090B]"
            >
              {POS_CAPTAINS.map((cap) => (
                <option key={cap} value={cap}>
                  {cap}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* VIEW 1: POS TERMINAL */}
      {subView === 'pos' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Column 1 (3 cols): Interactive Floor Plan + Occupied Rooms Selector */}
          <div className="xl:col-span-3 bg-white border border-[#D4D4D8] p-4 space-y-4">
            <div className="grid grid-cols-2 gap-1.5 bg-[#FAFAFA] p-1 border border-[#D4D4D8]">
              <button
                type="button"
                onClick={() => {
                  setTargetType('table');
                  setSelectedTargetId('T3');
                }}
                className={`py-2 text-xs font-medium transition-colors ${
                  targetType === 'table'
                    ? 'bg-[#09090B] text-white font-semibold'
                    : 'text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                Tables ({state.tables.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetType('room');
                  if (occupiedRooms[0]) setSelectedTargetId(occupiedRooms[0].number);
                }}
                className={`py-2 text-xs font-medium transition-colors ${
                  targetType === 'room'
                    ? 'bg-[#09090B] text-white font-semibold'
                    : 'text-[#52525B] hover:text-[#09090B]'
                }`}
              >
                In-Room Dining
              </button>
            </div>

            {targetType === 'table' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {state.tables.map((t) => {
                  const selected = selectedTargetId === t.id;
                  const occupied = t.status !== 'available';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTargetId(t.id)}
                      className={`p-3 border text-left transition-colors ${
                        selected
                          ? 'bg-[#09090B] text-white border-[#09090B]'
                          : occupied
                          ? 'bg-[#F4F4F5] text-[#09090B] border-[#09090B]/45'
                          : 'bg-[#FAFAFA] text-[#27272A] border-[#E4E4E7] hover:border-[#09090B]/45'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-sm font-semibold">{t.label}</span>
                        <span className="text-[10px] opacity-75">{t.seats}p</span>
                      </div>
                      <p className="text-[10px] mt-1 truncate opacity-80">
                        {occupied ? 'Active' : 'Free'}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2">
                {occupiedRooms.map((r) => {
                  const selected = selectedTargetId === r.number;
                  return (
                    <button
                      key={r.number}
                      type="button"
                      onClick={() => setSelectedTargetId(r.number)}
                      className={`w-full p-3 border text-left transition-colors flex items-center justify-between ${
                        selected
                          ? 'bg-[#09090B] text-white border-[#09090B]'
                          : 'bg-[#FAFAFA] text-[#09090B] border-[#D4D4D8] hover:border-[#09090B]/45'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-semibold flex items-center gap-1.5">
                          <BedDouble className="w-3.5 h-3.5" />
                          Room {r.number}
                        </p>
                        <p className="text-[11px] truncate opacity-80 mt-0.5">
                          {r.currentGuest?.guestName ?? 'Active Guest'}
                        </p>
                      </div>
                      <span className="text-[10px] uppercase tracking-wider opacity-75 shrink-0">
                        IRD
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Column 2 (5 cols): Ultra-Fast Menu Punch Grid */}
          <div className="xl:col-span-5 bg-white border border-[#D4D4D8] p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search dishes, Kosha Mangsho, Naan..."
                  aria-label="Search menu items"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-xs text-[#09090B] focus:outline-none focus:border-[#09090B]"
                />
              </div>
              <button
                type="button"
                onClick={() => setVegOnly((v) => !v)}
                className={`px-3 py-2 text-xs border whitespace-nowrap ${
                  vegOnly
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                    : 'bg-[#FAFAFA] border-[#D4D4D8] text-[#27272A]'
                }`}
              >
                Veg Only
              </button>
              <button
                type="button"
                data-testid="pos-toggle-stock-mode-btn"
                onClick={() => setPosStockEditMode((v) => !v)}
                className={`px-3 py-2 text-xs border whitespace-nowrap font-medium ${
                  posStockEditMode
                    ? 'bg-amber-100 border-amber-500 text-amber-950'
                    : 'bg-[#FAFAFA] border-[#D4D4D8] text-[#27272A] hover:border-[#09090B]'
                }`}
              >
                {posStockEditMode ? 'Done Managing Stock' : '86 / Out of Stock'}
              </button>
            </div>

            {posStockEditMode && (
              <div className="px-3 py-2 bg-amber-50 border border-amber-300 text-[11px] text-amber-950">
                <strong>Quick 86 Stock Mode Active:</strong> Click any dish below to toggle it{' '}
                <strong>Out of Stock</strong> or <strong>Back In Stock</strong> live across POS &amp; Guest QR Menu.
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {MENU_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setMenuCategory(cat)}
                  className={`px-2.5 py-1.5 text-[11px] border transition-colors whitespace-nowrap shrink-0 ${
                    menuCategory === cat
                      ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                      : 'bg-[#FAFAFA] text-[#52525B] border-[#E4E4E7] hover:border-[#09090B]/45'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[480px] overflow-y-auto pr-1">
              {filteredMenu.map((item) => {
                const isAvailable = item.available !== false;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    data-testid={`pos-menu-item-${item.id}`}
                    disabled={!posStockEditMode && !isAvailable}
                    whileTap={posStockEditMode || isAvailable ? BILLING_TAP_SPRING : undefined}
                    onClick={() => {
                      if (posStockEditMode) {
                        toggleMenuItemAvailability(item.id, !isAvailable);
                      } else if (isAvailable) {
                        addItem(item);
                      }
                    }}
                    className={`p-3.5 border text-left transition-colors flex flex-col justify-between gap-2 ${
                      !isAvailable
                        ? posStockEditMode
                          ? 'bg-rose-50 border-rose-400 hover:border-emerald-500 cursor-pointer'
                          : 'bg-rose-50/50 border-rose-200 opacity-70 cursor-not-allowed'
                        : posStockEditMode
                        ? 'bg-amber-50/40 border-amber-400 hover:border-rose-500'
                        : 'bg-[#FAFAFA] border-[#E4E4E7] hover:border-[#09090B]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[10px] text-[#71717A]">
                        <span className={item.isVeg ? 'text-emerald-700' : 'text-rose-700'}>
                          {item.isVeg ? 'VEG' : 'NON-VEG'}
                        </span>
                        {!isAvailable ? (
                          <span
                            data-testid={`pos-oos-badge-${item.id}`}
                            className="px-1.5 py-0.5 bg-rose-600 text-white font-mono text-[9px] font-bold uppercase tracking-wider"
                          >
                            OUT OF STOCK
                          </span>
                        ) : (
                          <span>{item.prepMinutes}m prep</span>
                        )}
                      </div>
                      <p
                        className={`text-xs font-medium mt-1 leading-snug ${
                          isAvailable ? 'text-[#09090B]' : 'text-[#71717A] line-through'
                        }`}
                      >
                        {item.name}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-[#E4E4E7]">
                      <span className="font-mono text-xs text-[#09090B] tabular-nums">
                        {formatINR(item.price)}
                      </span>
                      <span
                        className={`text-[10px] uppercase tracking-wider ${
                          !isAvailable
                            ? 'text-rose-700 font-semibold'
                            : posStockEditMode
                            ? 'text-amber-800 font-semibold'
                            : 'text-[#52525B]'
                        }`}
                      >
                        {posStockEditMode
                          ? isAvailable
                            ? 'Mark 86 / OOS'
                            : 'Restore Stock'
                          : isAvailable
                          ? '+ Add'
                          : 'Unavailable'}
                      </span>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Column 3 (4 cols): Active KOT Cart & Open Ticket Settlement */}
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-[#D4D4D8] p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-[#D4D4D8] pb-3">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#09090B]">
                    {outlet}
                  </p>
                  <p className="font-serif text-xl text-[#09090B]">
                    {targetType === 'room' ? `Room ${selectedTargetId}` : `Table ${selectedTargetId}`}
                  </p>
                </div>
                <SpringCountBadge
                  count={cart.reduce((s, c) => s + c.quantity, 0)}
                  suffix=" items"
                  testId="pos-cart-item-count"
                  className="font-mono text-xs text-[#52525B]"
                />
              </div>

              {cart.length === 0 ? (
                <p className="text-xs text-[#71717A] py-4 text-center">
                  Tap dishes from the menu to build a Kitchen Order Ticket.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-48 overflow-y-auto overflow-x-hidden">
                  <AnimatePresence initial={false}>
                    {cart.map((item) => (
                      <motion.div
                        key={item.menuItemId}
                        layout
                        initial={{ opacity: 0, x: -12, scale: 0.96 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={{ opacity: 0, x: 16, scale: 0.94 }}
                        transition={BILLING_ITEM_SPRING}
                        className="flex items-center justify-between gap-2 text-xs pb-2 border-b border-[#E4E4E7]"
                      >
                        <div className="min-w-0">
                          <p className="text-[#09090B] truncate">{item.name}</p>
                          <SpringCurrencyCounter
                            value={item.price * item.quantity}
                            className="font-mono text-[#52525B]"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <motion.button
                            type="button"
                            whileTap={BILLING_TAP_SPRING}
                            onClick={() => changeQty(item.menuItemId, -1)}
                            aria-label={`Remove one ${item.name}`}
                            className="p-1 bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B]"
                          >
                            <Minus className="w-3 h-3" />
                          </motion.button>
                          <SpringCountBadge
                            count={item.quantity}
                            className="font-mono w-5 text-center"
                          />
                          <motion.button
                            type="button"
                            whileTap={BILLING_TAP_SPRING}
                            onClick={() => changeQty(item.menuItemId, 1)}
                            aria-label={`Add one ${item.name}`}
                            className="p-1 bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B]"
                          >
                            <Plus className="w-3 h-3" />
                          </motion.button>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              )}

              {/* Quick Kitchen Notes + Discount Privilege */}
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_NOTES.map((note) => (
                    <button
                      key={note}
                      type="button"
                      onClick={() =>
                        setKitchenNote((prev) => (prev ? `${prev}, ${note}` : note))
                      }
                      className="px-2 py-1 text-[10px] bg-[#FAFAFA] border border-[#D4D4D8] text-[#27272A] hover:border-[#09090B]"
                    >
                      + {note}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  placeholder="Custom kitchen note..."
                  aria-label="Kitchen note"
                  value={kitchenNote}
                  onChange={(e) => setKitchenNote(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#D4D4D8] text-xs text-[#09090B] focus:outline-none focus:border-[#09090B]"
                />
                <div className="flex items-center justify-between gap-2 text-[11px] pt-1">
                  <span className="text-[#52525B]">VIP / Staff Discount:</span>
                  <div className="flex gap-1">
                    {[0, 5, 10, 15].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setDiscountPct(pct)}
                        className={`px-2 py-0.5 font-mono border ${
                          discountPct === pct
                            ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                            : 'bg-[#FAFAFA] text-[#52525B] border-[#E4E4E7]'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Totals with Spring-Physics Currency Counters */}
              <div
                data-testid="pos-billing-totals"
                className="bg-[#FAFAFA] p-3.5 text-xs space-y-1.5 tabular-nums border border-[#E4E4E7]"
              >
                <div className="flex justify-between text-[#52525B]">
                  <span>Subtotal</span>
                  <SpringCurrencyCounter
                    value={cartCalc.subtotal}
                    testId="pos-subtotal"
                    className="font-mono"
                  />
                </div>
                <AnimatePresence initial={false}>
                  {cartCalc.discountAmount > 0 && (
                    <motion.div
                      key="pos-discount-row"
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={BILLING_ITEM_SPRING}
                      className="flex justify-between text-emerald-700"
                    >
                      <span>Discount ({cartCalc.discountPct}%)</span>
                      <SpringCurrencyCounter
                        value={cartCalc.discountAmount}
                        prefix="-"
                        className="font-mono text-emerald-700"
                        highlightOnIncrease="text-emerald-800"
                        highlightOnDecrease="text-emerald-800"
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
                <div className="flex justify-between text-[#52525B]">
                  <span>F&amp;B GST (5% · CGST + SGST)</span>
                  <SpringCurrencyCounter
                    value={cartCalc.gstAmount}
                    testId="pos-gst-total"
                    className="font-mono"
                  />
                </div>
                <div className="flex justify-between items-baseline text-sm font-semibold text-[#09090B] pt-1.5 border-t border-[#E4E4E7]">
                  <span>Bill Total</span>
                  <SpringCurrencyCounter
                    value={cartCalc.total}
                    showDelta
                    testId="pos-bill-total"
                    className="font-mono text-base text-[#09090B]"
                  />
                </div>
              </div>

              {lastFiredKot && (
                <motion.p
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={BILLING_ITEM_SPRING}
                  className="text-xs text-emerald-700"
                >
                  {lastFiredKot} pushed live to KDS! Switch to Live KDS or settle below.
                </motion.p>
              )}

              <motion.button
                type="button"
                data-testid="pos-fire-kot-btn"
                disabled={cart.length === 0}
                whileTap={cart.length > 0 ? BILLING_TAP_SPRING : undefined}
                onClick={handleFireKot}
                className="w-full inline-flex items-center justify-center gap-2 py-3.5 bg-[#09090B] text-white disabled:opacity-40 hover:bg-[#27272A] transition-colors text-xs font-semibold uppercase tracking-[0.16em]"
              >
                <Flame className="w-4 h-4" />
                Fire KOT to Kitchen
              </motion.button>
            </div>

            {/* Spring-Animated POS Settlement Receipt right above Open Tickets */}
            <SettlementReceiptBanner
              visible={lastPosSettlement !== null}
              testId="pos-settlement-banner"
              title={
                lastPosSettlement
                  ? `${lastPosSettlement.targetLabel} Bill Settled`
                  : ''
              }
              reference={lastPosSettlement?.kotNumber}
              subtitle={lastPosSettlement?.methodLabel ?? ''}
              amount={lastPosSettlement?.amount ?? 0}
              onDismiss={() => setLastPosSettlement(null)}
            />

            {/* Active Open Tickets for Settlement */}
            <div className="bg-white border border-[#D4D4D8] p-5 space-y-3">
              <p className="text-xs uppercase tracking-[0.18em] text-[#09090B]">
                Open Tickets · {targetType === 'room' ? `Room ${selectedTargetId}` : `Table ${selectedTargetId}`}
              </p>

              {activeKotsForTarget.length === 0 ? (
                <p className="text-xs text-[#71717A]">No unsettled tickets for this selection.</p>
              ) : (
                <AnimatePresence initial={false}>
                  {activeKotsForTarget.map((kot) => {
                    const defaultRoom = kot.targetType === 'room' ? kot.targetId : undefined;
                    const chosenMethod =
                      settleMethodByKot[kot.id] ?? (defaultRoom ? 'Room Folio' : 'UPI');
                    const chosenRoom =
                      folioRoomByKot[kot.id] ?? defaultRoom ?? occupiedRooms[0]?.number ?? '201';

                    return (
                      <motion.div
                        key={kot.id}
                        layout
                        initial={{ opacity: 0, y: -12, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, x: 24, scale: 0.95 }}
                        transition={BILLING_ITEM_SPRING}
                        className="p-3.5 bg-[#FAFAFA] border border-[#D4D4D8] space-y-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 font-mono font-semibold text-[#09090B]">
                            {kot.kotNumber}
                            {(kot.orderSource === 'Room QR' || kot.captain === 'Guest QR Order') && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-sans font-semibold text-emerald-800">
                                <QrCode className="w-3 h-3" />
                                Room QR
                              </span>
                            )}
                          </span>
                          <span className="uppercase tracking-wider text-[10px] text-[#52525B]">
                            Status: {kot.status}
                          </span>
                        </div>
                        <ul className="space-y-1 text-[#27272A]">
                          {kot.items.map((it) => (
                            <li key={it.menuItemId} className="flex justify-between tabular-nums">
                              <span>
                                {it.quantity}× {it.name}
                              </span>
                              <span className="font-mono">{formatINR(it.price * it.quantity)}</span>
                            </li>
                          ))}
                        </ul>
                        <div className="flex justify-between font-semibold pt-2 border-t border-[#E4E4E7] tabular-nums">
                          <span>Total (Incl. 5% GST)</span>
                          <SpringCurrencyCounter
                            value={kot.total}
                            className="font-mono text-[#09090B]"
                          />
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {(['UPI', 'Card', 'Cash', 'Split', 'Room Folio'] as PaymentMethod[]).map(
                            (method) => (
                              <button
                                key={method}
                                type="button"
                                onClick={() =>
                                  setSettleMethodByKot((prev) => ({ ...prev, [kot.id]: method }))
                                }
                                className={`px-2 py-1 text-[10px] border ${
                                  chosenMethod === method
                                    ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                                    : 'bg-white text-[#27272A] border-[#E4E4E7]'
                                }`}
                              >
                                {method}
                              </button>
                            )
                          )}
                        </div>

                        {chosenMethod === 'Room Folio' && (
                          <select
                            aria-label={`Select room for ${kot.kotNumber}`}
                            value={chosenRoom}
                            onChange={(e) =>
                              setFolioRoomByKot((prev) => ({ ...prev, [kot.id]: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 bg-white border border-[#D4D4D8] text-xs text-[#09090B]"
                          >
                            {occupiedRooms.map((r) => (
                              <option key={r.number} value={r.number}>
                                Post to Room {r.number} · {r.currentGuest?.guestName}
                              </option>
                            ))}
                          </select>
                        )}

                        <motion.button
                          type="button"
                          data-testid={`pos-settle-kot-${kot.kotNumber}`}
                          whileTap={BILLING_TAP_SPRING}
                          onClick={() => handleSettle(kot.id, defaultRoom)}
                          className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold uppercase tracking-[0.14em] transition-colors"
                        >
                          {chosenMethod === 'Room Folio'
                            ? `Post ${formatINR(kot.total)} to Room ${chosenRoom} Folio`
                            : `Settle Bill via ${chosenMethod}`}
                        </motion.button>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: LIVE KITCHEN DISPLAY SYSTEM (KDS) */}
      {subView === 'kds' && (
        <div
          className="space-y-4"
          data-testid="kds-live-board"
          data-chime-count={chimeCounter}
          data-sound-enabled={String(alertPrefs.soundEnabled)}
          data-flash-enabled={String(alertPrefs.flashEnabled)}
        >
          {/* #2 Kitchen Station Splitter + Waiter Ready Pickup Strip */}
          <div
            data-testid="kds-station-splitter"
            className="ios-glass-panel p-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {(['All', 'Main Kitchen', 'Tandoor', 'Bar', 'Bakery'] as const).map((st) => {
                const count =
                  st === 'All'
                    ? activeKdsTickets.length
                    : activeKdsTickets.filter((k) =>
                        k.items.some((item) => inferKitchenStation(item.name) === st)
                      ).length;
                return (
                  <button
                    key={st}
                    type="button"
                    data-testid={`kds-station-filter-${st.toLowerCase().replace(/\s+/g, '-')}`}
                    onClick={() => setKdsStationFilter(st)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap tabular-nums ${
                      kdsStationFilter === st
                        ? 'bg-[#09090B] text-white border-[#09090B]'
                        : 'bg-white/80 text-[#27272A] border-black/10 hover:border-[#09090B]'
                    }`}
                  >
                    {st} ({count})
                  </button>
                );
              })}
            </div>

            {waiterReadyPings.length > 0 && (
              <div
                data-testid="kds-waiter-pickup-strip"
                className="flex flex-wrap items-center gap-2 text-xs"
              >
                <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-800 font-semibold">
                  Waiter Pickup Queue:
                </span>
                {waiterReadyPings.slice(0, 3).map((ping) => (
                  <span
                    key={ping.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 font-medium"
                  >
                    <BellRing className="w-3 h-3 text-emerald-700" />
                    {ping.kotNumber} · {ping.targetLabel} ({ping.station})
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Filter + Kitchen Audible Chime & Flash Alert Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E4E4E7] px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setKdsSourceFilter('all')}
                className={`px-3 py-1.5 text-xs border transition-colors whitespace-nowrap tabular-nums ${
                  kdsSourceFilter === 'all'
                    ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                    : 'bg-[#FAFAFA] text-[#27272A] border-[#E4E4E7] hover:border-[#09090B]/45'
                }`}
              >
                All Active ({activeKdsTickets.length})
              </button>
              <button
                type="button"
                data-testid="kds-filter-room-qr"
                onClick={() => setKdsSourceFilter('room-qr')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border transition-colors whitespace-nowrap tabular-nums ${
                  kdsSourceFilter === 'room-qr'
                    ? 'bg-[#09090B] text-white border-[#09090B] font-semibold'
                    : 'bg-[#FAFAFA] text-[#09090B] border-[#D4D4D8] hover:border-[#09090B]'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                Room QR Orders ({activeQrKdsCount})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="kds-sound-toggle"
                aria-pressed={alertPrefs.soundEnabled}
                onClick={() =>
                  updateAlertPrefs((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border transition-colors whitespace-nowrap ${
                  alertPrefs.soundEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:border-emerald-600'
                    : 'bg-[#FAFAFA] text-[#52525B] border-[#E4E4E7] hover:text-[#09090B]'
                }`}
              >
                {alertPrefs.soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                {alertPrefs.soundEnabled ? 'Chime On' : 'Chime Muted'}
              </button>

              <button
                type="button"
                data-testid="kds-flash-toggle"
                aria-pressed={alertPrefs.flashEnabled}
                onClick={() =>
                  updateAlertPrefs((prev) => ({ ...prev, flashEnabled: !prev.flashEnabled }))
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border transition-colors whitespace-nowrap ${
                  alertPrefs.flashEnabled
                    ? 'bg-amber-50 text-[#09090B] border-amber-400 hover:border-[#09090B]'
                    : 'bg-[#FAFAFA] text-[#52525B] border-[#E4E4E7] hover:text-[#09090B]'
                }`}
              >
                {alertPrefs.flashEnabled ? (
                  <Zap className="w-3.5 h-3.5" />
                ) : (
                  <ZapOff className="w-3.5 h-3.5" />
                )}
                {alertPrefs.flashEnabled ? 'Flash On' : 'Flash Off'}
              </button>

              <span aria-hidden="true" className="hidden sm:inline-block h-5 w-px bg-white/12 mx-0.5" />

              <button
                type="button"
                data-testid="kds-test-dinein-chime"
                onClick={() => handleTestChime('dine-in')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B]/45 text-[#27272A] hover:text-[#09090B] transition-colors whitespace-nowrap"
              >
                <BellRing className="w-3.5 h-3.5 text-[#09090B]" />
                Test Dine-In Bell
              </button>

              <button
                type="button"
                data-testid="kds-test-room-chime"
                onClick={() => handleTestChime('room-service')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#FAFAFA] border border-[#E4E4E7] hover:border-emerald-600/60 text-[#27272A] hover:text-emerald-800 transition-colors whitespace-nowrap"
              >
                <BellRing className="w-3.5 h-3.5 text-emerald-700" />
                Test Room Chime
              </button>
            </div>
          </div>

          {/* Live Incoming Order Flash Banner (aria-live assertive for kitchen displays) */}
          <AnimatePresence initial={false}>
            {activeBannerAlert && (
              <motion.div
                key={`kds-banner-${activeBannerAlert.kind}-${activeBannerAlert.detail}`}
                role="alert"
                aria-live="assertive"
                data-testid="kds-incoming-flash-banner"
                data-alert-kind={activeBannerAlert.kind}
                initial={{ opacity: 0, y: -10, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.99 }}
                transition={BILLING_ITEM_SPRING}
                className={`px-5 py-3.5 border flex flex-wrap items-center justify-between gap-4 ${
                  activeBannerAlert.kind === 'room-service'
                    ? `bg-emerald-50 border-emerald-400/75 ${
                        alertPrefs.flashEnabled ? 'kds-flash-room-service' : ''
                      }`
                    : `bg-amber-50 border-[#09090B] ${
                        alertPrefs.flashEnabled ? 'kds-flash-dine-in' : ''
                      }`
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0 relative z-10">
                  <div
                    className={`w-9 h-9 border flex items-center justify-center shrink-0 ${
                      activeBannerAlert.kind === 'room-service'
                        ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-800'
                        : 'bg-[#F4F4F5] border-[#09090B] text-[#09090B]'
                    }`}
                  >
                    <BellRing className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-xs font-semibold uppercase tracking-[0.16em] ${
                          activeBannerAlert.kind === 'room-service'
                            ? 'text-emerald-800'
                            : 'text-[#09090B]'
                        }`}
                      >
                        {activeBannerAlert.headline}
                      </span>
                      <span aria-hidden="true" className="text-[#A1A1AA]">
                        ·
                      </span>
                      <span className="text-xs text-[#27272A]">
                        {alertPrefs.soundEnabled || activeBannerAlert.isPreview
                          ? 'Audible Chime Active'
                          : 'Visual Alert Only (Muted)'}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-[#09090B] mt-0.5 truncate">
                      {activeBannerAlert.detail}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="kds-ack-alerts-btn"
                  onClick={acknowledgeAllKdsAlerts}
                  className="relative z-10 inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] hover:border-[#09090B] text-xs font-medium text-[#09090B] hover:text-[#09090B] transition-colors whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  Acknowledge
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {visibleKdsTickets.length === 0 ? (
            <div className="bg-white border border-[#D4D4D8] p-12 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-700 mx-auto" />
              <p className="font-serif text-2xl text-[#09090B]">Kitchen Queue Clear</p>
              <p className="text-xs text-[#52525B]">
                {kdsSourceFilter === 'room-qr'
                  ? 'No active In-Room QR dining orders right now.'
                  : 'All Kitchen Order Tickets have been served. Punch a new order in POS or scan a room QR to see live KDS timers.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {visibleKdsTickets.map((kot) => {
                const elapsed = formatElapsed(kot.createdAt, nowMs);
                const primaryStation: KitchenStation =
                  kot.items[0] ? inferKitchenStation(kot.items[0].name) : 'Main Kitchen';
                const sla = evaluateKdsTicketSla(kot.createdAt, primaryStation, nowMs);
                const isRoomQr = kot.orderSource === 'Room QR' || kot.captain === 'Guest QR Order';
                const alertKind = classifyKdsAlertKind(kot);
                const isFlashing = activeFlashingKotIds.has(kot.id);
                const flashClass =
                  isFlashing && alertPrefs.flashEnabled
                    ? alertKind === 'room-service'
                      ? 'kds-flash-room-service'
                      : 'kds-flash-dine-in'
                    : '';

                return (
                  <motion.div
                    key={kot.id}
                    layout
                    initial={{ opacity: 0, y: -10, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={BILLING_ITEM_SPRING}
                    data-testid={`kds-ticket-${kot.kotNumber}`}
                    data-kds-alert-active={String(isFlashing)}
                    data-kds-alert-kind={alertKind}
                    className={`bg-white border p-5 flex flex-col justify-between gap-4 ${flashClass} ${
                      isFlashing
                        ? alertKind === 'room-service'
                          ? 'border-emerald-400'
                          : 'border-[#09090B]'
                        : kot.status === 'ready'
                        ? 'border-emerald-300'
                        : kot.status === 'preparing'
                        ? 'border-amber-300'
                        : 'border-[#09090B]/45'
                    }`}
                  >
                    <div className="space-y-3 relative z-10">
                      {isFlashing && (
                        <div
                          data-testid={`kds-flash-ribbon-${kot.kotNumber}`}
                          className={`-mx-5 -mt-5 mb-3 px-5 py-2 border-b flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] ${
                            alertKind === 'room-service'
                              ? 'bg-emerald-50 border-emerald-400/45 text-emerald-800'
                              : 'bg-amber-50 border-[#09090B] text-amber-900'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <BellRing className="w-3.5 h-3.5" />
                            {alertKind === 'room-service'
                              ? isRoomQr
                                ? 'New Room QR Order'
                                : 'New Room Service Order'
                              : 'New Dine-In Order'}
                          </span>
                          <button
                            type="button"
                            data-testid={`kds-ack-ticket-${kot.kotNumber}`}
                            onClick={() => acknowledgeKotAlert(kot.id)}
                            className="text-[10px] font-medium normal-case tracking-normal text-[#27272A] hover:text-[#09090B] underline underline-offset-2"
                          >
                            Dismiss flash
                          </button>
                        </div>
                      )}

                      <div className="flex items-start justify-between border-b border-[#E4E4E7] pb-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-mono text-base font-semibold text-[#09090B]">
                              {kot.kotNumber}
                            </p>
                            {isRoomQr && (
                              <span
                                data-testid={`kds-qr-tag-${kot.kotNumber}`}
                                className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-800"
                              >
                                <QrCode className="w-3 h-3" />
                                Room QR
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-[#09090B] font-medium mt-0.5">
                            {kot.targetLabel}
                          </p>
                          <p className="text-[11px] text-[#71717A] mt-0.5">
                            {kot.outlet ?? POS_OUTLETS[0]} · {kot.captain ?? 'Captain'}
                          </p>
                        </div>
                        <div className="text-right">
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-sm tabular-nums ${
                              sla.slaStatus === 'overdue'
                                ? 'text-rose-700 font-bold'
                                : sla.slaStatus === 'warning'
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-emerald-700 font-medium'
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5" />
                            {elapsed.label}
                          </span>
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[#52525B] mt-0.5">
                            {primaryStation} · SLA {sla.targetMinutes}m
                          </p>
                          <p className="text-[10px] uppercase tracking-wider text-[#52525B]">
                            {kot.status === 'new'
                              ? 'New Ticket'
                              : kot.status === 'preparing'
                              ? 'On Flame / Preparing'
                              : 'Ready to Serve'}
                          </p>
                        </div>
                      </div>

                      <ul className="space-y-2 text-sm">
                        {kot.items.map((item) => (
                          <li key={item.menuItemId} className="flex items-start justify-between gap-2">
                            <span className="text-[#09090B]">
                              <strong className="font-mono text-[#09090B] mr-2">
                                {item.quantity}×
                              </strong>
                              {item.name}
                            </span>
                            <span
                              className={`text-[10px] font-mono shrink-0 ${
                                item.isVeg ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {item.isVeg ? 'VEG' : 'NV'}
                            </span>
                          </li>
                        ))}
                      </ul>

                      {kot.kitchenNote && (
                        <p className="text-xs text-amber-900 bg-amber-50 border border-amber-300 p-2.5">
                          Chef Note: {kot.kitchenNote}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#E4E4E7] flex flex-wrap gap-2 relative z-10">
                      {kot.status === 'new' && (
                        <button
                          type="button"
                          data-testid={`kds-start-prep-${kot.kotNumber}`}
                          onClick={() => {
                            acknowledgeKotAlert(kot.id);
                            advanceKotStatus(kot.id, 'preparing');
                          }}
                          className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold uppercase tracking-[0.14em]"
                        >
                          Start Preparing
                        </button>
                      )}
                      {kot.status === 'preparing' && (
                        <button
                          type="button"
                          data-testid={`kds-waiter-ping-${kot.kotNumber}`}
                          onClick={() => pingWaiterReady(kot, primaryStation)}
                          className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold uppercase tracking-[0.14em]"
                        >
                          Ready · Ping Waiter
                        </button>
                      )}
                      {kot.status === 'ready' && (
                        <>
                          <button
                            type="button"
                            data-testid={`kds-waiter-reping-${kot.kotNumber}`}
                            onClick={() => pingWaiterReady(kot, primaryStation)}
                            className="px-3 py-2.5 bg-emerald-50 border border-emerald-400 text-emerald-900 hover:bg-emerald-100 text-xs font-semibold whitespace-nowrap"
                          >
                            Ping Waiter
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              settleKotOrder(
                              kot.id,
                              kot.targetType === 'room' ? 'Room Folio' : 'UPI',
                              kot.targetType === 'room' ? kot.targetId : undefined
                            )
                          }
                          className="flex-1 py-2.5 bg-[#09090B] hover:bg-[#09090B] text-white text-xs font-semibold uppercase tracking-[0.14em]"
                        >
                          {kot.targetType === 'room'
                            ? `Deliver & Post to Room ${kot.targetId}`
                            : 'Serve & Settle (UPI)'}
                        </button>
                        </>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: PANTRY QUICK STOCK */}
      {subView === 'inventory' && (
        <div className="bg-white border border-[#D4D4D8] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#D4D4D8] pb-4">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-[#09090B]">
                Live Kitchen &amp; Bar Pantry Stock
              </p>
              <h3 className="font-serif text-2xl text-[#09090B] mt-0.5">
                Quick Par-Level Consumption &amp; Restock
              </h3>
            </div>
            <button
              type="button"
              onClick={handleLowStockAlert}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#09090B] text-white text-xs font-semibold uppercase tracking-[0.14em] hover:bg-[#27272A]"
            >
              <MessageCircle className="w-4 h-4" />
              WhatsApp Low-Stock Alert
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#D4D4D8] text-[#52525B] uppercase tracking-wider">
                  <th className="py-3">SKU &amp; Item</th>
                  <th className="py-3">Department</th>
                  <th className="py-3 text-right">Current Stock</th>
                  <th className="py-3 text-right">Reorder Level</th>
                  <th className="py-3">Status</th>
                  <th className="py-3 text-right">Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] tabular-nums">
                {state.inventory
                  .filter((i) => i.department === 'Kitchen' || i.department === 'Bar')
                  .map((item) => {
                    const isLow = item.stock <= item.reorderLevel;
                    return (
                      <tr key={item.id}>
                        <td className="py-3.5">
                          <p className="text-sm text-[#09090B] font-medium">{item.name}</p>
                          <p className="font-mono text-[10px] text-[#71717A]">{item.sku}</p>
                        </td>
                        <td className="py-3.5 text-[#52525B]">{item.department}</td>
                        <td className="py-3.5 text-right font-mono text-[#09090B]">
                          {item.stock} {item.unit}
                        </td>
                        <td className="py-3.5 text-right font-mono text-[#52525B]">
                          {item.reorderLevel} {item.unit}
                        </td>
                        <td className="py-3.5">
                          {isLow ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Low Stock
                            </span>
                          ) : (
                            <span className="text-emerald-700">Optimal</span>
                          )}
                        </td>
                        <td className="py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateInventoryStock(item.id, -1)}
                              aria-label={`Consume 1 ${item.unit} of ${item.name}`}
                              className="p-1.5 bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B]"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updateInventoryStock(item.id, 5)}
                              aria-label={`Restock 5 ${item.unit} of ${item.name}`}
                              className="p-1.5 bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#09090B]"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
