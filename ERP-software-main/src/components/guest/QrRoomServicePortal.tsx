import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  BedDouble,
  BellRing,
  Bot,
  Car,
  CheckCircle2,
  ChefHat,
  Clock,
  Droplets,
  Leaf,
  Loader2,
  Minus,
  MoonStar,
  Plus,
  QrCode,
  Search,
  Send,
  Shirt,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';
import { CartItem, ConciergeCategory, MenuCategory, MenuItem } from '../../types/hotel';
import { useAurestaStore } from '../../store/useAurestaStore';
import { calculateFnbOrderTotals, formatINR } from '../../utils/hotelLogic';
import { CONCIERGE_SERVICE_CATALOG } from '../../utils/qrConciergeEngine';
import { AurestaCrest } from '../AurestaLogo';
import {
  BILLING_TAP_SPRING,
  SettlementReceiptBanner,
  SpringCurrencyCounter,
} from '../ui/SpringCurrencyCounter';

interface QrRoomServicePortalProps {
  initialRoomNumber: string;
  onExitToWebsite: () => void;
  onOpenErpDesk: () => void;
}

const MENU_TABS: ('All' | MenuCategory)[] = [
  'All',
  'Starters',
  'Main Course',
  'Indian Breads',
  'Desserts',
  'Beverages',
];

function CategoryIcon({ category, className }: { category: ConciergeCategory; className?: string }) {
  switch (category) {
    case 'Extra Towels & Linen':
      return <BedDouble className={className} />;
    case 'Room Cleaning / Turndown':
      return <Sparkles className={className} />;
    case 'Toiletries & Water':
      return <Droplets className={className} />;
    case 'Laundry Pickup':
      return <Shirt className={className} />;
    case 'AC / Technical Fix':
      return <Wrench className={className} />;
    case 'Bellboy / Airport Cab':
      return <Car className={className} />;
    case 'Do Not Disturb':
      return <MoonStar className={className} />;
  }
}

