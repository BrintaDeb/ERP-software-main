import type { HotelDashboardConfig } from '../utils/dashboardCustomizationEngine';

export type AppMode = 'guest' | 'os' | 'room-qr' | 'booking' | 'dev';

export type OSModule =
  | 'dashboard'
  | 'rooms'
  | 'housekeeping'
  | 'pos'
  | 'concierge'
  | 'channels'
  | 'inventory'
  | 'banquet'
  | 'crm'
  | 'finance'
  | 'whatsapp'
  | 'enterprise'
  | 'settings';

export type StaffRole =
  | 'GM / Owner'
  | 'Front Office'
  | 'POS Captain'
  | 'Housekeeping'
  | 'Night Auditor';

export type RoomCategoryId = 'deluxe-king' | 'executive-twin' | 'auresta-club' | 'royal-maharaja';

export type RoomStatus = 'vacant_clean' | 'occupied' | 'reserved' | 'housekeeping' | 'maintenance';

export type BookingSource =
  | 'Direct Walk-In'
  | 'Hotel Website'
  | 'MakeMyTrip'
  | 'Booking.com'
  | 'Goibibo'
  | 'Agoda'
  | 'Expedia'
  | 'Corporate'
  | 'Travel Agent';

export type MealPlan = 'EP' | 'CP' | 'MAP' | 'AP';

export type IdProofType = 'Aadhaar Card' | 'Passport' | 'Driving License' | 'Voter ID' | 'PAN Card';

export type GuestVipTier = 'Standard' | 'Silver' | 'Gold' | 'Platinum VIP';

export type Salutation = 'Mr.' | 'Ms.' | 'Mrs.' | 'Dr.' | 'Prof.';

export interface RoomCategory {
  id: RoomCategoryId;
  name: string;
  tagline: string;
  tariff: number; // INR per night
  sizeSqFt: number;
  maxAdults: number;
  maxChildren: number;
  bedType: string;
  view: string;
  description: string;
  amenities: string[];
  images: string[];
  sacCode: string;
}

export interface FolioCharge {
  id: string;
  date: string;
  description: string;
  category: 'room' | 'fnb' | 'addon' | 'service' | 'discount';
  amount: number; // pre-tax base (can be negative for allowance/discount)
  gstRate: number; // percentage e.g. 0, 5, 12, 18
  gstAmount: number;
  total: number;
  kotId?: string;
}

export interface RoomBookingGuest {
  bookingId: string;
  salutation?: Salutation;
  guestName: string;
  phone: string;
  email: string;
  nationality?: string;
  citizenType?: 'indian' | 'international';
  isoCountryCode?: string;
  idProofType?: IdProofType;
  idProofNumber?: string; // Strictly MASKED preview only (e.g. XXXX-XXXX-4829) — raw IDs sealed in AES-256-GCM KYC Vault
  kycStatus?: 'pending' | 'verified';
  kycVaultRecordId?: string;
  kycScore?: number;
  kycVerifiedAt?: string;
  kycVerifiedBy?: string;
  documentExpiry?: string;
  visaCategory?: string;
  visaExpiry?: string;
  portOfEntry?: string;
  frroStatus?: 'not_required' | 'ready_to_file' | 'filed';
  mrzVerified?: boolean;
  bookingSource?: BookingSource;
  mealPlan?: MealPlan;
  companyName?: string;
  companyGstin?: string;
  vipTier?: GuestVipTier;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  nights: number;
  nightlyRate: number;
  advancePaid: number;
  specialRequests?: string;
  checkedInAt?: string;
}

export interface Room {
  number: string;
  floor: number;
  categoryId: RoomCategoryId;
  status: RoomStatus;
  currentGuest?: RoomBookingGuest;
  folioCharges: FolioCharge[];
}

export interface BookingAddon {
  id: 'airport_transfer' | 'breakfast_buffet' | 'late_checkout';
  name: string;
  description: string;
  price: number;
  perNight: boolean;
}

export type MenuCategory = 'Starters' | 'Main Course' | 'Indian Breads' | 'Desserts' | 'Beverages';
export type CuisineType = 'North Indian' | 'Bengali & Tripuri Royal' | 'Continental' | 'Artisanal Beverages';

export interface MenuItem {
  id: string;
  name: string;
  category: MenuCategory;
  cuisine: CuisineType;
  price: number;
  isVeg: boolean;
  signature?: boolean;
  description: string;
  prepMinutes: number;
  available?: boolean;
  outOfStockReason?: string;
}

export interface CartItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  isVeg: boolean;
  notes?: string;
}

