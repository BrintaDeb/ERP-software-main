import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  CalendarPlus,
  CreditCard,
  Download,
  Gift,
  KeyRound,
  MessageCircle,
  PhoneCall,
  Printer,
  RefreshCw,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { useAurestaStore } from '../../store/useAurestaStore';
import { useSecurityStore } from '../../store/useSecurityStore';
import { formatINR } from '../../utils/hotelLogic';
import { computeGuestLoyaltyStatus } from '../../utils/staffIdAuthEngine';
import { LockableFeatureKey } from '../../utils/featurePaywallEngine';
import {
  buildGatewayCheckoutSummary,
  GatewayCheckoutSummary,
} from '../../utils/paymentGatewayEngine';
import {
  buildEscPosReceiptBytes,
  buildRfidKeyCardPayload,
  computeMrzCheckDigit,
  formatEscPosHexPreview,
  isSafeLocalPrinterHost,
  ParsedPassportMrz,
  parsePassportMrzLines,
} from '../../utils/hardwareBridgeEngine';

export interface CrsBranchSummary {
  id: string;
  businessName: string;
  city: string;
  licenseKey: string;
  roomKeys: number;
  banquetHalls: number;
  occupancyPct: number;
  adrInr: number;
  monthlyRevenueInr: number;
  status: string;
}

export interface CrsBookingRecord {
  id: string;
  crsRef: string;
  targetHotelId: string;
  targetHotelName: string;
  targetCity: string;
  bookingType: 'Room Stay' | 'Banquet Event';
  guestName: string;
  guestPhone: string;
  checkInDate: string;
  nightsOrGuests: number;
  estimatedAmountInr: number;
  status: 'Confirmed' | 'Hold';
  createdAt: string;
}

export interface PaymentOrderRecord {
  orderId: string;
  hotelId: string;
  gateway: 'Razorpay' | 'Cashfree' | 'Stripe';
  purpose: 'room_advance' | 'banquet_milestone' | 'module_unlock' | 'pos_bill' | 'saas_renewal';
  featureKey?: LockableFeatureKey;
  billingCycle?: 'monthly' | 'one_time';
  referenceLabel: string;
  customerName: string;
  customerPhone?: string;
  amountInr: number;
  status: 'created' | 'paid' | 'refunded';
  paymentLinkUrl: string;
  paymentId?: string;
  verificationToken?: string;
  reconciledToFolio: boolean;
  createdAt: string;
  paidAt?: string;
  checkout?: GatewayCheckoutSummary;
}

interface RfidCardRecord {
  uid: string;
  roomNumber: string;
  cardType: 'Guest Key' | 'Master Key' | 'Housekeeping Pass';
  guestName: string;
  validUntil: string;
  status: 'Active' | 'Revoked';
  sectorHexBlock?: string;
  checksumHex?: string;
}

interface EpabxEventRecord {
  id: string;
  roomNumber: string;
  kind: 'Wake-Up Call' | 'STD/ISD Call Charge';
  detail: string;
  amountInr: number;
  timestamp: string;
  postedToFolio: boolean;
}

const DEMO_CRS_BRANCHES: CrsBranchSummary[] = [
  {
    id: 'demo-b-1',
    businessName: 'Grand Heritage Palace',
    city: 'Agartala',
    licenseKey: 'ERP-LIC-2026-101',
    roomKeys: 48,
    banquetHalls: 3,
    occupancyPct: 78,
    adrInr: 7200,
    monthlyRevenueInr: 6840000,
    status: 'Active',
  },
  {
    id: 'demo-b-2',
    businessName: 'Royal Orchid Resort & Spa',
    city: 'Guwahati',
    licenseKey: 'ERP-LIC-2026-102',
    roomKeys: 36,
    banquetHalls: 2,
    occupancyPct: 72,
    adrInr: 6450,
    monthlyRevenueInr: 4920000,
    status: 'Active',
  },
  {
    id: 'demo-b-3',
    businessName: 'Emerald Crown Convention',
    city: 'Kolkata',
    licenseKey: 'ERP-LIC-2026-103',
    roomKeys: 64,
    banquetHalls: 4,
    occupancyPct: 81,
    adrInr: 8100,
    monthlyRevenueInr: 9150000,
    status: 'Active',
  },
];

const DEMO_CRS_BOOKINGS: CrsBookingRecord[] = [
  {
    id: 'crs-demo-1',
    crsRef: 'CRS-2026-841',
    targetHotelId: 'demo-b-2',
    targetHotelName: 'Royal Orchid Resort & Spa',
    targetCity: 'Guwahati',
    bookingType: 'Room Stay',
    guestName: 'Siddharth Sengupta',
    guestPhone: '+91 98300 44120',
    checkInDate: '2026-12-14',
    nightsOrGuests: 3,
    estimatedAmountInr: 19350,
    status: 'Confirmed',
    createdAt: 'Today 10:15 AM',
  },
];

