import {
  ConciergeCategory,
  ConciergeDepartment,
  ConciergeRequest,
  KOTTicket,
} from '../types/hotel';

export interface ConciergeCatalogItem {
  category: ConciergeCategory;
  shortTitle: string;
  description: string;
  department: ConciergeDepartment;
  slaTargetMins: number;
  quickNotes: string[];
  autoCreateEngineeringTicket?: boolean;
  autoMarkHousekeepingPriority?: boolean;
}

export const CONCIERGE_SERVICE_CATALOG: ConciergeCatalogItem[] = [
  {
    category: 'Extra Towels & Linen',
    shortTitle: 'Towels & Pillows',
    description: 'Fresh bath towels, hand towels, extra pillows, or duvets delivered to your suite.',
    department: 'Housekeeping',
    slaTargetMins: 10,
    quickNotes: ['2 Bath Towels', 'Extra Feather Pillows', 'Fresh Bedsheet Set', 'Bathrobe & Slippers'],
  },
  {
    category: 'Room Cleaning / Turndown',
    shortTitle: 'Room Cleaning',
    description: 'Immediate suite refresh, evening turndown service, or trash clearance.',
    department: 'Housekeeping',
    slaTargetMins: 15,
    quickNotes: ['Full Room Refresh', 'Evening Turndown', 'Clear Dining Trays', 'Vacuum & Sanitize'],
    autoMarkHousekeepingPriority: true,
  },
  {
    category: 'Toiletries & Water',
    shortTitle: 'Water & Toiletries',
    description: 'Complimentary mineral water, tea/coffee refills, and Forest Essentials bath kits.',
    department: 'Housekeeping',
    slaTargetMins: 10,
    quickNotes: ['4 Mineral Water Bottles', 'Tea & Coffee Kit Refill', 'Dental & Shaving Kit', 'Bath Amenities'],
  },
  {
    category: 'Laundry Pickup',
    shortTitle: 'Laundry & Ironing',
    description: 'Express steam pressing or same-day laundry pickup from your door.',
    department: 'Housekeeping',
    slaTargetMins: 12,
    quickNotes: ['Express Ironing (2 hrs)', 'Regular Wash & Fold', 'Dry Cleaning Pickup', 'Shoe Polish'],
  },
  {
    category: 'AC / Technical Fix',
    shortTitle: 'AC, Wi-Fi & Repairs',
    description: 'Instant engineer dispatch for AC cooling, TV, Wi-Fi, lighting, or plumbing.',
    department: 'Engineering',
    slaTargetMins: 15,
    quickNotes: ['AC Not Cooling', 'Wi-Fi Assistance', 'TV / Remote Issue', 'Bathroom / Tap Check'],
    autoCreateEngineeringTicket: true,
  },
  {
    category: 'Bellboy / Airport Cab',
    shortTitle: 'Bellboy & Airport Cab',
    description: 'Luggage assistance, chauffeur transfer to MBB Airport, or local Agartala tour cab.',
    department: 'Concierge',
    slaTargetMins: 10,
    quickNotes: ['Luggage Pickup Now', 'Airport Drop Cab', 'City Sedan Booking', 'Wake-up Call Request'],
  },
  {
    category: 'Do Not Disturb',
    shortTitle: 'Privacy / DND Mode',
    description: 'Notify housekeeping not to knock until you request service.',
    department: 'Housekeeping',
    slaTargetMins: 5,
    quickNotes: ['DND Until Tomorrow', 'DND Until 6 PM', 'Leave Newspaper Outside'],
  },
];

export interface DispatchRouteResolution {
  department: ConciergeDepartment;
  assignedTo: string;
  slaTargetMins: number;
  autoCreateEngineeringTicket: boolean;
  autoMarkHousekeepingPriority: boolean;
}

/**
 * Deterministically routes a guest QR request to the right hotel department,
 * attendant/technician, and SLA timer.
 */
export function resolveConciergeDispatchRoute(
  category: ConciergeCategory,
  roomHousekeepingAttendant?: string
): DispatchRouteResolution {
  const catalogEntry = CONCIERGE_SERVICE_CATALOG.find((c) => c.category === category);
  const department: ConciergeDepartment = catalogEntry?.department ?? 'Housekeeping';
  const slaTargetMins = catalogEntry?.slaTargetMins ?? 15;

  let assignedTo = roomHousekeepingAttendant?.trim() || 'Sujit Tripura';
  if (department === 'Engineering') {
    assignedTo = 'Tapas Paul (Chief Eng.)';
  } else if (department === 'Concierge') {
    assignedTo = 'Ananya Das (Front Office Concierge)';
  }

  return {
    department,
    assignedTo,
    slaTargetMins,
    autoCreateEngineeringTicket: Boolean(catalogEntry?.autoCreateEngineeringTicket),
    autoMarkHousekeepingPriority: Boolean(catalogEntry?.autoMarkHousekeepingPriority),
  };
}

/**
 * Builds a canonical, sanitized room QR deep link for printed bedside tent cards.
 */
export function buildRoomQrUrl(origin: string, roomNumber: string): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  const cleanRoom = roomNumber.replace(/[^A-Za-z0-9-]/g, '').slice(0, 12);
  return `${safeOrigin}/?mode=room-qr&room=${encodeURIComponent(cleanRoom)}`;
}

/**
 * Validates URL query parameters (?mode=room-qr&room=201) against real property room inventory.
 */
export function parseRoomQrParam(
  search: string,
  validRoomNumbers: string[]
): { isQrMode: boolean; roomNumber: string | null } {
  const params = new URLSearchParams(search);
  const mode = params.get('mode');
  if (mode !== 'room-qr') {
    return { isQrMode: false, roomNumber: null };
  }
  const rawRoom = (params.get('room') ?? '').trim();
  if (!/^[A-Za-z0-9-]{1,12}$/.test(rawRoom)) {
    return { isQrMode: true, roomNumber: validRoomNumbers[0] ?? null };
  }
  const matched = validRoomNumbers.find((r) => r.toLowerCase() === rawRoom.toLowerCase()) ?? null;
  return {
    isQrMode: true,
    roomNumber: matched ?? validRoomNumbers[0] ?? null,
  };
}

export interface QrConciergeMetrics {
  activeRequestsCount: number;
  urgentRequestsCount: number;
  completedRequestsCount: number;
  activeQrDiningCount: number;
  totalQrDiningCount: number;
  qrDiningRevenue: number;
}

export function computeQrConciergeMetrics(
  requests: ConciergeRequest[],
  kots: KOTTicket[]
): QrConciergeMetrics {
  const activeRequests = requests.filter((r) => r.status !== 'Completed');
  const urgentRequests = activeRequests.filter((r) => r.priority === 'Urgent');
  const completedRequests = requests.filter((r) => r.status === 'Completed');

  const qrDiningKots = kots.filter(
    (k) => k.orderSource === 'Room QR' || k.captain === 'Guest QR Order'
  );
  const activeQrDining = qrDiningKots.filter((k) => !k.settled && k.status !== 'served');
  const qrDiningRevenue = qrDiningKots.reduce((sum, k) => sum + k.total, 0);

  return {
    activeRequestsCount: activeRequests.length,
    urgentRequestsCount: urgentRequests.length,
    completedRequestsCount: completedRequests.length,
    activeQrDiningCount: activeQrDining.length,
    totalQrDiningCount: qrDiningKots.length,
    qrDiningRevenue,
  };
}

export function generateConciergeCode(seq: number): string {
  return `REQ-${String(1000 + Math.max(1, seq))}`;
}