export type KOTStatus = 'new' | 'preparing' | 'ready' | 'served';
export type PaymentMethod =
  | 'UPI'
  | 'Card'
  | 'Cash'
  | 'Split'
  | 'Room Folio'
  | 'Bank Transfer'
  | 'Corporate Credit';
export type PosOutlet = string;

export interface KOTTicket {
  id: string;
  kotNumber: string;
  outlet?: PosOutlet;
  captain?: string;
  targetType: 'table' | 'room';
  targetId: string; // e.g. 'T3' or '201'
  targetLabel: string; // e.g. 'Table T3' or 'Room 201 · Dr. Debbarma'
  items: CartItem[];
  kitchenNote: string;
  status: KOTStatus;
  createdAt: number; // epoch ms
  subtotal: number;
  discountPct?: number;
  discountAmount?: number;
  gstAmount: number;
  total: number;
  settled: boolean;
  paymentMethod?: PaymentMethod;
  orderSource?: 'POS Terminal' | 'Room QR';
}

export interface DiningTable {
  id: string;
  label: string;
  seats: number;
  zone: 'Main Dining' | 'Brass Lounge' | 'Courtyard';
  status: 'available' | 'occupied' | 'billed';
  activeKotIds: string[];
}

export type BanquetEventType =
  | 'Royal Wedding'
  | 'Corporate Conference'
  | 'Reception'
  | 'Private Gala';

export type BanquetLayoutId = 'theatre' | 'cluster' | 'floating' | 'boardroom';

export type BanquetSlot = 'Morning' | 'Evening' | 'Full Day';

export type CateringTierId = 'royal_veg' | 'heritage_nonveg' | 'maharaja_grand';
export type DecorTierId = 'classic_floral' | 'imperial_chandelier' | 'royal_mandap';

export interface BanquetEvent {
  id: string;
  referenceCode: string;
  clientName: string;
  phone: string;
  email?: string;
  eventType: BanquetEventType;
  layoutId: BanquetLayoutId;
  date: string; // YYYY-MM-DD
  slot: BanquetSlot;
  guestCount: number;
  cateringTier: CateringTierId;
  decorTier: DecorTierId;
  perPlateRate: number;
  hallRental: number;
  decorCost: number;
  totalContractValue: number;
  advanceReceived: number;
  status: 'Confirmed' | 'Inquiry' | 'Completed';
  notes?: string;
}

export type InventoryDepartment = 'Kitchen' | 'Bar' | 'Housekeeping' | 'Engineering' | 'Banquet';

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  department: InventoryDepartment;
  stock: number;
  unit: string;
  unitCost: number;
  reorderLevel: number;
  vendorId?: string;
  lastUpdated: string;
}

export interface HousekeepingRecord {
  roomNumber: string;
  attendant: string;
  priority: 'Normal' | 'High VIP' | 'Urgent';
  cleanState: 'Inspected' | 'Clean' | 'Dirty' | 'In Progress' | 'OOO';
  linenChanged: boolean;
  minibarChecked: boolean;
  amenitiesRestocked: boolean;
  lastCleanedAt: string;
  notes?: string;
}

export type MaintenanceCategory = 'HVAC / AC' | 'Plumbing' | 'Electrical' | 'Furniture' | 'IT & Wi-Fi';
export type MaintenanceStatus = 'Open' | 'In Progress' | 'Resolved';

export interface MaintenanceTicket {
  id: string;
  ticketCode: string;
  roomOrArea: string;
  category: MaintenanceCategory;
  priority: 'Low' | 'Medium' | 'Critical';
  description: string;
  assignedTo: string;
  status: MaintenanceStatus;
  createdAt: string;
  estimatedCost: number;
}

export interface LostFoundItem {
  id: string;
  itemName: string;
  foundLocation: string;
  foundBy: string;
  foundDate: string;
  guestName?: string;
  status: 'Stored' | 'Claimed' | 'Disposed';
  remarks?: string;
}

export type ConciergeCategory =
  | 'Extra Towels & Linen'
  | 'Room Cleaning / Turndown'
  | 'Toiletries & Water'
  | 'Laundry Pickup'
  | 'AC / Technical Fix'
  | 'Bellboy / Airport Cab'
  | 'Do Not Disturb';

export type ConciergeDepartment = 'Housekeeping' | 'Engineering' | 'Concierge';
export type ConciergeStatus = 'New' | 'Dispatched' | 'In Progress' | 'Completed';