export function QrRoomServicePortal({
  initialRoomNumber,
  onExitToWebsite,
  onOpenErpDesk,
}: QrRoomServicePortalProps) {
  const {
    state,
    submitQrInRoomDiningOrder,
    submitQrConciergeRequest,
  } = useAurestaStore();

  const [selectedRoomNumber, setSelectedRoomNumber] = useState<string>(() => {
    const exists = state.rooms.some((r) => r.number === initialRoomNumber);
    return exists ? initialRoomNumber : state.rooms[0]?.number ?? '201';
  });
  const [activeTab, setActiveTab] = useState<'dining' | 'concierge' | 'tracker'>('dining');

  // In-Room Dining State
  const [menuCategory, setMenuCategory] = useState<'All' | MenuCategory>('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [kitchenNote, setKitchenNote] = useState('');

  // Concierge Request State
  const [selectedService, setSelectedService] = useState<ConciergeCategory>('Extra Towels & Linen');
  const [requestPriority, setRequestPriority] = useState<'Normal' | 'Urgent'>('Normal');
  const [requestNote, setRequestNote] = useState('');

  // Multilingual AI Hotel Concierge State
  const [aiLanguage, setAiLanguage] = useState<'English' | 'Hindi' | 'Bengali'>('English');
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const handleAskAiConcierge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim()) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const response = await fetch('/api/ai/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: aiQuestion.trim(),
          language: aiLanguage,
          hotelName: state.propertyConfig.hotelName,
          city: state.propertyConfig.city,
          roomNumber: selectedRoomNumber,
          checkInTime: state.propertyConfig.checkInTime,
          checkOutTime: state.propertyConfig.checkOutTime,
          restaurantName: state.propertyConfig.primaryOutletName || 'Signature Dining',
        }),
      });
      const json = (await response.json()) as { ok?: boolean; reply?: string; error?: string };
      if (!response.ok || !json.ok || !json.reply) {
        throw new Error(json.error || 'Concierge assistant is temporarily unavailable.');
      }
      setAiAnswer(json.reply);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI Concierge.');
    } finally {
      setAiLoading(false);
    }
  };

  // Confirmation Banner
  const [receiptBanner, setReceiptBanner] = useState<{
    title: string;
    reference: string;
    subtitle: string;
    amount: number;
  } | null>(null);

  const activeRoom = useMemo(
    () => state.rooms.find((r) => r.number === selectedRoomNumber) ?? state.rooms[0],
    [state.rooms, selectedRoomNumber]
  );

  const activeCategory = useMemo(
    () => state.roomCategories.find((c) => c.id === activeRoom?.categoryId),
    [state.roomCategories, activeRoom]
  );

  const guestDisplayName =
    activeRoom?.currentGuest?.guestName ?? `Suite ${selectedRoomNumber} Guest`;

  const filteredMenu = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.menuItems.filter((item) => {
      if (menuCategory !== 'All' && item.category !== menuCategory) return false;
      if (vegOnly && !item.isVeg) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q) &&
        !item.cuisine.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [state.menuItems, menuCategory, vegOnly, searchQuery]);

  const cartTotals = useMemo(() => calculateFnbOrderTotals(cart, 0), [cart]);
  const totalCartItems = useMemo(() => cart.reduce((s, c) => s + c.quantity, 0), [cart]);

  // Room-specific live orders & requests
  const roomKots = useMemo(
    () =>
      state.kots.filter(
        (k) => k.targetType === 'room' && k.targetId === selectedRoomNumber
      ),
    [state.kots, selectedRoomNumber]
  );

  const roomRequests = useMemo(
    () => state.conciergeRequests.filter((r) => r.roomNumber === selectedRoomNumber),
    [state.conciergeRequests, selectedRoomNumber]
  );

  const activeTrackerCount =
    roomKots.filter((k) => !k.settled && k.status !== 'served').length +
    roomRequests.filter((r) => r.status !== 'Completed').length;

  const activeCatalogItem = useMemo(
    () =>
      CONCIERGE_SERVICE_CATALOG.find((c) => c.category === selectedService) ??
      CONCIERGE_SERVICE_CATALOG[0],
    [selectedService]
  );

  const addMenuItem = (item: MenuItem) => {
    setCart((prev) => {
      const existing = prev.find((c) => c.menuItemId === item.id);
      if (existing) {
        return prev.map((c) =>
          c.menuItemId === item.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [
        ...prev,
        {
          menuItemId: item.id,
          name: item.name,
          price: item.price,
          quantity: 1,
          isVeg: item.isVeg,
        },
      ];
    });
  };

  const updateCartQty = (menuItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.menuItemId === menuItemId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const handlePlaceDiningOrder = () => {
    if (cart.length === 0) return;
    const kot = submitQrInRoomDiningOrder({
      roomNumber: selectedRoomNumber,
      items: cart,
      kitchenNote,
      guestName: guestDisplayName,
    });
    setCart([]);
    setKitchenNote('');
    setReceiptBanner({
      title: `Kitchen Order Sent · Suite ${selectedRoomNumber}`,
      reference: kot.kotNumber,
      subtitle:
        'Dispatched live to Restaurant POS & Kitchen KDS. Charges will be added to your Room Folio on delivery.',
      amount: kot.total,
    });
    setActiveTab('tracker');
  };

  const handleSubmitConcierge = (e: React.FormEvent) => {
    e.preventDefault();
    const req = submitQrConciergeRequest({
      roomNumber: selectedRoomNumber,
      category: selectedService,
      priority: requestPriority,
      notes: requestNote.trim() || `${selectedService} requested via Room QR`,
      guestName: guestDisplayName,
      source: 'Room QR',
    });
    setRequestNote('');
    setRequestPriority('Normal');
    setReceiptBanner({
      title: `Request Dispatched · ${req.department}`,
      reference: req.requestCode,
      subtitle: `${req.assignedTo} has been notified (Target SLA: ${req.slaTargetMins} mins)${
        req.linkedTicketId ? ' · Engineering Work Order opened automatically' : ''
      }.`,
      amount: 0,
    });
    setActiveTab('tracker');
  };

  return (
    <div
      data-testid="qr-room-portal"
      className="min-h-dvh overflow-x-clip bg-[#08080A] text-[#F6F2EA] pb-32 lg:pb-12"
    >
      {/* Compact Sticky Suite Top Bar (<= 56px, single-row, thumb-safe) */}
      <header className="sticky top-0 z-40 h-14 bg-[#0C0C0F]/95 backdrop-blur-xl border-b border-[#C8A24A]/25">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AurestaCrest className="w-4 h-6 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-serif text-[#F6F2EA] truncate">
                {state.propertyConfig.hotelName}
              </p>
              <p className="text-[10px] text-[#E6CA7E] font-mono truncate">
                Suite {selectedRoomNumber} · {guestDisplayName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="sr-only" htmlFor="qr-room-switcher">
              Switch Suite
            </label>
            <select
              id="qr-room-switcher"
              data-testid="qr-room-switcher"
              value={selectedRoomNumber}
              onChange={(e) => setSelectedRoomNumber(e.target.value)}
              className="px-2.5 py-1.5 bg-[#141418] border border-[#C8A24A]/35 text-xs font-mono text-[#E6CA7E] min-h-[36px]"
            >
              {state.rooms.map((r) => {
                const nameParts = r.currentGuest?.guestName.trim().split(/\s+/) || [];
                const shortGuest =
                  nameParts.length >= 2 && nameParts[0].endsWith('.')
                    ? `${nameParts[0]} ${nameParts[1]}`
                    : nameParts[0] || '';
                return (
                  <option key={r.number} value={r.number}>
                    Rm {r.number}
                    {shortGuest ? ` · ${shortGuest}` : ''}
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              data-testid="qr-portal-open-erp-btn"
              onClick={onOpenErpDesk}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#141418] border border-white/15 hover:border-[#C8A24A]/55 text-xs text-[#F6F2EA]/80 hover:text-[#E6CA7E] transition-colors whitespace-nowrap"
            >
              ERP Desk
            </button>

            <button
              type="button"
              data-testid="qr-portal-exit-btn"
              onClick={onExitToWebsite}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-white/15 text-xs text-[#F6F2EA]/75 hover:text-white transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Website</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7 space-y-6">
        {/* Welcome Suite Banner */}
        <section className="bg-[#111114] border border-[#C8A24A]/30 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#E6CA7E] flex items-center gap-2">
              <QrCode className="w-3.5 h-3.5" />
              In-Room Digital Butler · Suite {selectedRoomNumber}
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl text-[#F6F2EA]">
              Welcome, <span className="italic text-gold-gradient">{guestDisplayName}</span>
            </h1>
            <p className="text-xs text-[#F6F2EA]/65">
              {activeCategory?.name ?? 'Luxury Suite'} · Order directly from our kitchen or dispatch
              housekeeping &amp; concierge in one tap.
            </p>
          </div>

          {/* Primary Segmented Navigation (Desktop & Tablet) */}
          <div
            role="tablist"
            aria-label="In-Room QR Services"
            className="hidden md:flex items-center gap-1.5 bg-[#0A0A0C] p-1 border border-white/12"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'dining'}
              data-testid="qr-tab-dining"
              onClick={() => setActiveTab('dining')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'dining'
                  ? 'bg-[#C8A24A] text-[#08080A] font-semibold'
                  : 'text-[#F6F2EA]/75 hover:text-white'
              }`}
            >
              <UtensilsCrossed className="w-3.5 h-3.5" />
              In-Room Dining
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'concierge'}
              data-testid="qr-tab-concierge"
              onClick={() => setActiveTab('concierge')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'concierge'
                  ? 'bg-[#C8A24A] text-[#08080A] font-semibold'
                  : 'text-[#F6F2EA]/75 hover:text-white'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              Housekeeping &amp; Concierge
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tracker'}
              data-testid="qr-tab-tracker"
              onClick={() => setActiveTab('tracker')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                activeTab === 'tracker'
                  ? 'bg-[#C8A24A] text-[#08080A] font-semibold'
                  : 'text-[#F6F2EA]/75 hover:text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Live Status ({activeTrackerCount})
            </button>
          </div>
        </section>

        {/* Live Confirmation Banner */}
        <SettlementReceiptBanner
          visible={receiptBanner !== null}
          testId="qr-confirmation-banner"
          title={receiptBanner?.title ?? ''}
          reference={receiptBanner?.reference}
          subtitle={receiptBanner?.subtitle ?? ''}
          amount={receiptBanner?.amount ?? 0}
          onDismiss={() => setReceiptBanner(null)}
        />

        {/* TAB 1: IN-ROOM DINING MENU -> LINKED TO RESTAURANT POS & KITCHEN KDS */}
        {activeTab === 'dining' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Menu Catalog Column */}
            <div className="lg:col-span-8 space-y-4">
              <div className="bg-[#111114] border border-white/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 text-[#C8A24A]/70 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      aria-label="Search in-room dining dishes"
                      placeholder="Search biryani, tandoor, coffee, desserts…"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 bg-[#08080A] border border-white/15 text-xs text-[#F6F2EA] focus:border-[#C8A24A] focus:outline-none min-h-[44px]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setVegOnly((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs border transition-colors whitespace-nowrap min-h-[44px] ${
                      vegOnly
                        ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-300 font-semibold'
                        : 'bg-[#08080A] border-white/15 text-[#F6F2EA]/75 hover:border-[#C8A24A]/45'
                    }`}
                  >
                    <Leaf className="w-3.5 h-3.5" />
                    Pure Veg Only
                  </button>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {MENU_TABS.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setMenuCategory(cat)}
                      className={`px-3.5 py-2 text-xs border transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
                        menuCategory === cat
                          ? 'bg-[#C8A24A] text-[#08080A] border-[#C8A24A] font-semibold'
                          : 'bg-[#08080A] text-[#F6F2EA]/75 border-white/12 hover:border-[#C8A24A]/45'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredMenu.map((item) => {
                  const inCart = cart.find((c) => c.menuItemId === item.id);
                  const isAvailable = item.available !== false;
                  return (
                    <div
                      key={item.id}
                      data-testid={`qr-menu-item-${item.id}`}
                      className={`border p-4 flex flex-col justify-between gap-3 transition-colors ${
                        isAvailable
                          ? 'bg-[#121215] border-white/10 hover:border-[#C8A24A]/35'
                          : 'bg-[#121215]/60 border-rose-500/25 opacity-75'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#F6F2EA]/55">
                          <span>
                            {item.cuisine} · {item.prepMinutes} min
                          </span>
                          {!isAvailable ? (
                            <span className="px-2 py-0.5 bg-rose-600/90 text-white font-mono text-[10px] font-bold uppercase tracking-wider">
                              Out of Stock
                            </span>
                          ) : (
                            <span
                              className={`font-mono font-semibold ${
                                item.isVeg ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {item.isVeg ? 'VEG' : 'NON-VEG'}
                            </span>
                          )}
                        </div>
                        <h3
                          className={`text-sm font-medium ${
                            isAvailable ? 'text-[#F6F2EA]' : 'text-[#F6F2EA]/60 line-through'
                          }`}
                        >
                          {item.name}
                        </h3>
                        <p className="text-xs text-[#F6F2EA]/55 leading-relaxed line-clamp-2">
                          {!isAvailable && item.outOfStockReason
                            ? item.outOfStockReason
                            : item.description}
                        </p>
                      </div>

                      <div className="pt-2.5 border-t border-white/[0.08] flex items-center justify-between gap-3">
                        <span className="font-mono text-sm font-semibold text-[#E6CA7E] tabular-nums">
                          {formatINR(item.price)}
                        </span>

                        {!isAvailable ? (
                          <span className="inline-flex items-center px-3 min-h-[40px] bg-rose-950/60 border border-rose-500/35 text-rose-300 text-[11px] font-semibold uppercase tracking-[0.12em]">
                            Unavailable
                          </span>
                        ) : inCart ? (
                          <div className="inline-flex items-center border border-[#C8A24A]/60 bg-[#0A0A0C]">
                            <button
                              type="button"
                              aria-label={`Remove one ${item.name}`}
                              onClick={() => updateCartQty(item.id, -1)}
                              className="w-11 h-11 flex items-center justify-center text-[#E6CA7E] hover:bg-white/[0.06]"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-8 text-center font-mono text-xs font-semibold tabular-nums">
                              {inCart.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Add one more ${item.name}`}
                              onClick={() => updateCartQty(item.id, 1)}
                              className="w-11 h-11 flex items-center justify-center text-[#E6CA7E] hover:bg-white/[0.06]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <motion.button
                            type="button"
                            whileTap={BILLING_TAP_SPRING}
                            data-testid={`qr-add-dish-${item.id}`}
                            onClick={() => addMenuItem(item)}
                            className="inline-flex items-center gap-1.5 px-4 min-h-[44px] bg-[#1A1A20] border border-[#C8A24A]/45 text-[#E6CA7E] hover:bg-[#C8A24A] hover:text-[#08080A] text-xs font-semibold uppercase tracking-[0.12em] transition-colors whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add
                          </motion.button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sticky Room-Service Order Tray */}
            <aside
              id="qr-dining-tray"
              className="lg:col-span-4 lg:sticky lg:top-20 bg-[#121215] border border-[#C8A24A]/35 p-5 space-y-4 scroll-mt-20"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#E6CA7E]">
                    Suite {selectedRoomNumber} Tray
                  </p>
                  <h2 className="font-serif text-xl text-[#F6F2EA]">Your Dining Order</h2>
                </div>
                <span className="font-mono text-xs text-[#E6CA7E] tabular-nums">
                  {totalCartItems} {totalCartItems === 1 ? 'item' : 'items'}
                </span>
              </div>

              {cart.length === 0 ? (
                <div className="py-8 text-center space-y-2">
                  <ShoppingBag className="w-7 h-7 text-[#C8A24A]/50 mx-auto" />
                  <p className="text-sm text-[#F6F2EA]/75">Your tray is empty</p>
                  <p className="text-xs text-[#F6F2EA]/48">
                    Tap Add on any dish to send an order straight to {state.propertyConfig.primaryOutletName || 'the Kitchen'} KDS.
                  </p>
                </div>
              ) : (
                <>
                  <ul className="space-y-2.5 max-h-60 overflow-y-auto pr-1 text-xs">
                    {cart.map((c) => (
                      <li
                        key={c.menuItemId}
                        className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]"
                      >
                        <div className="min-w-0">
                          <p className="text-[#F6F2EA] font-medium truncate">{c.name}</p>
                          <p className="text-[11px] text-[#F6F2EA]/50 font-mono tabular-nums">
                            {c.quantity} × {formatINR(c.price)}
                          </p>
                        </div>
                        <span className="font-mono text-[#E6CA7E] tabular-nums shrink-0">
                          {formatINR(c.price * c.quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div>
                    <label
                      htmlFor="qr-chef-note"
                      className="block text-[11px] text-[#F6F2EA]/65 mb-1"
                    >
                      Chef Instructions (Optional)
                    </label>
                    <input
                      id="qr-chef-note"
                      type="text"
                      placeholder="e.g. Less spicy, serve extra cutlery…"
                      value={kitchenNote}
                      onChange={(e) => setKitchenNote(e.target.value)}
                      className="w-full px-3 py-2.5 bg-[#08080A] border border-white/15 text-xs text-[#F6F2EA] focus:border-[#C8A24A] focus:outline-none min-h-[44px]"
                    />
                  </div>

                  <div className="bg-[#0A0A0C] border border-white/10 p-3.5 space-y-1.5 text-xs tabular-nums">
                    <div className="flex justify-between text-[#F6F2EA]/65">
                      <span>Subtotal</span>
                      <span className="font-mono">{formatINR(cartTotals.taxableAmount)}</span>
                    </div>
                    <div className="flex justify-between text-[#F6F2EA]/65">
                      <span>GST (5% · 2.5% CGST + 2.5% SGST)</span>
                      <span className="font-mono">{formatINR(cartTotals.gstAmount)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-white/10 text-sm font-semibold text-[#F6F2EA]">
                      <span>Total to Room Folio</span>
                      <SpringCurrencyCounter
                        value={cartTotals.total}
                        testId="qr-cart-grand-total"
                        className="font-mono text-[#E6CA7E]"
                      />
                    </div>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={BILLING_TAP_SPRING}
                    data-testid="qr-place-dining-order-btn"
                    onClick={handlePlaceDiningOrder}
                    className="w-full min-h-[48px] btn-luxury-gold text-xs font-semibold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2"
                  >
                    <ChefHat className="w-4 h-4" />
                    Send Order to Kitchen
                  </motion.button>
                </>
              )}
            </aside>
          </div>
        )}

        {/* TAB 2: HOUSEKEEPING & CONCIERGE DISPATCH REQUESTS */}
        {activeTab === 'concierge' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* 1-Tap Service Selector Grid */}
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {CONCIERGE_SERVICE_CATALOG.map((svc) => {
                const selected = selectedService === svc.category;
                return (
                  <button
                    key={svc.category}
                    type="button"
                    data-testid={`qr-service-card-${svc.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                    onClick={() => {
                      setSelectedService(svc.category);
                      setRequestNote('');
                    }}
                    className={`text-left p-4 border transition-colors min-h-[112px] flex flex-col justify-between gap-2.5 ${
                      selected
                        ? 'bg-[#C8A24A]/14 border-[#C8A24A] text-[#F6F2EA]'
                        : 'bg-[#121215] border-white/10 hover:border-[#C8A24A]/45 text-[#F6F2EA]/85'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`w-9 h-9 inline-flex items-center justify-center border ${
                          selected
                            ? 'bg-[#C8A24A] text-[#08080A] border-[#C8A24A]'
                            : 'bg-[#0A0A0C] text-[#E6CA7E] border-white/15'
                        }`}
                      >
                        <CategoryIcon category={svc.category} className="w-4 h-4" />
                      </span>
                      <span className="text-[10px] font-mono text-[#F6F2EA]/55 tabular-nums">
                        {svc.department} · ~{svc.slaTargetMins}m
                      </span>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-[#F6F2EA]">{svc.shortTitle}</p>
                      <p className="text-xs text-[#F6F2EA]/58 mt-0.5 leading-relaxed">
                        {svc.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Dispatch Form */}
            <form
              onSubmit={handleSubmitConcierge}
              className="lg:col-span-5 bg-[#121215] border border-[#C8A24A]/35 p-5 space-y-4"
            >
              <div className="border-b border-white/10 pb-3">
                <p className="text-[10px] uppercase tracking-[0.2em] text-[#E6CA7E]">
                  Instant Desk Dispatch · {activeCatalogItem.department}
                </p>
                <h2 className="font-serif text-2xl text-[#F6F2EA] mt-0.5">
                  {activeCatalogItem.category}
                </h2>
                <p className="text-xs text-[#F6F2EA]/58 mt-1">
                  Estimated response: <strong className="text-[#E6CA7E]">{activeCatalogItem.slaTargetMins} minutes</strong>
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] text-[#F6F2EA]/65">Quick Tap Presets</p>
                <div className="flex flex-wrap gap-2">
                  {activeCatalogItem.quickNotes.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRequestNote(preset)}
                      className={`px-3 py-2 text-xs border transition-colors min-h-[40px] ${
                        requestNote === preset
                          ? 'bg-[#C8A24A] text-[#08080A] border-[#C8A24A] font-semibold'
                          : 'bg-[#08080A] text-[#F6F2EA]/78 border-white/15 hover:border-[#C8A24A]/50'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="qr-concierge-note"
                  className="block text-[11px] text-[#F6F2EA]/65 mb-1.5"
                >
                  Details for Staff
                </label>
                <textarea
                  id="qr-concierge-note"
                  data-testid="qr-concierge-note-input"
                  rows={3}
                  placeholder={`Tell our ${activeCatalogItem.department.toLowerCase()} team what you need…`}
                  value={requestNote}
                  onChange={(e) => setRequestNote(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#08080A] border border-white/15 text-xs text-[#F6F2EA] focus:border-[#C8A24A] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] text-[#F6F2EA]/65">Priority Level</p>
                <div className="grid grid-cols-2 gap-2">
                  {(['Normal', 'Urgent'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      data-testid={`qr-priority-${lvl.toLowerCase()}`}
                      onClick={() => setRequestPriority(lvl)}
                      className={`min-h-[44px] text-xs border font-medium transition-colors ${
                        requestPriority === lvl
                          ? lvl === 'Urgent'
                            ? 'bg-amber-600 border-amber-400 text-white font-semibold'
                            : 'bg-[#C8A24A] border-[#C8A24A] text-[#08080A] font-semibold'
                          : 'bg-[#08080A] border-white/15 text-[#F6F2EA]/75'
                      }`}
                    >
                      {lvl === 'Urgent' ? 'Urgent (Immediate)' : 'Standard'}
                    </button>
                  ))}
                </div>
              </div>

              <motion.button
                type="submit"
                whileTap={BILLING_TAP_SPRING}
                data-testid="qr-submit-concierge-btn"
                className="w-full min-h-[48px] btn-luxury-gold text-xs font-semibold uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2"
              >
                <BellRing className="w-4 h-4" />
                Dispatch to {activeCatalogItem.department} Desk
              </motion.button>
            </form>

            {/* Multilingual AI Hotel Concierge Card */}
            <div
              data-testid="qr-ai-concierge-panel"
              className="lg:col-span-12 bg-[#121215] border border-[#C8A24A]/35 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2.5">
                  <Bot className="w-5 h-5 text-[#E6CA7E]" />
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.2em] text-[#E6CA7E]">
                      Instant 24/7 Multilingual Assistance
                    </p>
                    <h3 className="font-serif text-lg text-[#F6F2EA]">
                      Ask {state.propertyConfig.hotelName} AI Concierge
                    </h3>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {(['English', 'Hindi', 'Bengali'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setAiLanguage(lang)}
                      className={`px-3 py-1.5 text-[11px] border transition-colors ${
                        aiLanguage === lang
                          ? 'bg-[#C8A24A] text-[#08080A] border-[#C8A24A] font-semibold'
                          : 'bg-[#08080A] text-[#F6F2EA]/75 border-white/15 hover:border-[#C8A24A]/50'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleAskAiConcierge} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  data-testid="qr-ai-concierge-input"
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  placeholder={`Ask in ${aiLanguage}: checkout timing, airport cab, dining recommendations, Wi-Fi...`}
                  className="flex-1 px-3.5 py-2.5 bg-[#08080A] border border-white/15 text-xs text-[#F6F2EA] focus:border-[#C8A24A] focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid="qr-ai-concierge-submit"
                  disabled={aiLoading || !aiQuestion.trim()}
                  className="px-5 py-2.5 bg-[#C8A24A] text-[#08080A] text-xs font-semibold uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Ask Concierge
                </button>
              </form>

              {aiError && (
                <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 px-3 py-2">
                  {aiError}
                </p>
              )}

              {aiAnswer && (
                <div
                  data-testid="qr-ai-concierge-reply"
                  className="bg-[#0A0A0C] border border-[#C8A24A]/25 p-4 text-xs text-[#F6F2EA]/90 leading-relaxed whitespace-pre-wrap"
                >
                  {aiAnswer}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: LIVE STATUS TRACKER FOR THIS SUITE */}
        {activeTab === 'tracker' && (
          <div data-testid="qr-live-tracker" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Live Dining Orders */}
            <div className="bg-[#121215] border border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#E6CA7E]">
                    Restaurant POS &amp; KDS Sync
                  </p>
                  <h2 className="font-serif text-xl text-[#F6F2EA]">
                    In-Room Dining Orders ({roomKots.length})
                  </h2>
                </div>
                <UtensilsCrossed className="w-4 h-4 text-[#C8A24A]" />
              </div>

              {roomKots.length === 0 ? (
                <p className="text-xs text-[#F6F2EA]/55 py-6 text-center">
                  No dining orders placed for Suite {selectedRoomNumber} yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {roomKots.map((kot) => {
                    const stepIndex =
                      kot.settled || kot.status === 'served'
                        ? 3
                        : kot.status === 'ready'
                        ? 2
                        : kot.status === 'preparing'
                        ? 1
                        : 0;
                    const labels = ['Received', 'Preparing', 'Ready', 'Delivered'];
                    return (
                      <div
                        key={kot.id}
                        data-testid={`qr-tracker-kot-${kot.kotNumber}`}
                        className="bg-[#0A0A0C] border border-[#C8A24A]/25 p-4 space-y-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[#E6CA7E]">
                            {kot.kotNumber}
                          </span>
                          <span className="font-mono text-[#F6F2EA] tabular-nums">
                            {formatINR(kot.total)}
                          </span>
                        </div>
                        <p className="text-[#F6F2EA]/80">
                          {kot.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                        </p>
                        <div className="grid grid-cols-4 gap-1 pt-1">
                          {labels.map((lbl, idx) => (
                            <div key={lbl} className="space-y-1">
                              <div
                                className={`h-1.5 ${
                                  idx <= stepIndex ? 'bg-[#C8A24A]' : 'bg-white/10'
                                }`}
                              />
                              <p
                                className={`text-[10px] ${
                                  idx <= stepIndex ? 'text-[#E6CA7E] font-medium' : 'text-[#F6F2EA]/40'
                                }`}
                              >
                                {lbl}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Live Concierge & Housekeeping Requests */}
            <div className="bg-[#121215] border border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#E6CA7E]">
                    Housekeeping &amp; Engineering Sync
                  </p>
                  <h2 className="font-serif text-xl text-[#F6F2EA]">
                    Service Requests ({roomRequests.length})
                  </h2>
                </div>
                <BellRing className="w-4 h-4 text-[#C8A24A]" />
              </div>

              {roomRequests.length === 0 ? (
                <p className="text-xs text-[#F6F2EA]/55 py-6 text-center">
                  No housekeeping or concierge requests logged for Suite {selectedRoomNumber}.
                </p>
              ) : (
                <div className="space-y-3">
                  {roomRequests.map((req) => (
                    <div
                      key={req.id}
                      data-testid={`qr-tracker-req-${req.requestCode}`}
                      className="bg-[#0A0A0C] border border-white/12 p-4 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#E6CA7E]">
                          {req.requestCode} · {req.category}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            req.status === 'Completed'
                              ? 'text-emerald-400'
                              : req.status === 'In Progress' || req.status === 'Dispatched'
                              ? 'text-[#E6CA7E]'
                              : 'text-amber-300'
                          }`}
                        >
                          {req.status === 'Completed' && <CheckCircle2 className="w-3.5 h-3.5" />}
                          {req.status}
                        </span>
                      </div>
                      <p className="text-[#F6F2EA]/75">{req.notes}</p>
                      <p className="text-[11px] text-[#F6F2EA]/50">
                        {req.department} · Assigned to <strong className="text-[#F6F2EA]/80">{req.assignedTo}</strong> · {req.createdAtLabel}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Compact Mobile Tray Bar when dishes are added (keeps total bottom sticky <= 13.5% on 844px) */}
      {activeTab === 'dining' && totalCartItems > 0 && (
        <div
          data-testid="qr-mobile-tray-bar"
          className="md:hidden fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] inset-x-0 z-40 h-12 px-4 bg-[#141418]/95 backdrop-blur-xl border-t border-[#C8A24A]/45 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#F6F2EA]">
            <ShoppingBag className="w-4 h-4 text-[#E6CA7E]" />
            <span>
              {totalCartItems} {totalCartItems === 1 ? 'item' : 'items'}
            </span>
            <span className="text-white/30">·</span>
            <span className="text-[#E6CA7E] font-semibold">{formatINR(cartTotals.total)}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              document.getElementById('qr-dining-tray')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="px-3.5 py-1.5 bg-[#C8A24A] text-[#08080A] text-[11px] font-semibold uppercase tracking-[0.14em]"
          >
            Review Tray
          </button>
        </div>
      )}

      {/* Mobile Ergonomic Bottom Thumb Tab Bar */}
      <nav
        aria-label="Mobile Room Service Tabs"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 min-h-16 pt-1 pb-[env(safe-area-inset-bottom)] bg-[#0C0C0F]/95 backdrop-blur-xl border-t border-[#C8A24A]/25 grid grid-cols-3"
      >
        <button
          type="button"
          onClick={() => setActiveTab('dining')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] ${
            activeTab === 'dining' ? 'text-[#E6CA7E] font-semibold' : 'text-[#F6F2EA]/60'
          }`}
        >
          <UtensilsCrossed className="w-5 h-5" />
          <span>Dining{totalCartItems > 0 ? ` (${totalCartItems})` : ''}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('concierge')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] ${
            activeTab === 'concierge' ? 'text-[#E6CA7E] font-semibold' : 'text-[#F6F2EA]/60'
          }`}
        >
          <BellRing className="w-5 h-5" />
          <span>Concierge</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('tracker')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] tabular-nums ${
            activeTab === 'tracker' ? 'text-[#E6CA7E] font-semibold' : 'text-[#F6F2EA]/60'
          }`}
        >
          <Clock className="w-5 h-5" />
          <span>Status ({activeTrackerCount})</span>
        </button>
      </nav>
    </div>
  );
}
