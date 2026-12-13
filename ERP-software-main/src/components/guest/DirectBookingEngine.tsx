import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  QrCode,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import { MealPlan, RoomCategoryId } from '../../types/hotel';
import { useAurestaStore } from '../../store/useAurestaStore';
import { advanceBusinessDate, formatINR } from '../../utils/hotelLogic';
import {
  buildUpiPaymentUri,
  calculateDirectBookingQuote,
  DIRECT_PROMO_CODES,
} from '../../utils/enterpriseUpgradeEngine';
import { AurestaCrest } from '../AurestaLogo';
import { QrCodeSvg } from '../ui/QrCodeSvg';

interface DirectBookingEngineProps {
  onBackToErp: () => void;
}

export function DirectBookingEngine({ onBackToErp }: DirectBookingEngineProps) {
  const { state, createFrontDeskReservation } = useAurestaStore();
  const prop = state.propertyConfig;

  const [selectedCatId, setSelectedCatId] = useState<RoomCategoryId>(
    state.roomCategories[0]?.id ?? 'deluxe-king'
  );
  const [checkIn, setCheckIn] = useState(state.businessDate);
  const [nights, setNights] = useState(2);
  const [mealPlan, setMealPlan] = useState<MealPlan>('CP');
  const [promoInput, setPromoInput] = useState('DIRECT10');
  const [adults, setAdults] = useState(2);

  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [specialReq, setSpecialReq] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    bookingId: string;
    roomNumber: string;
    roomName: string;
    grandTotal: number;
    advancePaid: number;
  } | null>(null);

  const selectedCategory = useMemo(
    () => state.roomCategories.find((c) => c.id === selectedCatId) ?? state.roomCategories[0],
    [state.roomCategories, selectedCatId]
  );

  const ratePlan = useMemo(
    () => state.ratePlans.find((r) => r.categoryId === selectedCatId),
    [state.ratePlans, selectedCatId]
  );

  const availableRoomsForCat = useMemo(
    () =>
      state.rooms.filter(
        (r) => r.categoryId === selectedCatId && r.status === 'vacant_clean'
      ),
    [state.rooms, selectedCatId]
  );

  const quote = useMemo(
    () =>
      calculateDirectBookingQuote({
        category: selectedCategory,
        nights,
        mealPlan,
        ratePlan,
        promoCode: promoInput,
        roomGstThreshold: prop.roomGstThreshold,
      }),
    [selectedCategory, nights, mealPlan, ratePlan, promoInput, prop.roomGstThreshold]
  );

  const checkOut = useMemo(() => {
    let cur = checkIn;
    for (let i = 0; i < nights; i += 1) {
      cur = advanceBusinessDate(cur);
    }
    return cur;
  }, [checkIn, nights]);

  const upiAdvanceUri = useMemo(
    () =>
      buildUpiPaymentUri({
        upiId: prop.upiId,
        payeeName: prop.hotelName,
        amount: quote.requiredAdvance,
        note: `Direct Booking ${selectedCategory.name} (${nights}N)`,
        reference: `DIR-${Date.now().toString().slice(-6)}`,
      }),
    [prop.upiId, prop.hotelName, quote.requiredAdvance, selectedCategory.name, nights]
  );

  const handleConfirmDirectBooking = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!guestName.trim() || guestPhone.replace(/\D/g, '').length < 10) {
      setErrorMsg('Please enter your full name and a valid 10-digit mobile number.');
      return;
    }
    const targetRoom = availableRoomsForCat[0];
    if (!targetRoom) {
      setErrorMsg(
        `No ${selectedCategory?.name ?? 'selected category'} suites are currently vacant clean. Please select another room category or contact Front Desk.`
      );
      return;
    }

    const res = createFrontDeskReservation({
      mode: 'reservation',
      roomNumber: targetRoom.number,
      categoryId: targetRoom.categoryId,
      bookingSource: 'Hotel Website',
      mealPlan,
      checkIn,
      checkOut,
      adults,
      children: 0,
      customNightlyRate: Math.round(quote.taxableAmount / nights),
      advancePaid: quote.requiredAdvance,
      advanceMode: 'UPI',
      salutation: 'Mr.',
      guestName: guestName.trim(),
      phone: guestPhone.trim(),
      email: guestEmail.trim() || 'guest@directbooking.local',
      nationality: 'Indian',
      citizenType: 'indian',
      isoCountryCode: 'IND',
      idProofType: 'Aadhaar Card',
      idProofNumber: 'Pending Self-KYC',
      vipTier: 'Standard',
      specialRequests:
        [quote.promoApplied ? `Promo ${quote.promoApplied}` : '', specialReq.trim()]
          .filter(Boolean)
          .join(' · ') || undefined,
    });

    if (!res) {
      setErrorMsg('Unable to lock this room right now. Please select another category.');
      return;
    }
    setConfirmed({
      bookingId: res.bookingId,
      roomNumber: res.roomNumber,
      roomName: res.roomName,
      grandTotal: quote.grandTotal,
      advancePaid: quote.requiredAdvance,
    });
  };

  return (
    <div className="min-h-dvh overflow-x-clip bg-[#F4F4F5] text-[#09090B]" data-testid="direct-booking-engine">
      {/* White-Label Top Header */}
      <header className="bg-white border-b border-[#E4E4E7] sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <AurestaCrest
              monogram={prop.brandMonogram}
              className="w-7 h-7 shrink-0"
              monochrome
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#09090B] truncate">{prop.hotelName}</p>
              <p className="text-[11px] text-[#71717A] truncate">
                {prop.brandSubtitle} · Zero-Commission Direct Booking
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="direct-booking-back-erp-btn"
            onClick={onBackToErp}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#D4D4D8] bg-[#FAFAFA] text-xs font-medium text-[#09090B] hover:border-[#09090B] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Return to ERP Desk</span>
            <span className="sm:hidden">ERP Desk</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {confirmed ? (
          <div
            data-testid="direct-booking-confirmation"
            className="max-w-2xl mx-auto bg-white border border-emerald-300 rounded-md p-6 sm:p-8 space-y-4"
          >
            <div className="flex items-center gap-2.5 text-emerald-700">
              <CheckCircle2 className="w-6 h-6" />
              <h1 className="text-xl font-semibold text-[#09090B]">
                Direct Reservation Confirmed!
              </h1>
            </div>
            <p className="text-sm text-[#52525B]">
              Your booking at <strong className="text-[#09090B]">{prop.hotelName}</strong> is
              synced live to the Front Desk Room Rack with zero OTA commission.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded bg-[#FAFAFA] border border-[#E4E4E7] text-xs">
              <div>
                <p className="text-[#71717A]">Booking Ref</p>
                <p className="font-mono font-semibold text-[#09090B] mt-0.5">
                  {confirmed.bookingId}
                </p>
              </div>
              <div>
                <p className="text-[#71717A]">Assigned Room</p>
                <p className="font-mono font-semibold text-[#09090B] mt-0.5">
                  Room {confirmed.roomNumber}
                </p>
              </div>
              <div>
                <p className="text-[#71717A]">Grand Total</p>
                <p className="font-mono font-semibold text-[#09090B] mt-0.5 tabular-nums">
                  {formatINR(confirmed.grandTotal)}
                </p>
              </div>
              <div>
                <p className="text-[#71717A]">UPI Advance (30%)</p>
                <p className="font-mono font-semibold text-emerald-700 mt-0.5 tabular-nums">
                  {formatINR(confirmed.advancePaid)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={onBackToErp}
                className="px-4 py-2 rounded bg-[#09090B] text-white text-xs font-medium hover:bg-[#27272A]"
              >
                Inspect Live Reservation in Front Office PMS
              </button>
              <button
                type="button"
                onClick={() => setConfirmed(null)}
                className="px-4 py-2 rounded border border-[#D4D4D8] bg-white text-xs font-medium text-[#09090B]"
              >
                Book Another Room
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Room Selection & Guest Details */}
            <form onSubmit={handleConfirmDirectBooking} className="lg:col-span-7 space-y-5">
              <section className="bg-white border border-[#E4E4E7] rounded-md p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
                  <h1 className="text-base font-semibold text-[#09090B] flex items-center gap-2">
                    <CalendarDays className="w-4 h-4" />
                    1. Choose Stay Dates &amp; Suite
                  </h1>
                  <span className="font-mono text-[11px] text-emerald-700">
                    Best Direct Rate Guaranteed
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <label className="block space-y-1">
                    <span className="text-[#52525B]">Check-In Date</span>
                    <input
                      type="date"
                      value={checkIn}
                      onChange={(e) => setCheckIn(e.target.value)}
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#52525B]">Nights</span>
                    <input
                      type="number"
                      min={1}
                      max={14}
                      value={nights}
                      onChange={(e) => setNights(Math.max(1, Math.min(14, Number(e.target.value) || 1)))}
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#52525B]">Meal Plan</span>
                    <select
                      value={mealPlan}
                      onChange={(e) => setMealPlan(e.target.value as MealPlan)}
                      className="w-full px-2.5 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    >
                      <option value="EP">EP (Room Only)</option>
                      <option value="CP">CP (With Breakfast)</option>
                      <option value="MAP">MAP (Breakfast + Dinner)</option>
                      <option value="AP">AP (All Meals)</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {state.roomCategories.map((cat) => {
                    const vacantCount = state.rooms.filter(
                      (r) => r.categoryId === cat.id && r.status === 'vacant_clean'
                    ).length;
                    const active = selectedCatId === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCatId(cat.id)}
                        className={`p-3.5 rounded border text-left transition-colors ${
                          active
                            ? 'bg-[#09090B] text-white border-[#09090B]'
                            : 'bg-[#FAFAFA] text-[#09090B] border-[#E4E4E7] hover:border-[#09090B]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">{cat.name}</span>
                          <span className="font-mono text-xs tabular-nums">
                            {formatINR(cat.tariff)}/N
                          </span>
                        </div>
                        <p
                          className={`text-[11px] mt-1 ${
                            active ? 'text-zinc-300' : 'text-[#71717A]'
                          }`}
                        >
                          {cat.bedType} · {vacantCount} available now
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="bg-white border border-[#E4E4E7] rounded-md p-5 space-y-4">
                <h2 className="text-base font-semibold text-[#09090B] border-b border-[#E4E4E7] pb-3">
                  2. Guest &amp; Promo Details
                </h2>

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded bg-rose-50 border border-rose-200 text-xs text-rose-800"
                  >
                    {errorMsg}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="block space-y-1">
                    <span className="text-[#52525B]">Full Guest Name *</span>
                    <input
                      type="text"
                      required
                      data-testid="direct-booking-name"
                      placeholder="e.g. Rohan Sen"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#52525B]">Mobile / WhatsApp *</span>
                    <input
                      type="tel"
                      required
                      data-testid="direct-booking-phone"
                      placeholder="+91 98300 11223"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#52525B]">Email Address</span>
                    <input
                      type="email"
                      placeholder="rohan@example.com"
                      value={guestEmail}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#52525B] flex items-center gap-1">
                      <Tag className="w-3 h-3" />
                      Promo Code (DIRECT10, WELCOME15, LONGSTAY20)
                    </span>
                    <input
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono uppercase"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#52525B]">Adults</span>
                    <input
                      type="number"
                      min={1}
                      max={4}
                      value={adults}
                      onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA] font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[#52525B]">Special Requests</span>
                    <input
                      type="text"
                      placeholder="Airport pickup, early check-in..."
                      value={specialReq}
                      onChange={(e) => setSpecialReq(e.target.value)}
                      className="w-full px-3 py-2 rounded border border-[#D4D4D8] bg-[#FAFAFA]"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  data-testid="direct-booking-submit-btn"
                  className="w-full py-2.5 rounded bg-[#09090B] text-white text-xs font-semibold hover:bg-[#27272A] transition-colors"
                >
                  Confirm Direct Reservation · Lock Room ({formatINR(quote.grandTotal)})
                </button>
              </section>
            </form>

            {/* Right: Live Price Breakdown & Dynamic UPI Advance QR */}
            <aside className="lg:col-span-5 space-y-5">
              <div className="bg-white border border-[#D4D4D8] rounded-md p-5 space-y-4">
                <div className="border-b border-[#E4E4E7] pb-3">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                    Live Tariff &amp; Indian GST Summary
                  </p>
                  <h2 className="text-base font-semibold text-[#09090B] mt-0.5">
                    {selectedCategory.name}
                  </h2>
                  <p className="text-xs text-[#52525B] font-mono mt-0.5">
                    {checkIn} → {checkOut} ({nights}N · {mealPlan})
                  </p>
                </div>

                <div className="space-y-2 text-xs tabular-nums">
                  <div className="flex justify-between text-[#52525B]">
                    <span>
                      Room + Meal ({nights}N ×{' '}
                      {formatINR(quote.nightlyRoomRate + quote.mealSupplementPerNight)})
                    </span>
                    <span className="font-mono text-[#09090B]">
                      {formatINR(quote.grossSubtotal)}
                    </span>
                  </div>
                  {quote.promoApplied && (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span className="flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        Promo {quote.promoApplied} (
                        {DIRECT_PROMO_CODES[quote.promoApplied]?.discountPct}% Off)
                      </span>
                      <span className="font-mono">-{formatINR(quote.promoDiscount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#52525B]">
                    <span>Taxable Value</span>
                    <span className="font-mono text-[#09090B]">
                      {formatINR(quote.taxableAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#52525B]">
                    <span>
                      GST ({quote.gstRatePct}% · CGST {formatINR(quote.cgst)} + SGST{' '}
                      {formatINR(quote.sgst)})
                    </span>
                    <span className="font-mono text-[#09090B]">{formatINR(quote.totalGst)}</span>
                  </div>
                  <div className="border-t border-[#E4E4E7] pt-2.5 flex justify-between text-sm font-semibold text-[#09090B]">
                    <span>Grand Total</span>
                    <span className="font-mono">{formatINR(quote.grandTotal)}</span>
                  </div>
                </div>

                <div className="p-4 rounded border border-[#E4E4E7] bg-[#FAFAFA] flex flex-col items-center space-y-2">
                  <p className="text-[11px] font-medium text-[#09090B] flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5" />
                    Instant 30% Advance UPI QR ({formatINR(quote.requiredAdvance)})
                  </p>
                  <QrCodeSvg value={upiAdvanceUri} size={136} label="Direct Booking UPI QR" />
                  <p className="font-mono text-[10px] text-[#71717A]">{prop.upiId}</p>
                </div>

                <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  Synced directly with {prop.hotelName} PMS · GSTIN {prop.gstin}
                </p>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