export interface ConciergeRequest {
  id: string;
  requestCode: string;
  roomNumber: string;
  guestName: string;
  category: ConciergeCategory;
  department: ConciergeDepartment;
  priority: 'Normal' | 'Urgent';
  notes: string;
  assignedTo: string;
  status: ConciergeStatus;
  createdAt: number; // epoch ms
  createdAtLabel: string;
  completedAtLabel?: string;
  slaTargetMins: number;
  linkedTicketId?: string;
  source: 'Room QR' | 'Front Desk';
}

export interface OtaChannel {
  id: string;
  name: string;
  code: string;
  bookingSource: BookingSource;
  commissionPct: number;
  active: boolean;
  stopSell: boolean;
  rateParityMarkupPct: number;
  bookingsThisMonth: number;
  revenueThisMonth: number;
  lastSyncedAt: string;
}

export interface RatePlanConfig {
  categoryId: RoomCategoryId;
  rackRate: number;
  weekendSurgePct: number;
  corporateDiscountPct: number;
  cpSupplement: number; // Breakfast per night
  mapSupplement: number; // Breakfast + Dinner per night
  apSupplement: number; // All Meals per night
}

export interface Vendor {
  id: string;
  name: string;
  category: InventoryDepartment;
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  city: string;
  creditDays: number;
  rating: number;
}

export type PurchaseOrderStatus = 'Draft' | 'Approved' | 'Received (GRN)';

export interface PurchaseOrderItem {
  inventoryItemId: string;
  itemName: string;
  quantity: number;
  unit: string;
  unitCost: number;
  total: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  vendorId: string;
  vendorName: string;
  department: InventoryDepartment;
  createdAt: string;
  expectedDate: string;
  items: PurchaseOrderItem[];
  subtotal: number;
  gstAmount: number;
  grandTotal: number;
  status: PurchaseOrderStatus;
  grnNumber?: string;
  receivedAt?: string;
}

export interface GuestProfile {
  id: string;
  salutation: Salutation;
  fullName: string;
  phone: string;
  email: string;
  nationality: string;
  citizenType?: 'indian' | 'international';
  isoCountryCode?: string;
  idProofType: IdProofType;
  idProofNumber: string; // Strictly masked preview only
  kycVerified?: boolean;
  kycVaultRecordId?: string;
  vipTier: GuestVipTier;
  companyName?: string;
  companyGstin?: string;
  totalStays: number;
  lifetimeSpend: number;
  lastVisit: string;
  preferences: string;
}

export interface CorporateAccount {
  id: string;
  companyName: string;
  accountType: 'Corporate' | 'Travel Agent' | 'Government / PSU';
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  negotiatedDiscountPct: number;
  creditLimit: number;
  outstandingBalance: number;
  status: 'Active' | 'On Hold';
}

export type LedgerEntryType = 'Income' | 'Expense';

export interface LedgerEntry {
  id: string;
  voucherNo: string;
  date: string;
  type: LedgerEntryType;
  category:
    | 'Room Revenue'
    | 'F&B POS'
    | 'Banquet'
    | 'Procurement / AP'
    | 'Payroll'
    | 'Utilities'
    | 'Maintenance'
    | 'Marketing / OTA';
  description: string;
  paymentMode: PaymentMethod;
  baseAmount: number;
  gstRate: number;
  gstAmount: number;
  totalAmount: number;
  referenceId?: string;
}

export interface NightAuditSnapshot {
  id: string;
  businessDate: string;
  executedAt: string;
  executedBy: string;
  occupiedRooms: number;
  totalRooms: number;
  occupancyPct: number;
  adr: number;
  revpar: number;
  roomTariffPosted: number;
  fnbRevenue: number;
  banquetRevenue: number;
  totalRevenue: number;
  totalGstCollected: number;
  roomGstCollected?: number;
  posGstCollected?: number;
  banquetGstCollected?: number;
  cgstTotal?: number;
  sgstTotal?: number;
  posTicketsClosed?: number;
  notes: string;
}

export interface WhatsAppTriggerConfig {
  id: 'new_booking' | 'digital_receipt' | 'banquet_lead' | 'low_inventory' | 'daily_pnl';
  label: string;
  description: string;
  enabled: boolean;
  recipient: 'guest' | 'owner' | 'reception';
}

export interface WhatsAppDispatchLog {
  id: string;
  timestamp: string;
  recipientPhone: string;
  recipientName: string;
  triggerType: string;
  preview: string;
}

export interface LiveEvent {
  id: string;
  timestamp: string;
  module:
    | 'Booking'
    | 'Front Desk'
    | 'Housekeeping'
    | 'POS / KDS'
    | 'QR Concierge'
    | 'Channels'
    | 'Procurement'
    | 'Banquet'
    | 'CRM'
    | 'Night Audit'
    | 'WhatsApp'
    | 'Sync';
  title: string;
  detail: string;
  amount?: number;
}