/** Multi-Property Chain Dashboard & Cross-Property CRS Panel. */
export function ChainCrsPanel({
  demoMode = false,
  onNotify,
}: {
  demoMode?: boolean;
  onNotify: (msg: string) => void;
}) {
  const { state } = useAurestaStore();
  const { session, getAuthHeaders } = useSecurityStore();

  const [crsBranches, setCrsBranches] = useState<CrsBranchSummary[]>(() =>
    demoMode ? DEMO_CRS_BRANCHES : []
  );
  const [crsBookings, setCrsBookings] = useState<CrsBookingRecord[]>(() =>
    demoMode ? DEMO_CRS_BOOKINGS : []
  );
  const [crsLoading, setCrsLoading] = useState(false);
  const [crsTargetHotelId, setCrsTargetHotelId] = useState(() =>
    demoMode ? DEMO_CRS_BRANCHES[0].id : 'saas-t-101'
  );
  const [crsGuestName, setCrsGuestName] = useState('');
  const [crsGuestPhone, setCrsGuestPhone] = useState('');
  const [crsCategory, setCrsCategory] = useState('Executive Club Suite');
  const [crsNights, setCrsNights] = useState('2');
  const [crsRate, setCrsRate] = useState('6800');

  const loadCrs = useCallback(async () => {
    if (demoMode || !session?.hotelToken) return;
    setCrsLoading(true);
    try {
      const resp = await fetch('/api/crs/bookings', {
        headers: getAuthHeaders(),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        branches?: CrsBranchSummary[];
        bookings?: CrsBookingRecord[];
      };
      if (Array.isArray(data.branches)) {
        setCrsBranches(data.branches);
        if (data.branches.length > 0 && !data.branches.some((b) => b.id === crsTargetHotelId)) {
          setCrsTargetHotelId(data.branches[0].id);
        }
      }
      if (Array.isArray(data.bookings)) setCrsBookings(data.bookings);
    } finally {
      setCrsLoading(false);
    }
  }, [demoMode, crsTargetHotelId, session?.hotelToken, getAuthHeaders]);

  useEffect(() => {
    void loadCrs();
  }, [loadCrs]);

  const chainTotals = useMemo(() => {
    const totalKeys = crsBranches.reduce((s, b) => s + b.roomKeys, 0);
    const avgOcc = crsBranches.length
      ? Math.round(crsBranches.reduce((s, b) => s + b.occupancyPct, 0) / crsBranches.length)
      : 0;
    const totalMonthlyRev = crsBranches.reduce((s, b) => s + b.monthlyRevenueInr, 0);
    return { totalKeys, avgOcc, totalMonthlyRev };
  }, [crsBranches]);

  const handleCreateCrsBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!crsGuestName.trim()) return;
    const nights = Math.max(1, Number(crsNights) || 1);
    const estimatedAmountInr = nights * Math.max(1500, Number(crsRate) || 6500);

    if (demoMode) {
      const target = crsBranches.find((b) => b.id === crsTargetHotelId) ?? crsBranches[0];
      const created: CrsBookingRecord = {
        id: `crs-demo-${Date.now()}`,
        crsRef: `CRS-2026-${Math.floor(850 + Math.random() * 140)}`,
        targetHotelId: target.id,
        targetHotelName: target.businessName,
        targetCity: target.city,
        bookingType: 'Room Stay',
        guestName: crsGuestName.trim(),
        guestPhone: crsGuestPhone.trim() || '+91 98300 11223',
        checkInDate: state.businessDate,
        nightsOrGuests: nights,
        estimatedAmountInr,
        status: 'Confirmed',
        createdAt: 'Demo Booking',
      };
      setCrsBookings((prev) => [created, ...prev]);
      setCrsGuestName('');
      setCrsGuestPhone('');
      onNotify(`Sample CRS booking ${created.crsRef} added to preview (${target.businessName}).`);
      return;
    }

    const resp = await fetch('/api/crs/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({
        targetHotelId: crsTargetHotelId,
        bookingType: 'Room Stay',
        guestName: crsGuestName.trim(),
        guestPhone: crsGuestPhone.trim() || '+91 98300 11223',
        checkInDate: state.businessDate,
        nightsOrGuests: nights,
        estimatedAmountInr,
      }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { booking: CrsBookingRecord };
      setCrsGuestName('');
      setCrsGuestPhone('');
      onNotify(`Cross-property CRS booking ${data.booking.crsRef} confirmed for ${data.booking.targetHotelName}.`);
      await loadCrs();
    }
  };

  return (
    <div data-testid="upgrade-chain-crs-panel" className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
            Active Chain Branches
          </p>
          <p className="text-2xl font-mono font-bold text-[#09090B] mt-1 tabular-nums">
            {crsBranches.length}
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
            Consolidated Room Keys
          </p>
          <p className="text-2xl font-mono font-bold text-[#09090B] mt-1 tabular-nums">
            {chainTotals.totalKeys}
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
            Group Avg Occupancy
          </p>
          <p className="text-2xl font-mono font-bold text-emerald-700 mt-1 tabular-nums">
            {chainTotals.avgOcc}%
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] p-4">
          <p className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
            Chain Monthly Run-Rate
          </p>
          <p className="text-2xl font-mono font-bold text-[#09090B] mt-1 tabular-nums">
            {formatINR(chainTotals.totalMonthlyRev)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 bg-white border border-[#E4E4E7] overflow-x-auto">
          <div className="px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between">
            <p className="text-xs font-semibold text-[#09090B]">
              Consolidated Multi-Property Performance
            </p>
            <button
              type="button"
              onClick={() => void loadCrs()}
              className="inline-flex items-center gap-1 text-[11px] text-[#52525B] hover:text-[#09090B]"
            >
              <RefreshCw className={`w-3 h-3 ${crsLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[10px] font-mono uppercase text-[#71717A]">
              <tr>
                <th className="px-4 py-2.5">Property &amp; City</th>
                <th className="px-3 py-2.5">Keys / Halls</th>
                <th className="px-3 py-2.5">Occ %</th>
                <th className="px-4 py-2.5 text-right">Monthly Rev</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7]">
              {crsBranches.map((b) => (
                <tr key={b.id} className="hover:bg-[#FAFAFA]">
                  <td className="px-4 py-2.5">
                    <p className="font-semibold text-[#09090B]">{b.businessName}</p>
                    <p className="font-mono text-[10px] text-[#71717A]">
                      {b.licenseKey} · {b.city}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">
                    {b.roomKeys} keys · {b.banquetHalls} halls
                  </td>
                  <td className="px-3 py-2.5 font-mono font-semibold text-emerald-700">
                    {b.occupancyPct}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                    {formatINR(b.monthlyRevenueInr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form
          onSubmit={handleCreateCrsBooking}
          className="lg:col-span-5 bg-white border border-[#E4E4E7] p-4 space-y-3 text-xs"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#09090B] flex items-center gap-1.5">
            <CalendarPlus className="w-3.5 h-3.5" />
            Central Reservation System (Book Any Branch)
          </p>
          <select
            value={crsTargetHotelId}
            onChange={(e) => setCrsTargetHotelId(e.target.value)}
            className="w-full px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8]"
          >
            {crsBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.businessName} ({b.city})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              data-testid="crs-guest-name-input"
              placeholder="Guest Full Name *"
              value={crsGuestName}
              onChange={(e) => setCrsGuestName(e.target.value)}
              className="px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8]"
            />
            <input
              type="text"
              placeholder="Phone (+91...)"
              value={crsGuestPhone}
              onChange={(e) => setCrsGuestPhone(e.target.value)}
              className="px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={crsCategory}
              onChange={(e) => setCrsCategory(e.target.value)}
              placeholder="Category"
              className="px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8]"
            />
            <input
              type="number"
              min={1}
              value={crsNights}
              onChange={(e) => setCrsNights(e.target.value)}
              placeholder="Nights"
              className="px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] font-mono"
            />
            <input
              type="number"
              min={1500}
              value={crsRate}
              onChange={(e) => setCrsRate(e.target.value)}
              placeholder="Rate/nt"
              className="px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] font-mono"
            />
          </div>
          <button
            type="submit"
            data-testid="crs-create-booking-btn"
            className="w-full py-2 bg-[#09090B] text-white font-semibold uppercase tracking-wider text-[11px] hover:bg-[#27272A]"
          >
            Confirm Cross-Branch CRS Booking
          </button>

          <div className="pt-2 border-t border-[#E4E4E7] space-y-1.5 max-h-40 overflow-y-auto">
            {crsBookings.slice(0, 4).map((bk) => (
              <div key={bk.id} className="p-2 bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-[#09090B] truncate">
                    {bk.crsRef} · {bk.guestName}
                  </p>
                  <p className="text-[10px] text-[#71717A] truncate">
                    {bk.targetHotelName} · {bk.nightsOrGuests} {bk.bookingType === 'Banquet Event' ? 'pax' : 'n'}
                  </p>
                </div>
                <span className="font-mono font-semibold text-emerald-800 shrink-0">
                  {formatINR(bk.estimatedAmountInr)}
                </span>
              </div>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}

const DEMO_PAYMENT_ORDERS: PaymentOrderRecord[] = [
  {
    orderId: 'ord_raz_demo_104',
    hotelId: 'saas-t-101',
    gateway: 'Razorpay',
    purpose: 'room_advance',
    referenceLabel: 'Room 101 · Arnab Dutta',
    customerName: 'Arnab Dutta',
    amountInr: 8500,
    status: 'paid',
    paymentLinkUrl: 'https://pay.hotelos.app/ord_raz_demo_104',
    paymentId: 'pay_raz_demo81f3',
    reconciledToFolio: true,
    createdAt: '2026-12-12T10:20:00Z',
  },
  {
    orderId: 'ord_cas_demo_105',
    hotelId: 'saas-t-101',
    gateway: 'Cashfree',
    purpose: 'banquet_milestone',
    referenceLabel: 'Banquet Milestone · Chatterjee Wedding',
    customerName: 'Ramesh Chatterjee',
    amountInr: 45000,
    status: 'created',
    paymentLinkUrl: 'https://pay.hotelos.app/ord_cas_demo_105',
    reconciledToFolio: false,
    createdAt: '2026-12-12T11:05:00Z',
  },
];

/** Payment Gateway & Folio Auto-Reconciliation Panel. */
export function PaymentGatewayPanel({
  demoMode = false,
  onNotify,
}: {
  demoMode?: boolean;
  onNotify: (msg: string) => void;
}) {
  const { state, recordRoomAdvance } = useAurestaStore();
  const { activeHotel, session, getAuthHeaders } = useSecurityStore();
  const hotelId = activeHotel?.id || state.propertyConfig.propertyId || 'saas-t-101';
  const paymentNoncesRef = useRef<Record<string, string>>({});

  const [paymentOrders, setPaymentOrders] = useState<PaymentOrderRecord[]>(() =>
    demoMode ? DEMO_PAYMENT_ORDERS : []
  );
  const [pgGateway, setPgGateway] = useState<'Razorpay' | 'Cashfree' | 'Stripe'>('Razorpay');
  const [pgPurpose, setPgPurpose] = useState<'room_advance' | 'banquet_milestone'>('room_advance');
  const [pgRefRoom, setPgRefRoom] = useState(
    () => state.rooms.find((r) => r.status === 'occupied')?.number || '101'
  );
  const [pgPayerName, setPgPayerName] = useState('');
  const [pgAmount, setPgAmount] = useState('8500');
  const [pgBusy, setPgBusy] = useState(false);
  const [latestCheckout, setLatestCheckout] = useState<GatewayCheckoutSummary | null>(null);

  const loadPayments = useCallback(async () => {
    if (demoMode || !session?.hotelToken) return;
    try {
      const resp = await fetch(`/api/payments/orders?hotelId=${encodeURIComponent(hotelId)}`, {
        headers: getAuthHeaders(),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as { orders?: PaymentOrderRecord[] };
      if (Array.isArray(data.orders)) setPaymentOrders(data.orders);
    } catch {
      // ignore offline
    }
  }, [demoMode, hotelId, session?.hotelToken, getAuthHeaders]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const handleCreatePaymentOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const room = state.rooms.find((r) => r.number === pgRefRoom);
    const payer = pgPayerName.trim() || room?.currentGuest?.guestName || 'Walk-In Guest';
    const amt = Math.max(100, Number(pgAmount) || 1000);

    if (demoMode) {
      const ord: PaymentOrderRecord = {
        orderId: `ord_${pgGateway.toLowerCase().slice(0, 3)}_demo_${Math.floor(200 + Math.random() * 799)}`,
        hotelId,
        gateway: pgGateway,
        purpose: pgPurpose,
        referenceLabel:
          pgPurpose === 'room_advance' ? `Room ${pgRefRoom} · ${payer}` : `Banquet Milestone · ${payer}`,
        customerName: payer,
        amountInr: amt,
        status: 'created',
        paymentLinkUrl: `https://pay.hotelos.app/demo`,
        reconciledToFolio: false,
        createdAt: new Date().toISOString(),
      };
      setPaymentOrders((prev) => [ord, ...prev]);
      setPgPayerName('');
      onNotify(`Sample ${pgGateway} link ${ord.orderId} (${formatINR(amt)}) created in preview.`);
      return;
    }

    setPgBusy(true);
    try {
      const resp = await fetch('/api/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          hotelId,
          gateway: pgGateway,
          purpose: pgPurpose,
          referenceLabel:
            pgPurpose === 'room_advance' ? `Room ${pgRefRoom} · ${payer}` : `Banquet Milestone · ${payer}`,
          customerName: payer,
          customerPhone: room?.currentGuest?.phone || '+91 98300 00000',
          amountInr: amt,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          order: PaymentOrderRecord;
          checkout?: GatewayCheckoutSummary;
        };
        if (data.order.verificationToken) {
          paymentNoncesRef.current[data.order.orderId] = data.order.verificationToken;
        }
        setLatestCheckout(
          data.checkout ||
            buildGatewayCheckoutSummary({
              orderId: data.order.orderId,
              gateway: pgGateway,
              amountInr: data.order.amountInr,
              payeeName: state.propertyConfig.hotelName,
              note: data.order.referenceLabel,
            })
        );
        onNotify(`Created ${pgGateway} payment link ${data.order.orderId} (${formatINR(data.order.amountInr)}).`);
        setPgPayerName('');
        await loadPayments();
      }
    } finally {
      setPgBusy(false);
    }
  };

  const handleVerifyReconcile = async (order: PaymentOrderRecord) => {
    if (demoMode) {
      setPaymentOrders((prev) =>
        prev.map((o) =>
          o.orderId === order.orderId ? { ...o, status: 'paid', reconciledToFolio: true } : o
        )
      );
      onNotify(`Sample payment ${order.orderId} reconciled (${formatINR(order.amountInr)}) in demo.`);
      return;
    }
    const resp = await fetch('/api/payments/verify-reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({
        orderId: order.orderId,
        verificationToken: paymentNoncesRef.current[order.orderId] || '',
      }),
    });
    if (resp.ok) {
      if (order.purpose === 'room_advance' && order.referenceLabel.startsWith('Room ')) {
        const rm = order.referenceLabel.split(' ')[1]?.trim();
        if (rm) recordRoomAdvance(rm, order.amountInr, 'UPI');
      }
      onNotify(`Payment ${order.orderId} verified & auto-reconciled (${formatINR(order.amountInr)}) to ledger.`);
      await loadPayments();
    }
  };

  const handleWebhookVerify = async (order: PaymentOrderRecord) => {
    if (demoMode) {
      setPaymentOrders((prev) =>
        prev.map((o) =>
          o.orderId === order.orderId ? { ...o, status: 'paid', reconciledToFolio: true } : o
        )
      );
      onNotify(`HMAC-SHA256 webhook verified for ${order.orderId} (${order.gateway}) in demo.`);
      return;
    }
    try {
      const signResp = await fetch('/api/payments/sandbox-sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          gateway: order.gateway,
          orderId: order.orderId,
          amountInr: order.amountInr,
        }),
      });
      if (!signResp.ok) {
        onNotify('Unable to generate HMAC webhook signature.');
        return;
      }
      const signed = (await signResp.json()) as {
        payload: string;
        signatureHeader: string;
        signature: string;
      };
      const hookResp = await fetch(`/api/payments/webhook/${order.gateway.toLowerCase()}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [signed.signatureHeader]: signed.signature,
        },
        body: signed.payload,
      });
      if (hookResp.ok) {
        if (order.purpose === 'room_advance' && order.referenceLabel.startsWith('Room ')) {
          const rm = order.referenceLabel.split(' ')[1]?.trim();
          if (rm) recordRoomAdvance(rm, order.amountInr, 'UPI');
        }
        onNotify(`HMAC-SHA256 webhook verified & ledger settled for ${order.orderId} (${order.gateway}).`);
        await loadPayments();
      } else {
        const err = (await hookResp.json().catch(() => ({}))) as { error?: string };
        onNotify(err.error || 'Webhook HMAC verification failed.');
      }
    } catch {
      onNotify('Webhook verification request could not reach backend.');
    }
  };

  const handleRefundOrder = async (order: PaymentOrderRecord) => {
    if (demoMode) {
      setPaymentOrders((prev) =>
        prev.map((o) => (o.orderId === order.orderId ? { ...o, status: 'refunded' } : o))
      );
      onNotify(`Sample refund recorded for ${order.orderId}.`);
      return;
    }
    const resp = await fetch('/api/payments/refund', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ orderId: order.orderId }),
    });
    if (resp.ok) {
      onNotify(`Refund issued via ${order.gateway} for ${order.orderId} (${formatINR(order.amountInr)}).`);
      await loadPayments();
    }
  };

  return (
    <div data-testid="upgrade-payment-gateway-panel" className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start text-xs">
      <form
        onSubmit={handleCreatePaymentOrder}
        className="lg:col-span-5 bg-white border border-[#E4E4E7] p-4 space-y-3"
      >
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#09090B] flex items-center gap-1.5">
          <CreditCard className="w-3.5 h-3.5" />
          Create Payment Link (Razorpay / Cashfree / Stripe)
        </p>
        <div className="grid grid-cols-3 gap-1.5">
          {(['Razorpay', 'Cashfree', 'Stripe'] as const).map((gw) => (
            <button
              key={gw}
              type="button"
              onClick={() => setPgGateway(gw)}
              className={`py-1.5 border font-medium ${
                pgGateway === gw
                  ? 'bg-[#09090B] text-white border-[#09090B]'
                  : 'bg-[#FAFAFA] text-[#52525B] border-[#D4D4D8]'
              }`}
            >
              {gw}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <select
            value={pgPurpose}
            onChange={(e) => setPgPurpose(e.target.value as 'room_advance' | 'banquet_milestone')}
            className="px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8]"
          >
            <option value="room_advance">Room Folio Advance</option>
            <option value="banquet_milestone">Banquet Milestone</option>
          </select>
          <select
            value={pgRefRoom}
            onChange={(e) => setPgRefRoom(e.target.value)}
            className="px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8]"
          >
            {state.rooms.slice(0, 12).map((r) => (
              <option key={r.number} value={r.number}>
                Room {r.number} ({r.currentGuest?.guestName || r.status})
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <input
            type="text"
            placeholder="Payer Name (optional)"
            value={pgPayerName}
            onChange={(e) => setPgPayerName(e.target.value)}
            className="px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8]"
          />
          <input
            type="number"
            min={100}
            required
            data-testid="pg-amount-input"
            value={pgAmount}
            onChange={(e) => setPgAmount(e.target.value)}
            placeholder="Amount (₹)"
            className="px-2.5 py-2 bg-[#FAFAFA] border border-[#D4D4D8] font-mono"
          />
        </div>
        <button
          type="submit"
          data-testid="pg-create-link-btn"
          disabled={pgBusy}
          className="w-full py-2.5 bg-[#09090B] text-white font-semibold uppercase tracking-wider text-[11px] hover:bg-[#27272A]"
        >
          {pgBusy ? 'Generating Order…' : `Generate ${pgGateway} Payment Link`}
        </button>
      </form>

      <div className="lg:col-span-7 bg-white border border-[#E4E4E7] overflow-x-auto">
        <div className="px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between">
          <p className="font-semibold text-[#09090B]">
            Live Gateway Orders &amp; Folio Auto-Reconciliation ({paymentOrders.length})
          </p>
          <button
            type="button"
            onClick={() => void loadPayments()}
            className="text-[11px] text-[#52525B] hover:text-[#09090B] inline-flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" />
            Sync
          </button>
        </div>
        <div className="divide-y divide-[#E4E4E7] max-h-80 overflow-y-auto">
          {paymentOrders.length === 0 ? (
            <p className="p-6 text-center text-[#71717A]">
              No payment orders yet. Generate a payment link on the left to test instant folio auto-reconciliation.
            </p>
          ) : (
            paymentOrders.map((ord) => (
              <div key={ord.orderId} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#09090B]">{ord.orderId}</span>
                    <span className="px-1.5 py-0.5 bg-[#F4F4F5] border border-[#E4E4E7] font-mono text-[10px]">
                      {ord.gateway}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        ord.status === 'paid'
                          ? 'bg-emerald-50 border border-emerald-300 text-emerald-800'
                          : ord.status === 'refunded'
                            ? 'bg-rose-50 border border-rose-300 text-rose-800'
                            : 'bg-amber-50 border border-amber-300 text-amber-900'
                      }`}
                    >
                      {ord.status === 'paid' ? 'Paid & Reconciled' : ord.status}
                    </span>
                  </div>
                  <p className="text-[#52525B]">
                    {ord.customerName} · {ord.referenceLabel} ·{' '}
                    <strong className="font-mono text-[#09090B]">{formatINR(ord.amountInr)}</strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {ord.status === 'created' && (
                    <>
                      <button
                        type="button"
                        data-testid={`pg-webhook-${ord.orderId}`}
                        onClick={() => void handleWebhookVerify(ord)}
                        className="px-2.5 py-1.5 border border-[#09090B] text-[#09090B] hover:bg-[#F4F4F5] text-[10px] font-semibold uppercase inline-flex items-center gap-1"
                      >
                        <ShieldCheck className="w-3 h-3 text-emerald-700" />
                        HMAC Webhook
                      </button>
                      <button
                        type="button"
                        data-testid={`pg-reconcile-${ord.orderId}`}
                        onClick={() => void handleVerifyReconcile(ord)}
                        className="px-2.5 py-1.5 bg-emerald-700 text-white text-[10px] font-semibold uppercase"
                      >
                        Verify &amp; Post to Folio
                      </button>
                    </>
                  )}
                  {ord.status === 'paid' && (
                    <button
                      type="button"
                      onClick={() => void handleRefundOrder(ord)}
                      className="px-2.5 py-1.5 border border-rose-300 text-rose-800 hover:bg-rose-50 text-[10px] font-semibold uppercase inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Refund
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
          {latestCheckout && (
            <div
              data-testid="pg-upi-intent-box"
              className="mt-2 p-2.5 bg-[#FAFAFA] border border-emerald-200 rounded text-[10px] space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-800">
                  Live UPI Intent URI ({latestCheckout.gateway})
                </span>
                <span className="font-mono text-[#52525B]">{latestCheckout.webhookEndpoint}</span>
              </div>
              <p className="font-mono text-[#09090B] break-all select-all">
                {latestCheckout.upiIntentUri}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Guest Lifecycle Automation & Loyalty CRM Panel. */
export function LoyaltyLifecyclePanel({ onNotify }: { onNotify: (msg: string) => void }) {
  const { state, openWhatsAppModal } = useAurestaStore();
  const [lifecycleRules, setLifecycleRules] = useState([
    { id: 'pre-arrival', name: 'Pre-Arrival Digital KYC & Check-In Link (T-24h)', channel: 'WhatsApp', enabled: true },
    { id: 'in-stay', name: 'In-Stay Comfort Pulse & Room Service Upsell', channel: 'WhatsApp + QR', enabled: true },
    { id: 'post-stay', name: 'Post-Checkout Google Review & Direct Return Coupon', channel: 'WhatsApp + Email', enabled: true },
    { id: 'birthday', name: 'Birthday / Anniversary 15% Dining & Stay Voucher', channel: 'WhatsApp', enabled: false },
  ]);
  const [redeemedByGuest, setRedeemedByGuest] = useState<Record<string, number>>({});

  return (
    <div data-testid="upgrade-loyalty-panel" className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start text-xs">
      <div className="lg:col-span-5 bg-white border border-[#E4E4E7] p-4 space-y-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#09090B] flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5" />
          Automated Guest Lifecycle Triggers
        </p>
        <div className="space-y-2">
          {lifecycleRules.map((rule) => (
            <div
              key={rule.id}
              className="p-3 bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="font-medium text-[#09090B]">{rule.name}</p>
                <p className="text-[10px] font-mono text-[#71717A]">{rule.channel}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setLifecycleRules((prev) =>
                    prev.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r))
                  )
                }
                className={`px-2.5 py-1 border text-[10px] font-semibold uppercase shrink-0 ${
                  rule.enabled
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                    : 'bg-white border-[#D4D4D8] text-[#71717A]'
                }`}
              >
                {rule.enabled ? 'Active' : 'Paused'}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="lg:col-span-7 bg-white border border-[#E4E4E7] overflow-x-auto">
        <div className="px-4 py-3 border-b border-[#E4E4E7]">
          <p className="font-semibold text-[#09090B]">
            Guest Loyalty Tiers, Points &amp; Instant Voucher Dispatch
          </p>
        </div>
        <table className="w-full text-left">
          <thead className="bg-[#FAFAFA] border-b border-[#E4E4E7] text-[10px] font-mono uppercase text-[#71717A]">
            <tr>
              <th className="px-4 py-2.5">Guest</th>
              <th className="px-3 py-2.5">Tier &amp; Points</th>
              <th className="px-3 py-2.5">Redeemable</th>
              <th className="px-4 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E4E7]">
            {state.guestProfiles.slice(0, 6).map((g) => {
              const loyalty = computeGuestLoyaltyStatus(g.lifetimeSpend);
              const redeemed = redeemedByGuest[g.id] || 0;
              const netValue = Math.max(0, loyalty.redeemableValueInr - redeemed);
              return (
                <tr key={g.id} className="hover:bg-[#FAFAFA]">
                  <td className="px-4 py-2.5">
                    <p className="font-semibold text-[#09090B]">{g.fullName}</p>
                    <p className="font-mono text-[10px] text-[#71717A]">{g.phone}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="px-2 py-0.5 bg-amber-50 border border-amber-300 text-amber-900 font-mono text-[10px] font-semibold">
                      {loyalty.tier}
                    </span>
                    <span className="ml-2 font-mono text-[11px]">{loyalty.points} pts</span>
                  </td>
                  <td className="px-3 py-2.5 font-mono font-semibold text-emerald-800">
                    {formatINR(netValue)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRedeemedByGuest((prev) => ({
                            ...prev,
                            [g.id]: (prev[g.id] || 0) + Math.min(500, netValue),
                          }));
                          onNotify(`Issued ₹${Math.min(500, netValue)} loyalty voucher for ${g.fullName}.`);
                        }}
                        disabled={netValue <= 0}
                        className="px-2 py-1 border border-[#09090B] text-[10px] font-semibold uppercase inline-flex items-center gap-1 disabled:opacity-35"
                      >
                        <Gift className="w-3 h-3" />
                        Redeem
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openWhatsAppModal({
                            title: `Loyalty Tier Reward · ${loyalty.tier}`,
                            recipientName: g.fullName,
                            recipientPhone: g.phone,
                            triggerType: 'Loyalty Reward',
                            message: `Namaste ${g.fullName}! As a valued ${loyalty.tier} member at ${state.propertyConfig.hotelName}, you have ${loyalty.points} loyalty points (${formatINR(netValue)} credit) ready for your next stay or dining experience.`,
                          })
                        }
                        className="px-2 py-1 bg-emerald-700 text-white text-[10px] font-semibold uppercase inline-flex items-center gap-1"
                      >
                        <MessageCircle className="w-3 h-3" />
                        Send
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
  );
}

/** Hardware Peripheral Bridge Panel (RFID Keycard, ESC/POS Thermal Printer, MRZ Scanner, EPABX & Barcode). */
export function HardwareBridgePanel({
  demoMode = false,
  onNotify,
}: {
  demoMode?: boolean;
  onNotify: (msg: string) => void;
}) {
  const { state, postCustomRoomCharge, updateInventoryStock } = useAurestaStore();
  const { activeHotel, session, getAuthHeaders } = useSecurityStore();
  const hotelId = activeHotel?.id || state.propertyConfig.propertyId || 'saas-t-101';

  const [rfidRoom, setRfidRoom] = useState(() => state.rooms[0]?.number || '101');
  const [rfidCardType, setRfidCardType] = useState<'Guest Key' | 'Master Key' | 'Housekeeping Pass'>(
    'Guest Key'
  );
  const [rfidCards, setRfidCards] = useState<RfidCardRecord[]>([
    {
      uid: 'RFID-9F4A-221C',
      roomNumber: '101',
      cardType: 'Guest Key',
      guestName: state.rooms.find((r) => r.number === '101')?.currentGuest?.guestName || 'Active Guest',
      validUntil: `${state.businessDate} 12:00`,
      status: 'Active',
    },
  ]);

  const [epabxRoom, setEpabxRoom] = useState(
    () => state.rooms.find((r) => r.status === 'occupied')?.number || '101'
  );
  const [epabxWakeTime, setEpabxWakeTime] = useState('06:30');
  const [epabxCallCharge, setEpabxCallCharge] = useState('145');
  const [epabxLogs, setEpabxLogs] = useState<EpabxEventRecord[]>([]);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeHistory, setBarcodeHistory] = useState<
    { id: string; code: string; itemName: string; delta: string; time: string }[]
  >([]);
  const [printerHost, setPrinterHost] = useState('127.0.0.1');
  const [printerPort, setPrinterPort] = useState(9100);
  const [escPosPreviewHex, setEscPosPreviewHex] = useState('');
  const [escPosSpoolStatus, setEscPosSpoolStatus] = useState('');
  const [mrzLine1, setMrzLine1] = useState('');
  const [mrzLine2, setMrzLine2] = useState('');

  const parsedMrz: ParsedPassportMrz | null = useMemo(() => {
    if (!mrzLine1.trim() || !mrzLine2.trim()) return null;
    return parsePassportMrzLines(mrzLine1, mrzLine2);
  }, [mrzLine1, mrzLine2]);

  const handleLoadSampleMrz = () => {
    const pass = 'Z91827364';
    const dob = '900514';
    const exp = '311220';
    setMrzLine1('P<INDMEHTA<<ROHAN<<<<<<<<<<<<<<<<<<<<<<<<<<<'.padEnd(44, '<').slice(0, 44));
    setMrzLine2(
      `${pass}${computeMrzCheckDigit(pass)}IND${dob}${computeMrzCheckDigit(dob)}M${exp}${computeMrzCheckDigit(exp)}<<<<<<<<<<<<<<<<`
        .padEnd(44, '<')
        .slice(0, 44)
    );
  };

  const handleSpoolEscPosTest = async (sendTcp: boolean) => {
    const receiptInput = {
      hotelName: state.propertyConfig.hotelName,
      subtitle: state.propertyConfig.city,
      orderOrInvoiceNo: `CHK-${Date.now().toString().slice(-4)}`,
      targetLabel: `Room ${rfidRoom}`,
      items: [
        { name: 'Room Night Tariff', qty: 1, totalInr: 4500 },
        { name: 'POS Dining Order', qty: 1, totalInr: 950 },
      ],
      subtotalInr: 5450,
      gstInr: 654,
      grandTotalInr: 6104,
    };
    const bytes = buildEscPosReceiptBytes(receiptInput);
    const hex = formatEscPosHexPreview(bytes, 48);
    setEscPosPreviewHex(hex);

    if (!sendTcp) {
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: 'application/octet-stream',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `escpos-${receiptInput.orderOrInvoiceNo}.bin`;
      a.click();
      URL.revokeObjectURL(url);
      setEscPosSpoolStatus(`Downloaded raw ESC/POS stream (${bytes.length} bytes).`);
      onNotify(`Generated raw ESC/POS binary (${bytes.length} bytes) for 80mm thermal printer.`);
      return;
    }

    if (!isSafeLocalPrinterHost(printerHost)) {
      setEscPosSpoolStatus('Blocked: Only LAN RFC1918 IPv4 or 127.0.0.1 targets are allowed.');
      onNotify('Unsafe printer IP blocked by SSRF guard.');
      return;
    }

    if (demoMode || !session?.hotelToken) {
      setEscPosSpoolStatus(`Preview built ${bytes.length} bytes -> TCP ${printerHost}:${printerPort}`);
      onNotify(`Prepared ESC/POS print payload (${bytes.length} bytes) for ${printerHost}:${printerPort}.`);
      return;
    }

    try {
      const resp = await fetch('/api/hardware/print-escpos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          hotelId,
          printerHost,
          printerPort,
          dispatchTcp: true,
          ...receiptInput,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        byteLength?: number;
        tcpSpool?: { delivered?: boolean; error?: string };
        error?: string;
      };
      if (!resp.ok) {
        setEscPosSpoolStatus(data.error || 'Printer spool failed.');
        onNotify(data.error || 'ESC/POS print failed.');
        return;
      }
      const tcpNote = data.tcpSpool?.delivered
        ? `Sent to TCP ${printerHost}:${printerPort}`
        : `Encoded ${data.byteLength ?? bytes.length}B (printer offline: ${data.tcpSpool?.error || 'no listener'})`;
      setEscPosSpoolStatus(tcpNote);
      onNotify(`ESC/POS thermal job: ${tcpNote}`);
    } catch {
      setEscPosSpoolStatus('Network error contacting backend print spooler.');
    }
  };

  const handleEncodeRfid = async () => {
    const room = state.rooms.find((r) => r.number === rfidRoom);
    const uid = `RFID-${Math.random().toString(16).slice(2, 6).toUpperCase()}-${Date.now().toString(16).slice(-4).toUpperCase()}`;
    const validUntilIso = `${state.businessDate}T12:00`;
    let payload = buildRfidKeyCardPayload({
      uid,
      roomNumber: rfidRoom,
      cardType: rfidCardType,
      bookingId: room?.currentGuest?.bookingId || `RES-${rfidRoom}`,
      validUntilIso,
    });
    if (!demoMode && session?.hotelToken) {
      try {
        const resp = await fetch('/api/hardware/encode-rfid', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({
            hotelId,
            roomNumber: rfidRoom,
            cardType: rfidCardType,
            bookingId: payload.bookingId,
            validUntilIso,
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { keyPayload?: typeof payload };
          if (data.keyPayload) payload = data.keyPayload;
        }
      } catch {
        // fallback to local deterministic payload
      }
    }
    setRfidCards((prev) => [
      {
        uid: payload.uid,
        roomNumber: rfidRoom,
        cardType: rfidCardType,
        guestName: room?.currentGuest?.guestName || 'Unassigned / Staff',
        validUntil: `${state.businessDate} 12:00`,
        status: 'Active',
        sectorHexBlock: payload.sectorHexBlock,
        checksumHex: payload.checksumHex,
      },
      ...prev,
    ]);
    onNotify(`Encoded ${rfidCardType} (${payload.uid}, CRC ${payload.checksumHex}) for Room ${rfidRoom}.`);
  };

  const handleScheduleWakeup = () => {
    setEpabxLogs((prev) => [
      {
        id: `epx-${Date.now()}`,
        roomNumber: epabxRoom,
        kind: 'Wake-Up Call',
        detail: `Automated IVR wake-up scheduled at ${epabxWakeTime}`,
        amountInr: 0,
        timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        postedToFolio: false,
      },
      ...prev,
    ]);
    onNotify(`EPABX wake-up call scheduled for Room ${epabxRoom} at ${epabxWakeTime}.`);
  };

  const handlePostEpabxCharge = () => {
    const amt = Math.max(10, Number(epabxCallCharge) || 120);
    postCustomRoomCharge(epabxRoom, `EPABX Telephony / STD Call (${epabxRoom})`, amt, 18);
    setEpabxLogs((prev) => [
      {
        id: `epx-${Date.now()}`,
        roomNumber: epabxRoom,
        kind: 'STD/ISD Call Charge',
        detail: `PBX Call Accounting auto-posted to Room ${epabxRoom} Folio`,
        amountInr: amt,
        timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        postedToFolio: true,
      },
      ...prev,
    ]);
    onNotify(`Posted EPABX call charge ${formatINR(amt)} directly to Room ${epabxRoom} Folio.`);
  };

  const handleScanBarcode = (rawCode?: string) => {
    const code = (rawCode ?? barcodeInput).trim().toUpperCase();
    if (!code) return;
    const matched =
      state.inventory.find(
        (i) => i.id.toUpperCase() === code || i.name.toUpperCase().includes(code)
      ) || state.inventory[0];
    if (matched) {
      updateInventoryStock(matched.id, 10);
      setBarcodeHistory((prev) => [
        {
          id: `bc-${Date.now()}`,
          code,
          itemName: matched.name,
          delta: `+10 ${matched.unit} GRN`,
          time: new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        },
        ...prev,
      ]);
      setBarcodeInput('');
      onNotify(`Barcode ${code} scanned: Added +10 ${matched.unit} of ${matched.name} into Stores Inventory.`);
    }
  };

  return (
    <div data-testid="upgrade-hardware-bridge-panel" className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
      <div className="bg-white border border-[#E4E4E7] p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-2">
          <p className="font-semibold text-[#09090B] flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" />
            RFID Keycard Encoder
          </p>
          <span className="font-mono text-[10px] text-emerald-700 flex items-center gap-1">
            <Wifi className="w-3 h-3" /> Ready
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={rfidRoom}
            onChange={(e) => setRfidRoom(e.target.value)}
            className="px-2 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8]"
          >
            {state.rooms.slice(0, 12).map((r) => (
              <option key={r.number} value={r.number}>
                Room {r.number}
              </option>
            ))}
          </select>
          <select
            value={rfidCardType}
            onChange={(e) => setRfidCardType(e.target.value as RfidCardRecord['cardType'])}
            className="px-2 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8]"
          >
            <option value="Guest Key">Guest Key</option>
            <option value="Master Key">Master Key</option>
            <option value="Housekeeping Pass">Housekeeping Pass</option>
          </select>
        </div>
        <button
          type="button"
          data-testid="encode-rfid-card-btn"
          onClick={() => void handleEncodeRfid()}
          className="w-full py-2 bg-[#09090B] text-white font-semibold uppercase tracking-wider text-[11px]"
        >
          Encode RFID Keycard
        </button>
        <div className="space-y-1.5 max-h-44 overflow-y-auto">
          {rfidCards.map((card) => (
            <div key={card.uid} className="p-2 bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-mono font-semibold text-[#09090B] truncate">
                  Room {card.roomNumber} · {card.uid}
                </p>
                <p className="text-[10px] text-[#71717A] truncate">
                  {card.cardType} · {card.status}
                  {card.checksumHex ? ` · CRC ${card.checksumHex}` : ''}
                </p>
              </div>
              {card.status === 'Active' && (
                <button
                  type="button"
                  onClick={() =>
                    setRfidCards((prev) =>
                      prev.map((c) => (c.uid === card.uid ? { ...c, status: 'Revoked' } : c))
                    )
                  }
                  className="px-2 py-0.5 border border-rose-300 text-rose-800 text-[10px]"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#E4E4E7] p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-2">
          <p className="font-semibold text-[#09090B] flex items-center gap-1.5">
            <PhoneCall className="w-3.5 h-3.5" />
            EPABX Telephony &amp; Wake-Up
          </p>
          <span className="font-mono text-[10px] text-emerald-700">PBX Online</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={epabxRoom}
            onChange={(e) => setEpabxRoom(e.target.value)}
            className="px-2 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8]"
          >
            {state.rooms.slice(0, 12).map((r) => (
              <option key={r.number} value={r.number}>
                Ext {r.number}
              </option>
            ))}
          </select>
          <input
            type="time"
            value={epabxWakeTime}
            onChange={(e) => setEpabxWakeTime(e.target.value)}
            className="px-2 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] font-mono"
          />
        </div>
        <button
          type="button"
          onClick={handleScheduleWakeup}
          className="w-full py-2 border border-[#09090B] text-[#09090B] hover:bg-[#09090B] hover:text-white font-semibold uppercase tracking-wider text-[11px]"
        >
          Schedule IVR Wake-Up Call
        </button>
        <div className="flex gap-2">
          <input
            type="number"
            min={10}
            value={epabxCallCharge}
            onChange={(e) => setEpabxCallCharge(e.target.value)}
            className="w-24 px-2 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] font-mono"
            aria-label="EPABX call amount"
          />
          <button
            type="button"
            data-testid="post-epabx-charge-btn"
            onClick={handlePostEpabxCharge}
            className="flex-1 py-1.5 bg-[#09090B] text-white font-semibold uppercase text-[10px]"
          >
            Post Call Charge to Folio
          </button>
        </div>
        <div className="space-y-1 max-h-36 overflow-y-auto">
          {epabxLogs.map((l) => (
            <div key={l.id} className="p-2 bg-[#FAFAFA] border border-[#E4E4E7] text-[10px]">
              <p className="font-semibold text-[#09090B]">
                Room {l.roomNumber} · {l.kind} ({l.timestamp})
              </p>
              <p className="text-[#52525B]">{l.detail}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#E4E4E7] p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-2">
          <p className="font-semibold text-[#09090B] flex items-center gap-1.5">
            <Barcode className="w-3.5 h-3.5" />
            Barcode &amp; Weigh-Scale Bridge
          </p>
          <span className="font-mono text-[10px] text-emerald-700">HID USB</span>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            data-testid="barcode-scanner-input"
            value={barcodeInput}
            onChange={(e) => setBarcodeInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleScanBarcode();
              }
            }}
            placeholder="Scan SKU barcode or item..."
            className="flex-1 px-2.5 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] font-mono"
          />
          <button
            type="button"
            data-testid="barcode-scan-submit-btn"
            onClick={() => handleScanBarcode()}
            className="px-3 py-1.5 bg-[#09090B] text-white font-semibold uppercase text-[10px]"
          >
            Receive
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {state.inventory.slice(0, 3).map((inv) => (
            <button
              key={inv.id}
              type="button"
              onClick={() => handleScanBarcode(inv.id)}
              className="px-2 py-1 bg-[#FAFAFA] border border-[#D4D4D8] hover:border-[#09090B] font-mono text-[10px]"
            >
              Quick Scan: {inv.name.slice(0, 14)}
            </button>
          ))}
        </div>
        <div className="space-y-1 max-h-40 overflow-y-auto">
          {barcodeHistory.map((b) => (
            <div key={b.id} className="p-2 bg-emerald-50/60 border border-emerald-200 flex items-center justify-between text-[10px]">
              <span className="font-semibold text-[#09090B] truncate">{b.itemName}</span>
              <span className="font-mono text-emerald-800 shrink-0">{b.delta}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ESC/POS Direct Thermal Printer (LAN TCP-9100 & Raw Binary) */}
      <div
        data-testid="hardware-escpos-card"
        className="lg:col-span-2 bg-white border border-[#E4E4E7] p-4 space-y-3"
      >
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-2">
          <p className="font-semibold text-[#09090B] flex items-center gap-1.5">
            <Printer className="w-3.5 h-3.5" />
            Direct ESC/POS Thermal Receipt &amp; KOT Printer
          </p>
          <span className="font-mono text-[10px] text-emerald-700">TCP 9100 / RAW 80mm</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="text"
            value={printerHost}
            onChange={(e) => setPrinterHost(e.target.value)}
            placeholder="192.168.1.50 or 127.0.0.1"
            className="sm:col-span-2 px-2.5 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] font-mono text-[11px]"
          />
          <input
            type="number"
            min={1}
            max={65535}
            value={printerPort}
            onChange={(e) => setPrinterPort(Math.max(1, Number(e.target.value) || 9100))}
            className="px-2.5 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] font-mono text-[11px]"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="escpos-spool-btn"
            onClick={() => void handleSpoolEscPosTest(true)}
            className="px-3 py-1.5 bg-[#09090B] text-white font-semibold uppercase text-[10px]"
          >
            Print Test ESC/POS via LAN
          </button>
          <button
            type="button"
            data-testid="escpos-download-bin-btn"
            onClick={() => void handleSpoolEscPosTest(false)}
            className="px-3 py-1.5 border border-[#D4D4D8] bg-[#FAFAFA] hover:border-[#09090B] font-semibold uppercase text-[10px] inline-flex items-center gap-1"
          >
            <Download className="w-3 h-3" />
            Download Raw .bin
          </button>
        </div>
        {escPosSpoolStatus && (
          <p className="text-[11px] font-medium text-[#09090B]">{escPosSpoolStatus}</p>
        )}
        {escPosPreviewHex && (
          <div className="p-2 bg-[#FAFAFA] border border-[#E4E4E7] font-mono text-[10px] text-[#52525B] break-all">
            HEX: {escPosPreviewHex}
          </div>
        )}
      </div>

      {/* ICAO 9303 Passport MRZ Scanner */}
      <div
        data-testid="hardware-mrz-card"
        className="bg-white border border-[#E4E4E7] p-4 space-y-2.5"
      >
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-2">
          <p className="font-semibold text-[#09090B] flex items-center gap-1.5">
            <ScanLine className="w-3.5 h-3.5" />
            Passport MRZ Scanner (ICAO 9303)
          </p>
          <button
            type="button"
            data-testid="mrz-load-sample-btn"
            onClick={handleLoadSampleMrz}
            className="text-[10px] font-semibold text-emerald-700 hover:underline"
          >
            Load Sample
          </button>
        </div>
        <input
          type="text"
          value={mrzLine1}
          onChange={(e) => setMrzLine1(e.target.value)}
          placeholder="MRZ Line 1 (44 chars, P<IND...)"
          className="w-full px-2 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] font-mono text-[10px]"
        />
        <input
          type="text"
          value={mrzLine2}
          onChange={(e) => setMrzLine2(e.target.value)}
          placeholder="MRZ Line 2 (44 chars, Passport#+Chk...)"
          className="w-full px-2 py-1.5 bg-[#FAFAFA] border border-[#D4D4D8] font-mono text-[10px]"
        />
        {parsedMrz && (
          <div
            className={`p-2 border text-[10px] space-y-0.5 ${
              parsedMrz.valid
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                : 'bg-rose-50/70 border-rose-200 text-rose-950'
            }`}
          >
            <p className="font-semibold">
              {parsedMrz.valid
                ? `Verified: ${parsedMrz.givenNames} ${parsedMrz.surname}`
                : parsedMrz.error || 'Check-digit validation failed'}
            </p>
            {parsedMrz.passportNumber && (
              <p className="font-mono">
                Pass #{parsedMrz.passportNumber} · Nat: {parsedMrz.nationality} · Exp: {parsedMrz.expiryDateIso}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