export interface SettledOrderRecord {
  id: string;
  settledAt: string;
  targetLabel: string;
  amount: number;
  paymentMethod: PaymentMethod;
  postedToRoom?: string;
  outlet?: PosOutlet;
}

export interface PropertyConfig {
  propertyId: string;
  hotelName: string;
  brandSubtitle: string;
  legalName: string;
  address: string;
  city: string;
  state: string;
  stateCode: string; // 2-digit Indian GST State Code e.g. '16' for Tripura
  pinCode: string;
  phone: string;
  email: string;
  gstin: string;
  fssaiNo: string;
  invoicePrefix: string;
  sacRoom: string;
  sacRestaurant: string;
  sacBanquet: string;
  roomGstThreshold: number; // default 7500 INR
  fnbGstRate: number; // default 5%
  checkInTime: string;
  checkOutTime: string;
  bankName: string;
  bankAccountNo: string;
  bankIfsc: string;
  upiId: string;
  licenseEdition: string;
  // White-label reseller naming fields (all editable in the Client Naming Table)
  softwareName?: string;
  softwareBadge?: string;
  primaryOutletName?: string;
  loungeOutletName?: string;
  banquetVenueName?: string;
  clubCategoryName?: string;
  portalDomain?: string;
  vendorName?: string;
  brandMonogram?: string;
  brandAccentColor?: string;
  dashboardLayout?: HotelDashboardConfig;
}

export interface StaffMember {
  id: string;
  fullName: string;
  email: string;
  role: StaffRole;
  department: string;
  active: boolean;
  lastActiveAt: string;
  govIdType?: 'Aadhaar' | 'PAN' | 'Passport' | 'Driving License' | 'Voter ID';
  govIdMasked?: string;
  idVerified?: boolean;
  badgeCode?: string;
  signedBadgeToken?: string;
  idVerifiedAt?: string;
  baseMonthlySalaryInr?: number;
}

export interface SplitPaymentEntry {
  method: PaymentMethod;
  amount: number;
  reference?: string;
  corporateAccountId?: string;
}

export interface IssuedTaxInvoice {
  id: string;
  invoiceNo: string;
  issuedAt: string;
  businessDate: string;
  roomNumber: string;
  bookingId: string;
  guestName: string;
  guestPhone: string;
  companyName?: string;
  companyGstin?: string;
  isInterState: boolean;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalGst: number;
  grandTotal: number;
  advancePaid: number;
  netSettled: number;
  payments: SplitPaymentEntry[];
  amountInWords: string;
  issuedBy: string;
}

export interface CashierShiftRecord {
  id: string;
  businessDate: string;
  shiftName: 'Morning Shift' | 'Evening Shift' | 'Night Shift';
  cashierName: string;
  closedAt: string;
  expectedCash: number;
  countedCash: number;
  cashVariance: number;
  upiTotal: number;
  cardTotal: number;
  bankTransferTotal: number;
  corporateCreditTotal: number;
  grandCollection: number;
  notes: string;
}

export interface AurestaState {
  propertyConfig: PropertyConfig;
  roomCategories: RoomCategory[];
  staffMembers: StaffMember[];
  activeOperatorId: string;
  businessDate: string; // YYYY-MM-DD (rolled forward by Night Audit)
  rooms: Room[];
  housekeeping: HousekeepingRecord[];
  maintenanceTickets: MaintenanceTicket[];
  lostAndFound: LostFoundItem[];
  conciergeRequests: ConciergeRequest[];
  menuItems: MenuItem[];
  tables: DiningTable[];
  kots: KOTTicket[];
  settledOrders: SettledOrderRecord[];
  channels: OtaChannel[];
  ratePlans: RatePlanConfig[];
  banquetEvents: BanquetEvent[];
  inventory: InventoryItem[];
  vendors: Vendor[];
  purchaseOrders: PurchaseOrder[];
  guestProfiles: GuestProfile[];
  corporateAccounts: CorporateAccount[];
  ledgerEntries: LedgerEntry[];
  nightAudits: NightAuditSnapshot[];
  issuedInvoices: IssuedTaxInvoice[];
  cashierShifts: CashierShiftRecord[];
  liveEvents: LiveEvent[];
  whatsappConfig: {
    ownerPhone: string;
    receptionPhone: string;
    triggers: WhatsAppTriggerConfig[];
    logs: WhatsAppDispatchLog[];
  };
  bookingSequence: number;
  kotSequence: number;
  invoiceSequence: number;
  conciergeSequence: number;
  lastSyncedAt: string;
}
