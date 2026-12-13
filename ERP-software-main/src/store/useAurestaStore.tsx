import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import type { HotelDashboardConfig } from '../utils/dashboardCustomizationEngine';
import {
  AurestaState,
  BanquetEvent,
  BanquetEventType,
  BanquetLayoutId,
  BanquetSlot,
  BookingAddon,
  BookingSource,
  CartItem,
  CashierShiftRecord,
  CateringTierId,
  ConciergeCategory,
  ConciergeRequest,
  ConciergeStatus,
  CorporateAccount,
  DecorTierId,
  FolioCharge,
  GuestProfile,
  GuestVipTier,
  HousekeepingRecord,
  IdProofType,
  InventoryItem,
  IssuedTaxInvoice,
  KOTStatus,
  KOTTicket,
  LedgerEntry,
  LedgerEntryType,
  LiveEvent,
  LostFoundItem,
  MaintenanceCategory,
  MaintenanceStatus,
  MaintenanceTicket,
  MealPlan,
  MenuItem,
  NightAuditSnapshot,
  PaymentMethod,
  PosOutlet,
  PropertyConfig,
  PurchaseOrder,
  PurchaseOrderStatus,
  RatePlanConfig,
  RoomCategoryId,
  RoomStatus,
  Salutation,
  SplitPaymentEntry,
  StaffMember,
  Vendor,
  WhatsAppDispatchLog,
} from '../types/hotel';
import {
  createBlankClientHotelState,
  createInitialAurestaState,
  HOUSEKEEPING_ATTENDANTS,
} from '../data/seedData';
import { computeRecipeStockDeductions } from '../utils/enterpriseUpgradeEngine';
import {
  drainSyncedOperations,
  enqueueOfflineOperations,
  OfflineSyncQueueItem,
  readOfflineOutboxFromStorage,
  writeOfflineOutboxToStorage,
} from '../utils/offlineAppEngine';
import {
  advanceBusinessDate,
  BOOKING_ADDONS,
  calculateBanquetEstimate,
  calculateFnbOrderTotals,
  calculateGstSplitByState,
  calculateNights,
  calculateRateWithMealPlan,
  calculateRoomBookingTotals,
  calculateRoomFolioSummary,
  computeCashierShiftSummary,
  formatTaxInvoiceNumber,
  generateBookingId,
  generateKotNumber,
  getRoomGstRate,
  numberToIndianWords,
} from '../utils/hotelLogic';
import {
  buildDailyNightAuditSummary,
  closeoutKotsAndTablesForNightAudit,
} from '../utils/nightAuditEngine';
import {
  generateConciergeCode,
  resolveConciergeDispatchRoute,
} from '../utils/qrConciergeEngine';
import {
  analyzeOperationalPrecision,
  applyDynamicYieldMultiplier,
  AutomationExecutionSummary,
  buildAutoReplenishmentPOs,
  pickBalancedAttendant,
} from '../utils/erpAutomationEngine';
import {
  auth,
  computeStateModuleFingerprints,
  ensureUserProfiles,
  fetchEncryptedKycVaultFromCloud,
  fetchPropertyFromCloud,
  FirebaseConnectionReport,
  pushDirtyModulesToCloud,
  pushFullStateSnapshotToCloud,
  saveEncryptedKycRecordToCloud,
  saveNightAuditToCloud,
  signInStaffWithGoogle,
  signOutStaff,
  subscribePropertyCloudUpdates,
  updateKycFrroStatusInCloud,
  verifyFirebaseLiveConnection,
} from '../lib/firebase';
import {
  EncryptedKycVaultRecord,
  getOrCreateVaultMasterSecrets,
  loadAllEncryptedKycRecordsLocally,
  saveEncryptedKycRecordLocally,
  sealVerifiedKycRecord,
  SensitiveKycPlaintext,
  unsealKycRecord,
} from '../lib/kycVault';
import {
  KycVerificationInput,
  KycVerificationResult,
  maskDocumentNumber,
} from '../utils/kycVerificationEngine';
import {
  countHotelRecords,
  deleteLocalDbCheckpoint,
  getLocalDbDiagnostics,
  listLocalDbCheckpoints,
  loadStateFromIndexedDb,
  LocalDbCheckpoint,
  LocalDbStats,
  requestWindowsPersistentStorage,
  saveLocalDbCheckpoint,
  saveStateToIndexedDb,
} from '../lib/localDb';
import {
  LanSyncPacket,
  mergeLanKotTicket,
} from '../utils/lanSyncEngine';

const STORAGE_KEY = 'hotel_auresta_os_state_v3';
const CHANNEL_NAME = 'hotel_auresta_os_live_sync_v3';

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export interface WhatsAppPreviewPayload {
  title: string;
  recipientName: string;
  recipientPhone: string;
  triggerType: string;
  message: string;
}

export interface ConfirmBookingInput {
  categoryId: RoomCategoryId;
  guestName: string;
  phone: string;
  email: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  selectedAddons: BookingAddon['id'][];
  specialRequests?: string;
  citizenType?: 'indian' | 'international';
  nationality?: string;
  isoCountryCode?: string;
  idProofType?: IdProofType;
  maskedIdPreview?: string;
  preVerifiedKyc?: boolean;
}

export interface FrontDeskReservationInput {
  mode: 'walkin' | 'reservation';
  roomNumber: string;
  categoryId: RoomCategoryId;
  bookingSource: BookingSource;
  mealPlan: MealPlan;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  customNightlyRate?: number;
  advancePaid: number;
  advanceMode: PaymentMethod;
  salutation: Salutation;
  guestName: string;
  phone: string;
  email: string;
  nationality: string;
  citizenType?: 'indian' | 'international';
  isoCountryCode?: string;
  idProofType: IdProofType;
  idProofNumber: string;
  kycRecord?: EncryptedKycVaultRecord;
  companyName?: string;
  companyGstin?: string;
  vipTier: GuestVipTier;
  specialRequests?: string;
}

export interface ConfirmedBookingResult {
  bookingId: string;
  roomNumber: string;
  roomName: string;
  nights: number;
  grandTotal: number;
}

export interface CreateBanquetInput {
  clientName: string;
  phone: string;
  email?: string;
  eventType: BanquetEventType;
  layoutId: BanquetLayoutId;
  date: string;
  slot: BanquetSlot;
  guestCount: number;
  cateringTier: CateringTierId;
  decorTier: DecorTierId;
  advanceReceived?: number;
  status?: 'Confirmed' | 'Inquiry';
  notes?: string;
}

interface AurestaContextValue {
  state: AurestaState;
  activeOperator: StaffMember;
  syncStatus: 'connected' | 'syncing';
  connectedTabsHint: number;
  cloudUser: User | null;
  authReady: boolean;
  cloudSyncState: 'local' | 'connecting' | 'synced' | 'error';
  cloudError: string | null;
  isOnline: boolean;
  pendingCloudModules: number;
  offlineOutbox: OfflineSyncQueueItem[];
  lastAutoSyncAt: string | null;
  autoSyncMessage: string | null;
  lastCloudLatencyMs: number | null;
  lastCloudWriteCount: number;
  remoteSyncBanner: string | null;
  dismissRemoteSyncBanner: () => void;
  // Serverless Windows Local IndexedDB Engine
  localDbStats: LocalDbStats;
  localCheckpoints: LocalDbCheckpoint[];
  createLocalCheckpoint: (label?: string) => Promise<LocalDbCheckpoint | null>;
  restoreLocalCheckpoint: (checkpointId: string) => { ok: boolean; error?: string };
  removeLocalCheckpoint: (checkpointId: string) => Promise<void>;
  lockPersistentStorage: () => Promise<boolean>;
  refreshLocalDbDiagnostics: () => Promise<void>;
  signInCloud: () => Promise<void>;
  signOutCloud: () => Promise<void>;
  syncNowToCloud: () => Promise<void>;
  flushOfflineOutbox: () => Promise<{ ok: boolean; syncedCount: number; message: string }>;
  recordOfflineTestMutation: () => void;
  pullFromCloud: () => Promise<{ ok: boolean; message: string }>;
  whatsappModal: WhatsAppPreviewPayload | null;
  openWhatsAppModal: (payload: WhatsAppPreviewPayload) => void;
  closeWhatsAppModal: () => void;
  recordWhatsAppDispatch: (payload: WhatsAppPreviewPayload) => void;
  // Commercial White-Label Property Setup, Menu/Table Master & Staff RBAC
  updatePropertyConfig: (patch: Partial<PropertyConfig>) => void;
  updateDashboardLayout: (nextLayout: HotelDashboardConfig) => void;
  addRoomToInventory: (
    roomNumber: string,
    floor: number,
    categoryId: RoomCategoryId
  ) => { ok: boolean; error?: string };
  removeRoomFromInventory: (roomNumber: string) => { ok: boolean; error?: string };
  updateRoomCategoryTariff: (categoryId: RoomCategoryId, tariff: number) => void;
  addMenuItem: (input: Omit<MenuItem, 'id'>) => { ok: boolean; error?: string };
  updateMenuItem: (
    itemId: string,
    patch: Partial<Omit<MenuItem, 'id'>>
  ) => { ok: boolean; error?: string };
  toggleMenuItemAvailability: (
    itemId: string,
    available: boolean,
    outOfStockReason?: string
  ) => void;
  updateMenuItemPrice: (itemId: string, price: number) => void;
  removeMenuItem: (itemId: string) => void;
  addDiningTable: (
    tableNumber: string,
    seats: number,
    zone: string
  ) => { ok: boolean; error?: string };
  removeDiningTable: (tableId: string) => { ok: boolean; error?: string };
  addStaffMember: (input: Omit<StaffMember, 'id' | 'lastActiveAt'>) => void;
  updateStaffVerification: (
    staffId: string,
    patch: Partial<
      Pick<
        StaffMember,
        | 'govIdType'
        | 'govIdMasked'
        | 'idVerified'
        | 'badgeCode'
        | 'signedBadgeToken'
        | 'idVerifiedAt'
        | 'baseMonthlySalaryInr'
      >
    >
  ) => void;
  toggleStaffMemberActive: (staffId: string) => void;
  setActiveOperator: (staffId: string) => void;
  importPropertyBackup: (rawJson: string) => { ok: boolean; error?: string };
  initializeBlankHotel: (config: Partial<PropertyConfig>) => void;
  // Front Office PMS & Zero-Plaintext Encrypted KYC Vault
  kycVaultRecords: EncryptedKycVaultRecord[];
  sealGuestKycRecord: (params: {
    bookingId: string;
    roomNumber: string;
    input: KycVerificationInput;
    result: KycVerificationResult;
    attachToRoom?: boolean;
  }) => Promise<EncryptedKycVaultRecord>;
  unsealGuestKycRecord: (recordId: string) => Promise<SensitiveKycPlaintext | null>;
  markFrroFormCFiled: (recordId: string) => Promise<void>;
  createRoomBooking: (input: ConfirmBookingInput) => ConfirmedBookingResult | null;
  createFrontDeskReservation: (input: FrontDeskReservationInput) => ConfirmedBookingResult | null;
  updateRoomStatus: (roomNumber: string, status: RoomStatus) => void;
  checkInRoom: (roomNumber: string, kycRecord?: EncryptedKycVaultRecord) => void;
  postCustomRoomCharge: (roomNumber: string, description: string, amount: number, gstRate: number) => void;
  recordRoomAdvance: (roomNumber: string, amount: number, paymentMode: PaymentMethod) => void;
  transferRoom: (fromRoomNumber: string, toRoomNumber: string) => boolean;
  extendRoomStay: (roomNumber: string, extraNights: number) => void;
  applyRoomDiscount: (roomNumber: string, amount: number, reason: string) => void;
  checkoutRoom: (roomNumber: string, paymentMethod: PaymentMethod) => void;
  settleRoomCheckout: (
    roomNumber: string,
    payments: SplitPaymentEntry[]
  ) => IssuedTaxInvoice | null;
  // Housekeeping & Engineering
  updateHousekeepingRecord: (roomNumber: string, patch: Partial<HousekeepingRecord>) => void;
  createMaintenanceTicket: (input: {
    roomOrArea: string;
    category: MaintenanceCategory;
    priority: MaintenanceTicket['priority'];
    description: string;
    assignedTo: string;
    estimatedCost: number;
    blockRoom?: boolean;
  }) => MaintenanceTicket;
  updateMaintenanceTicketStatus: (ticketId: string, status: MaintenanceStatus) => void;
  addLostFoundItem: (input: Omit<LostFoundItem, 'id' | 'status'>) => void;
  updateLostFoundStatus: (itemId: string, status: LostFoundItem['status']) => void;
  // QR In-Room Dining & Concierge Dispatch Engine
  submitQrInRoomDiningOrder: (input: {
    roomNumber: string;
    items: CartItem[];
    kitchenNote: string;
    guestName?: string;
  }) => KOTTicket;
  submitQrConciergeRequest: (input: {
    roomNumber: string;
    category: ConciergeCategory;
    priority?: 'Normal' | 'Urgent';
    notes: string;
    guestName?: string;
    source?: 'Room QR' | 'Front Desk';
  }) => ConciergeRequest;
  updateConciergeRequestStatus: (
    requestId: string,
    status: ConciergeStatus,
    assignedTo?: string
  ) => void;
  // POS & KDS
  fireKotOrder: (params: {
    targetType: 'table' | 'room';
    targetId: string;
    items: CartItem[];
    kitchenNote: string;
    outlet?: PosOutlet;
    captain?: string;
    discountPct?: number;
    orderSource?: 'POS Terminal' | 'Room QR';
  }) => KOTTicket;
  advanceKotStatus: (kotId: string, nextStatus: KOTStatus) => void;
  settleKotOrder: (kotId: string, paymentMethod: PaymentMethod, targetRoomNumber?: string) => void;
  // Channel Manager & Rate Plans
  toggleOtaChannel: (channelId: string, field: 'active' | 'stopSell') => void;
  updateRatePlan: (categoryId: RoomCategoryId, patch: Partial<RatePlanConfig>) => void;
  pushRatesToChannels: () => void;
  simulateOtaBooking: (channelId: string) => ConfirmedBookingResult | null;
  // Banquet & MICE
  createBanquetEvent: (input: CreateBanquetInput) => BanquetEvent;
  recordBanquetPayment: (eventId: string, amount: number, paymentMode?: PaymentMethod) => void;
  // Procurement & Inventory
  updateInventoryStock: (itemId: string, delta: number) => void;
  addInventoryItem: (input: Omit<InventoryItem, 'id' | 'lastUpdated'>) => void;
  addVendor: (input: Omit<Vendor, 'id'>) => void;
  createPurchaseOrder: (input: {
    vendorId: string;
    inventoryItemId: string;
    quantity: number;
    expectedDate: string;
  }) => PurchaseOrder | null;
  updatePoStatus: (poId: string, status: PurchaseOrderStatus) => void;
  receivePurchaseOrderGrn: (poId: string) => void;
  // Guest CRM & Corporate
  upsertGuestProfile: (input: Omit<GuestProfile, 'id'> & { id?: string }) => void;
  addCorporateAccount: (input: Omit<CorporateAccount, 'id'>) => void;
  // Night Audit, Cashier Shifts & Finance
  addLedgerEntry: (input: {
    type: LedgerEntryType;
    category: LedgerEntry['category'];
    description: string;
    paymentMode: PaymentMethod;
    baseAmount: number;
    gstRate: number;
    date?: string;
    referenceId?: string;
  }) => void;
  closeCashierShift: (input: {
    shiftName: CashierShiftRecord['shiftName'];
    cashierName: string;
    countedCash: number;
    notes: string;
  }) => CashierShiftRecord;
  runNightAudit: (
    executedBy: string,
    notes: string,
    options?: { autoSettleOpenKots?: boolean }
  ) => NightAuditSnapshot;
  // Precision Automation & Firebase Diagnostics
  runSmartAutoPilot: () => AutomationExecutionSummary;
  applyDynamicYieldRates: (deltaPct: number) => { message: string };
  verifyFirebaseCloud: () => Promise<FirebaseConnectionReport>;
  // WhatsApp & Sync
  updateWhatsAppNumbers: (ownerPhone: string, receptionPhone: string) => void;
  toggleWhatsAppTrigger: (triggerId: AurestaState['whatsappConfig']['triggers'][number]['id']) => void;
  applyLanSyncPacket: (packet: LanSyncPacket) => void;
  broadcastSyncPing: () => void;
  resetDemoData: () => void;
}

const AurestaContext = createContext<AurestaContextValue | null>(null);

function mergeWithInitialState(parsed: Partial<AurestaState>): AurestaState {
  const initial = createInitialAurestaState();
  return {
    ...initial,
    ...parsed,
    propertyConfig: parsed.propertyConfig
      ? { ...initial.propertyConfig, ...parsed.propertyConfig }
      : initial.propertyConfig,
    roomCategories:
      Array.isArray(parsed.roomCategories) && parsed.roomCategories.length > 0
        ? parsed.roomCategories
        : initial.roomCategories,
    staffMembers:
      Array.isArray(parsed.staffMembers) && parsed.staffMembers.length > 0
        ? parsed.staffMembers
        : initial.staffMembers,
    activeOperatorId: parsed.activeOperatorId ?? initial.activeOperatorId,
    businessDate: parsed.businessDate ?? initial.businessDate,
    rooms: Array.isArray(parsed.rooms) && parsed.rooms.length > 0 ? parsed.rooms : initial.rooms,
    housekeeping:
      Array.isArray(parsed.housekeeping) && parsed.housekeeping.length > 0
        ? parsed.housekeeping
        : initial.housekeeping,
    maintenanceTickets: Array.isArray(parsed.maintenanceTickets)
      ? parsed.maintenanceTickets
      : initial.maintenanceTickets,
    lostAndFound: Array.isArray(parsed.lostAndFound) ? parsed.lostAndFound : initial.lostAndFound,
    conciergeRequests: Array.isArray(parsed.conciergeRequests)
      ? parsed.conciergeRequests
      : initial.conciergeRequests,
    menuItems:
      Array.isArray(parsed.menuItems) && parsed.menuItems.length > 0
        ? parsed.menuItems
        : initial.menuItems,
    tables: Array.isArray(parsed.tables) && parsed.tables.length > 0 ? parsed.tables : initial.tables,
    kots: Array.isArray(parsed.kots) ? parsed.kots : initial.kots,
    settledOrders: Array.isArray(parsed.settledOrders) ? parsed.settledOrders : initial.settledOrders,
    channels:
      Array.isArray(parsed.channels) && parsed.channels.length > 0 ? parsed.channels : initial.channels,
    ratePlans:
      Array.isArray(parsed.ratePlans) && parsed.ratePlans.length > 0 ? parsed.ratePlans : initial.ratePlans,
    banquetEvents: Array.isArray(parsed.banquetEvents) ? parsed.banquetEvents : initial.banquetEvents,
    inventory:
      Array.isArray(parsed.inventory) && parsed.inventory.length > 0 ? parsed.inventory : initial.inventory,
    vendors: Array.isArray(parsed.vendors) && parsed.vendors.length > 0 ? parsed.vendors : initial.vendors,
    purchaseOrders: Array.isArray(parsed.purchaseOrders)
      ? parsed.purchaseOrders
      : initial.purchaseOrders,
    guestProfiles: Array.isArray(parsed.guestProfiles) ? parsed.guestProfiles : initial.guestProfiles,
    corporateAccounts: Array.isArray(parsed.corporateAccounts)
      ? parsed.corporateAccounts
      : initial.corporateAccounts,
    ledgerEntries: Array.isArray(parsed.ledgerEntries) ? parsed.ledgerEntries : initial.ledgerEntries,
    nightAudits: Array.isArray(parsed.nightAudits) ? parsed.nightAudits : initial.nightAudits,
    issuedInvoices: Array.isArray(parsed.issuedInvoices)
      ? parsed.issuedInvoices
      : initial.issuedInvoices,
    cashierShifts: Array.isArray(parsed.cashierShifts)
      ? parsed.cashierShifts
      : initial.cashierShifts,
    liveEvents: Array.isArray(parsed.liveEvents) ? parsed.liveEvents : initial.liveEvents,
    whatsappConfig: parsed.whatsappConfig?.triggers
      ? parsed.whatsappConfig
      : initial.whatsappConfig,
    bookingSequence:
      typeof parsed.bookingSequence === 'number' &&
      Number.isFinite(parsed.bookingSequence) &&
      parsed.bookingSequence >= 1
        ? parsed.bookingSequence
        : initial.bookingSequence,
    kotSequence:
      typeof parsed.kotSequence === 'number' &&
      Number.isFinite(parsed.kotSequence) &&
      parsed.kotSequence >= 1
        ? parsed.kotSequence
        : initial.kotSequence,
    invoiceSequence:
      typeof parsed.invoiceSequence === 'number' &&
      Number.isFinite(parsed.invoiceSequence) &&
      parsed.invoiceSequence >= 1
        ? parsed.invoiceSequence
        : initial.invoiceSequence,
    conciergeSequence:
      typeof parsed.conciergeSequence === 'number' &&
      Number.isFinite(parsed.conciergeSequence) &&
      parsed.conciergeSequence >= 0
        ? parsed.conciergeSequence
        : initial.conciergeSequence,
  };
}

function loadStateFromStorage(): AurestaState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialAurestaState();
    const parsed = JSON.parse(raw) as Partial<AurestaState>;
    if (!parsed || typeof parsed !== 'object') {
      return createInitialAurestaState();
    }
    return mergeWithInitialState(parsed);
  } catch {
    return createInitialAurestaState();
  }
}

export function AurestaProvider({
  children,
  demoSandbox = false,
  demoHotelName,
}: {
  children: React.ReactNode;
  demoSandbox?: boolean;
  demoHotelName?: string;
}) {
  const [state, setState] = useState<AurestaState>(() => {
    if (!demoSandbox) return loadStateFromStorage();
    const seeded = createInitialAurestaState();
    return demoHotelName?.trim()
      ? {
          ...seeded,
          propertyConfig: { ...seeded.propertyConfig, hotelName: demoHotelName.trim() },
        }
      : seeded;
  });
  const [syncStatus, setSyncStatus] = useState<'connected' | 'syncing'>('connected');
  const [connectedTabsHint, setConnectedTabsHint] = useState<number>(1);
  const [whatsappModal, setWhatsappModal] = useState<WhatsAppPreviewPayload | null>(null);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncState, setCloudSyncState] = useState<'local' | 'connecting' | 'synced' | 'error'>('local');
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCloudModules, setPendingCloudModules] = useState<number>(0);
  const [offlineOutbox, setOfflineOutbox] = useState<OfflineSyncQueueItem[]>(() =>
    demoSandbox ? [] : readOfflineOutboxFromStorage()
  );
  const [lastAutoSyncAt, setLastAutoSyncAt] = useState<string | null>(null);
  const [autoSyncMessage, setAutoSyncMessage] = useState<string | null>(null);
  const offlineOutboxRef = useRef<OfflineSyncQueueItem[]>(offlineOutbox);
  const autoSyncToastTimerRef = useRef<number | null>(null);
  const [lastCloudLatencyMs, setLastCloudLatencyMs] = useState<number | null>(null);
  const [lastCloudWriteCount, setLastCloudWriteCount] = useState<number>(0);
  const [remoteSyncBanner, setRemoteSyncBanner] = useState<string | null>(null);
  const [localCheckpoints, setLocalCheckpoints] = useState<LocalDbCheckpoint[]>([]);
  const [kycVaultRecords, setKycVaultRecords] = useState<EncryptedKycVaultRecord[]>([]);
  const [localDbStats, setLocalDbStats] = useState<LocalDbStats>(() => ({
    engine: typeof window !== 'undefined' && 'indexedDB' in window ? 'IndexedDB + Local Mirror' : 'LocalStorage Fallback',
    dbName: 'HotelOS_LocalServerlessDB',
    ready: typeof window !== 'undefined' && 'indexedDB' in window,
    persistentGranted: false,
    estimatedUsageBytes: 0,
    estimatedQuotaBytes: 256 * 1024 * 1024,
    totalRecords: countHotelRecords(state),
    lastSavedAt: state.lastSyncedAt || null,
    checkpointCount: 0,
    encryptedAtRest: typeof window !== 'undefined' && 'crypto' in window && Boolean(window.crypto?.subtle),
  }));

  const channelRef = useRef<BroadcastChannel | null>(null);
  const isRemoteUpdateRef = useRef(false);
  const cloudRevisionRef = useRef(1);
  const cloudDebounceRef = useRef<number | null>(null);
  const retryCountRef = useRef<number>(0);
  const syncedFingerprintsRef = useRef<Record<string, string>>(
    computeStateModuleFingerprints(state)
  );
  const dirtyModulesRef = useRef<Set<string>>(new Set());
  const latestStateRef = useRef<AurestaState>(state);
  latestStateRef.current = state;

  const showSyncBanner = (msg: string) => {
    setRemoteSyncBanner(msg);
    window.setTimeout(() => {
      setRemoteSyncBanner((curr) => (curr === msg ? null : curr));
    }, 4200);
  };

  const dismissRemoteSyncBanner = () => setRemoteSyncBanner(null);

  const activeOperator = useMemo<StaffMember>(() => {
    return (
      state.staffMembers.find((s) => s.id === state.activeOperatorId) ??
      state.staffMembers[0] ?? {
        id: 'staff-gm',
        fullName: 'General Manager',
        email: 'gm@hotel.local',
        role: 'GM / Owner',
        department: 'Management',
        active: true,
        lastActiveAt: 'Now',
      }
    );
  }, [state.staffMembers, state.activeOperatorId]);

  // Serverless Local IndexedDB Hydration & Persistent Storage Lock (Runs 100% Free & Offline on Windows)
  useEffect(() => {
    if (demoSandbox) return;
    let cancelled = false;
    const initLocalDb = async () => {
      try {
        const persisted = await requestWindowsPersistentStorage();
        const stored = await loadStateFromIndexedDb();
        let activeState = latestStateRef.current;
        if (!cancelled && stored) {
          const merged = mergeWithInitialState(stored);
          activeState = merged;
          isRemoteUpdateRef.current = true;
          setState(merged);
          syncedFingerprintsRef.current = computeStateModuleFingerprints(merged);
          try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
          } catch {
            // ignore quota
          }
          isRemoteUpdateRef.current = false;
        } else if (!cancelled) {
          await saveStateToIndexedDb(activeState);
        }
        const [diag, cps, localKyc] = await Promise.all([
          getLocalDbDiagnostics(activeState),
          listLocalDbCheckpoints(),
          loadAllEncryptedKycRecordsLocally(),
        ]);
        if (!cancelled) {
          setLocalCheckpoints(cps);
          setKycVaultRecords(localKyc);
          setLocalDbStats({ ...diag, persistentGranted: diag.persistentGranted || persisted });
        }
      } catch {
        // IndexedDB fallback handled gracefully
      }
    };
    void initLocalDb();
    return () => {
      cancelled = true;
    };
  }, [demoSandbox]);

  // Hydrate encrypted KYC records from Firestore kycVault when authenticated
  useEffect(() => {
    if (demoSandbox || !authReady || !cloudUser?.uid || !cloudUser.emailVerified) return;
    let cancelled = false;
    void (async () => {
      try {
        const cloudKyc = await fetchEncryptedKycVaultFromCloud(
          latestStateRef.current.propertyConfig.propertyId
        );
        if (cancelled || cloudKyc.length === 0) return;
        setKycVaultRecords((prev) => {
          const map = new Map<string, EncryptedKycVaultRecord>();
          for (const rec of [...cloudKyc, ...prev]) {
            if (!map.has(rec.id)) map.set(rec.id, rec);
          }
          return Array.from(map.values()).sort(
            (a, b) => Date.parse(b.verifiedAt) - Date.parse(a.verifiedAt)
          );
        });
      } catch {
        // Handled cleanly via local encrypted vault
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [demoSandbox, authReady, cloudUser]);

  const sealGuestKycRecord = async (params: {
    bookingId: string;
    roomNumber: string;
    input: KycVerificationInput;
    result: KycVerificationResult;
    attachToRoom?: boolean;
  }): Promise<EncryptedKycVaultRecord> => {
    const secrets = await getOrCreateVaultMasterSecrets();
    const record = await sealVerifiedKycRecord({
      bookingId: params.bookingId,
      roomNumber: params.roomNumber,
      input: params.input,
      result: params.result,
      verifiedBy: activeOperator.fullName,
      masterSecretHex: secrets.masterSecretHex,
      pepperHex: secrets.pepperHex,
    });

    if (!demoSandbox) {
      await saveEncryptedKycRecordLocally(record);
    }
    setKycVaultRecords((prev) => [record, ...prev.filter((r) => r.id !== record.id)]);

    // Sync ciphertext envelope to isolated Firestore /kycVault subcollection when signed in
    if (!demoSandbox && auth.currentUser?.uid && auth.currentUser.emailVerified) {
      void saveEncryptedKycRecordToCloud(
        latestStateRef.current.propertyConfig.propertyId,
        record
      ).catch(() => {
        // Already safely encrypted in isolated IndexedDB vault
      });
    }

    if (params.attachToRoom) {
      commitState((prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.number === params.roomNumber && r.currentGuest
            ? {
                ...r,
                currentGuest: {
                  ...r.currentGuest,
                  citizenType: record.citizenType,
                  nationality: record.nationality,
                  isoCountryCode: record.isoCountryCode,
                  idProofType: record.documentType,
                  idProofNumber: record.maskedNumber,
                  kycStatus: 'verified',
                  kycVaultRecordId: record.id,
                  kycScore: record.verificationScore,
                  kycVerifiedAt: record.verifiedAt,
                  kycVerifiedBy: record.verifiedBy,
                  documentExpiry: record.documentExpiry,
                  visaCategory: record.visaCategory,
                  visaExpiry: record.visaExpiry,
                  portOfEntry: record.portOfEntry,
                  frroStatus: record.frroStatus,
                  mrzVerified: record.mrzVerified,
                },
              }
            : r
        ),
        liveEvents: pushEvent(
          prev.liveEvents,
          'Front Desk',
          `KYC Sealed (AES-256-GCM) · Room ${params.roomNumber}`,
          `${record.guestName} · ${record.documentType} (${record.maskedNumber}) verified ${record.verificationScore}/100`
        ),
      }));
    }

    return record;
  };

  const unsealGuestKycRecord = async (recordId: string): Promise<SensitiveKycPlaintext | null> => {
    const rec = kycVaultRecords.find((r) => r.id === recordId);
    if (!rec) return null;
    if (activeOperator.role !== 'GM / Owner' && activeOperator.role !== 'Front Office') {
      return null;
    }
    const secrets = await getOrCreateVaultMasterSecrets();
    return unsealKycRecord(rec, secrets.masterSecretHex);
  };

  const markFrroFormCFiled = async (recordId: string): Promise<void> => {
    const existingRec = kycVaultRecords.find((r) => r.id === recordId);
    if (!existingRec) return;
    const updated: EncryptedKycVaultRecord = { ...existingRec, frroStatus: 'filed' };
    await saveEncryptedKycRecordLocally(updated);
    setKycVaultRecords((prev) => prev.map((r) => (r.id === recordId ? updated : r)));

    if (auth.currentUser?.uid && auth.currentUser.emailVerified) {
      void updateKycFrroStatusInCloud(
        latestStateRef.current.propertyConfig.propertyId,
        recordId,
        'filed',
        updated.status
      ).catch(() => {
        // Local encrypted state already updated
      });
    }

    commitState((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) =>
        r.currentGuest?.kycVaultRecordId === recordId
          ? { ...r, currentGuest: { ...r.currentGuest, frroStatus: 'filed' } }
          : r
      ),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Front Desk',
        `FRRO Form C Filed · Room ${existingRec.roomNumber}`,
        `${existingRec.guestName} (${existingRec.nationality}) marked filed with FRRO`
      ),
    }));
  };

  const refreshLocalDbDiagnostics = async () => {
    const [diag, cps] = await Promise.all([
      getLocalDbDiagnostics(latestStateRef.current),
      listLocalDbCheckpoints(),
    ]);
    setLocalCheckpoints(cps);
    setLocalDbStats(diag);
  };

  const lockPersistentStorage = async (): Promise<boolean> => {
    const ok = await requestWindowsPersistentStorage();
    await refreshLocalDbDiagnostics();
    return ok;
  };

  const createLocalCheckpoint = async (label?: string): Promise<LocalDbCheckpoint | null> => {
    const snap = latestStateRef.current;
    const title = label?.trim() || `Manual Checkpoint · Biz ${snap.businessDate}`;
    const saved = await saveLocalDbCheckpoint(snap, title);
    await refreshLocalDbDiagnostics();
    return saved;
  };

  const persistSnapshotLocally = (next: AurestaState) => {
    latestStateRef.current = next;
    if (demoSandbox) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // storage quota fallback — IndexedDB handles multi-gigabyte storage cleanly
    }
    void saveStateToIndexedDb(next).then((res) => {
      if (res.ok) {
        setLocalDbStats((curr) => ({
          ...curr,
          ready: true,
          totalRecords: countHotelRecords(next),
          lastSavedAt: next.lastSyncedAt || res.savedAt,
          estimatedUsageBytes: Math.max(curr.estimatedUsageBytes, res.sizeBytes),
        }));
      }
    });
  };

  const restoreLocalCheckpoint = (checkpointId: string): { ok: boolean; error?: string } => {
    const found = localCheckpoints.find((c) => c.id === checkpointId);
    if (!found) {
      return { ok: false, error: 'Checkpoint not found in local IndexedDB.' };
    }
    const merged = mergeWithInitialState(found.snapshot);
    persistSnapshotLocally(merged);
    setState(merged);
    channelRef.current?.postMessage({ type: 'STATE_SYNC', payload: merged });
    scheduleCloudPush(merged);
    showSyncBanner(`Restored local database checkpoint: ${found.label}`);
    return { ok: true };
  };

  const removeLocalCheckpoint = async (checkpointId: string): Promise<void> => {
    await deleteLocalDbCheckpoint(checkpointId);
    await refreshLocalDbDiagnostics();
  };

  // Firebase Auth Readiness Gate
  useEffect(() => {
    if (demoSandbox) return;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (!user) {
        setCloudSyncState('local');
        setCloudError(null);
      }
    });
    return unsubscribe;
  }, [demoSandbox]);

  // Multi-Desk Real-Time Firestore Subscription (strictly gated on authReady & verified user)
  const cloudUid = cloudUser?.uid ?? null;
  const cloudVerified = Boolean(cloudUser?.emailVerified);
  const activePropertyId = state.propertyConfig.propertyId || 'default-property';

  useEffect(() => {
    if (demoSandbox || !authReady || !cloudUid || !cloudVerified || !cloudUser) return;
    let unsub: (() => void) | null = null;
    let cancelled = false;

    const bootstrapCloud = async () => {
      setCloudSyncState('connecting');
      setCloudError(null);
      try {
        await ensureUserProfiles(cloudUser, activePropertyId);
        const existingRemote = await fetchPropertyFromCloud(activePropertyId);
        if (cancelled) return;
        if (existingRemote) {
          isRemoteUpdateRef.current = true;
          setState((prev) => {
            const merged = mergeWithInitialState({ ...prev, ...existingRemote });
            latestStateRef.current = merged;
            syncedFingerprintsRef.current = computeStateModuleFingerprints(merged);
            dirtyModulesRef.current.clear();
            setPendingCloudModules(0);
            persistSnapshotLocally(merged);
            return merged;
          });
          queueMicrotask(() => {
            isRemoteUpdateRef.current = false;
          });
        } else {
          cloudRevisionRef.current += 1;
          const res = await pushFullStateSnapshotToCloud(
            activePropertyId,
            latestStateRef.current,
            cloudRevisionRef.current
          );
          syncedFingerprintsRef.current = computeStateModuleFingerprints(latestStateRef.current);
          dirtyModulesRef.current.clear();
          setPendingCloudModules(0);
          setLastCloudLatencyMs(res.durationMs);
          setLastCloudWriteCount(res.writtenCount);
        }

        if (cancelled) return;
        unsub = subscribePropertyCloudUpdates(activePropertyId, (patch, updatedByUid) => {
          if (updatedByUid && updatedByUid === cloudUid) return;
          isRemoteUpdateRef.current = true;
          setState((prev) => {
            const merged = mergeWithInitialState({ ...prev, ...patch });
            latestStateRef.current = merged;
            syncedFingerprintsRef.current = computeStateModuleFingerprints(merged);
            persistSnapshotLocally(merged);
            return merged;
          });
          queueMicrotask(() => {
            isRemoteUpdateRef.current = false;
          });
          showSyncBanner('Live update received from another hotel desk via Firebase.');
        });
        setCloudSyncState('synced');
      } catch (err) {
        if (!cancelled) {
          setCloudSyncState('error');
          setCloudError(err instanceof Error ? err.message : 'Cloud sync unavailable.');
        }
      }
    };

    void bootstrapCloud();
    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
  }, [demoSandbox, authReady, cloudUid, cloudVerified, cloudUser, activePropertyId]);

  useEffect(() => {
    if (demoSandbox) return;
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channelRef.current = channel;

      channel.onmessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data || typeof data !== 'object') return;
        if (data.type === 'STATE_SYNC' && data.payload) {
          const merged = mergeWithInitialState(data.payload as Partial<AurestaState>);
          latestStateRef.current = merged;
          setState(merged);
          setSyncStatus('syncing');
          window.setTimeout(() => setSyncStatus('connected'), 450);
        } else if (data.type === 'PING') {
          channel.postMessage({ type: 'PONG' });
          setConnectedTabsHint((prev) => Math.max(2, prev));
        } else if (data.type === 'PONG') {
          setConnectedTabsHint((prev) => Math.max(2, prev));
        }
      };

      channel.postMessage({ type: 'PING' });

      return () => {
        channel.close();
        channelRef.current = null;
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const merged = mergeWithInitialState(JSON.parse(e.newValue) as Partial<AurestaState>);
          latestStateRef.current = merged;
          setState(merged);
        } catch {
          // ignore malformed storage update
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [demoSandbox]);

  const flushDirtyModules = async (forceFull = false) => {
    if (!auth.currentUser?.uid || !auth.currentUser?.emailVerified) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCloudSyncState('error');
      setCloudError('Offline mode: changes saved locally and queued for instant Firebase sync.');
      return;
    }

    const snapshot = latestStateRef.current;
    const currentFingerprints = computeStateModuleFingerprints(snapshot);
    const dirty = new Set<string>(dirtyModulesRef.current);

    if (forceFull) {
      Object.keys(currentFingerprints).forEach((k) => dirty.add(k));
    } else {
      for (const [key, hash] of Object.entries(currentFingerprints)) {
        if (syncedFingerprintsRef.current[key] !== hash) {
          dirty.add(key);
        }
      }
    }

    if (dirty.size === 0) {
      setCloudSyncState('synced');
      setPendingCloudModules(0);
      return;
    }

    setCloudSyncState('connecting');
    try {
      cloudRevisionRef.current += 1;
      const res = await pushDirtyModulesToCloud(
        snapshot.propertyConfig.propertyId || 'default-property',
        snapshot,
        cloudRevisionRef.current,
        dirty
      );
      syncedFingerprintsRef.current = currentFingerprints;
      dirtyModulesRef.current.clear();
      retryCountRef.current = 0;
      setPendingCloudModules(0);
      setOfflineOutbox((prev) => {
        const drained = drainSyncedOperations(prev);
        offlineOutboxRef.current = drained;
        writeOfflineOutboxToStorage(drained);
        return drained;
      });
      setLastAutoSyncAt(nowTimeLabel());
      setLastCloudLatencyMs(res.durationMs);
      setLastCloudWriteCount(res.writtenCount);
      setCloudSyncState('synced');
      setCloudError(null);
      if (forceFull) {
        showSyncBanner(`Synced ${res.writtenCount} department module(s) to Firebase in ${res.durationMs}ms.`);
      }
    } catch (err) {
      setCloudSyncState('error');
      setCloudError(err instanceof Error ? err.message : 'Failed to push update to cloud.');
      // Exponential backoff retry up to 3 attempts for 24x7 resilience
      if (retryCountRef.current < 3) {
        retryCountRef.current += 1;
        const backoffMs = retryCountRef.current === 1 ? 2500 : retryCountRef.current === 2 ? 6000 : 14000;
        cloudDebounceRef.current = window.setTimeout(() => {
          void flushDirtyModules(false);
        }, backoffMs);
      }
    }
  };

  const announceAutoSync = (msg: string) => {
    setAutoSyncMessage(msg);
    if (autoSyncToastTimerRef.current) {
      window.clearTimeout(autoSyncToastTimerRef.current);
    }
    autoSyncToastTimerRef.current = window.setTimeout(() => {
      setAutoSyncMessage(null);
    }, 4800);
  };

  const updateOfflineOutbox = (updater: (prev: OfflineSyncQueueItem[]) => OfflineSyncQueueItem[]) => {
    setOfflineOutbox((prev) => {
      const next = updater(prev);
      offlineOutboxRef.current = next;
      writeOfflineOutboxToStorage(next);
      return next;
    });
  };

  const flushOfflineOutbox = async (): Promise<{ ok: boolean; syncedCount: number; message: string }> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return {
        ok: false,
        syncedCount: 0,
        message: 'Device is offline. Queued updates will auto-sync as soon as internet returns.',
      };
    }

    const pendingItems = offlineOutboxRef.current;
    const queuedCount = Math.max(pendingItems.length, dirtyModulesRef.current.size);

    // Ensure IndexedDB local snapshot is durably flushed first
    await saveStateToIndexedDb(latestStateRef.current);

    if (auth.currentUser?.uid && auth.currentUser?.emailVerified) {
      await flushDirtyModules(true);
      const msg =
        queuedCount > 0
          ? `Auto-synced ${queuedCount} offline update(s) to Firebase Cloud.`
          : 'Synced latest property state to Firebase Cloud.';
      announceAutoSync(msg);
      return { ok: true, syncedCount: queuedCount, message: msg };
    }

    // Standalone local-first mode (no Firebase Auth session yet): verify & clear device outbox cleanly
    updateOfflineOutbox((prev) => drainSyncedOperations(prev));
    dirtyModulesRef.current.clear();
    setPendingCloudModules(0);
    setLastAutoSyncAt(nowTimeLabel());
    const msg =
      queuedCount > 0
        ? `Verified & synced ${queuedCount} offline queue item(s) to device vault.`
        : 'Device vault is up to date.';
    announceAutoSync(msg);
    return { ok: true, syncedCount: queuedCount, message: msg };
  };

  const recordOfflineTestMutation = () => {
    const label = typeof navigator !== 'undefined' && !navigator.onLine
      ? 'Offline check-in / KOT verification entry queued on device'
      : 'Manual sync queue verification entry queued';
    updateOfflineOutbox((prev) => enqueueOfflineOperations(prev, ['rooms'], label));
    dirtyModulesRef.current.add('rooms');
    setPendingCloudModules(dirtyModulesRef.current.size);
  };

  // Monitor browser online/offline transitions + tab resume for automatic offline-to-online sync
  useEffect(() => {
    if (demoSandbox) return;
    const handleOnline = () => {
      setIsOnline(true);
      const queuedCount = Math.max(offlineOutboxRef.current.length, dirtyModulesRef.current.size);
      if (queuedCount > 0) {
        void flushOfflineOutbox();
      } else if (auth.currentUser?.emailVerified) {
        void flushDirtyModules(false);
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        navigator.onLine &&
        (offlineOutboxRef.current.length > 0 || dirtyModulesRef.current.size > 0)
      ) {
        void flushOfflineOutbox();
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [demoSandbox]);

  // Warn before accidentally closing browser tab if live cloud writes are still flushing
  useEffect(() => {
    if (demoSandbox) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pendingCloudModules > 0 && auth.currentUser?.emailVerified) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [demoSandbox, pendingCloudModules]);

  const scheduleCloudPush = (nextState: AurestaState) => {
    const currentFingerprints = computeStateModuleFingerprints(nextState);
    const newlyChangedKeys: string[] = [];
    for (const [key, hash] of Object.entries(currentFingerprints)) {
      if (syncedFingerprintsRef.current[key] !== hash) {
        dirtyModulesRef.current.add(key);
        newlyChangedKeys.push(key);
      }
    }
    setPendingCloudModules(dirtyModulesRef.current.size);

    // If offline, record every changed department module into the persistent offline outbox
    if (typeof navigator !== 'undefined' && !navigator.onLine && newlyChangedKeys.length > 0) {
      updateOfflineOutbox((prev) => enqueueOfflineOperations(prev, newlyChangedKeys));
      return;
    }

    if (!auth.currentUser?.uid || !auth.currentUser?.emailVerified) return;
    if (cloudDebounceRef.current) {
      window.clearTimeout(cloudDebounceRef.current);
    }
    // Fast 1100ms differential coalescing for snappy 24x7 multi-desk updates
    cloudDebounceRef.current = window.setTimeout(() => {
      void flushDirtyModules(false);
    }, 1100);
  };

  const commitState = (updater: (prev: AurestaState) => AurestaState) => {
    const isRemote = isRemoteUpdateRef.current;
    isRemoteUpdateRef.current = false;
    const next: AurestaState = {
      ...updater(latestStateRef.current),
      lastSyncedAt: nowTimeLabel(),
    };
    latestStateRef.current = next;
    setState(next);
    if (demoSandbox) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // storage quota fallback — IndexedDB handles multi-gigabyte storage cleanly
    }
    void saveStateToIndexedDb(next).then((res) => {
      if (res.ok) {
        setLocalDbStats((curr) => ({
          ...curr,
          ready: true,
          totalRecords: countHotelRecords(next),
          lastSavedAt: next.lastSyncedAt,
          estimatedUsageBytes: Math.max(curr.estimatedUsageBytes, res.sizeBytes),
        }));
      }
    });
    if (!isRemote) {
      setSyncStatus('syncing');
      channelRef.current?.postMessage({ type: 'STATE_SYNC', payload: next });
      scheduleCloudPush(next);
      window.setTimeout(() => setSyncStatus('connected'), 320);
    }
  };

  const signInCloud = async () => {
    setCloudSyncState('connecting');
    setCloudError(null);
    try {
      await signInStaffWithGoogle();
    } catch (err) {
      setCloudSyncState('error');
      setCloudError(err instanceof Error ? err.message : 'Google Sign-In cancelled.');
    }
  };

  const signOutCloud = async () => {
    if (cloudDebounceRef.current) window.clearTimeout(cloudDebounceRef.current);
    await signOutStaff();
    setCloudSyncState('local');
    setCloudError(null);
  };

  const syncNowToCloud = async () => {
    if (cloudDebounceRef.current) window.clearTimeout(cloudDebounceRef.current);
    await flushDirtyModules(true);
  };

  const pullFromCloud = async (): Promise<{ ok: boolean; message: string }> => {
    if (!auth.currentUser?.uid || !auth.currentUser?.emailVerified) {
      return { ok: false, message: 'Sign in with a verified Google staff account to pull from Firestore.' };
    }
    setCloudSyncState('connecting');
    try {
      const startedAt = performance.now();
      const propId = latestStateRef.current.propertyConfig.propertyId || 'default-property';
      const cloudPartial = await fetchPropertyFromCloud(propId);
      if (!cloudPartial) {
        setCloudSyncState('synced');
        return { ok: false, message: 'No cloud snapshot found yet. Click Push to Cloud first.' };
      }
      const merged = mergeWithInitialState({ ...latestStateRef.current, ...cloudPartial });
      syncedFingerprintsRef.current = computeStateModuleFingerprints(merged);
      dirtyModulesRef.current.clear();
      setPendingCloudModules(0);
      setLastCloudLatencyMs(Math.max(1, Math.round(performance.now() - startedAt)));
      persistSnapshotLocally(merged);
      setState(merged);
      channelRef.current?.postMessage({ type: 'STATE_SYNC', payload: merged });
      setCloudSyncState('synced');
      setCloudError(null);
      showSyncBanner('Pulled latest live hotel snapshot from Firebase Firestore.');
      return { ok: true, message: 'Pulled latest live property data from Firebase Firestore.' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to pull from Firebase.';
      setCloudSyncState('error');
      setCloudError(message);
      return { ok: false, message };
    }
  };

  const verifyFirebaseCloud = async (): Promise<FirebaseConnectionReport> => {
    const propId = latestStateRef.current.propertyConfig.propertyId || 'default-property';
    return verifyFirebaseLiveConnection(propId);
  };

  const runSmartAutoPilot = (): AutomationExecutionSummary => {
    const snapshot = latestStateRef.current;
    const report = analyzeOperationalPrecision(snapshot);

    const hkStaffNames = snapshot.staffMembers
      .filter((s) => s.active && s.role === 'Housekeeping')
      .map((s) => s.fullName);
    const autoPOs = buildAutoReplenishmentPOs(snapshot, Date.now());
    const readyKotIds = new Set(report.readyRoomKotsToPost.map((k) => k.id));
    const roomKotsAmountPosted = report.unbilledRoomKotValue;
    const newReqIds = new Set(report.newConciergeRequests.map((r) => r.id));

    const summary: AutomationExecutionSummary = {
      housekeepingDispatched: report.pendingDirtyRoomNumbers.length,
      purchaseOrdersRaised: autoPOs.length,
      roomKotsPosted: report.readyRoomKotsToPost.length,
      roomKotsAmountPosted,
      conciergeDispatched: report.newConciergeRequests.length,
      totalActionsExecuted:
        report.pendingDirtyRoomNumbers.length +
        autoPOs.length +
        report.readyRoomKotsToPost.length +
        report.newConciergeRequests.length,
      summaryLine: '',
    };

    const parts: string[] = [];
    if (summary.housekeepingDispatched > 0) {
      parts.push(`${summary.housekeepingDispatched} dirty room(s) dispatched`);
    }
    if (summary.purchaseOrdersRaised > 0) {
      parts.push(`${summary.purchaseOrdersRaised} low-stock PO(s) raised`);
    }
    if (summary.roomKotsPosted > 0) {
      parts.push(`${summary.roomKotsPosted} room KOT(s) posted to folios`);
    }
    if (summary.conciergeDispatched > 0) {
      parts.push(`${summary.conciergeDispatched} QR request(s) assigned`);
    }
    summary.summaryLine =
      parts.length > 0
        ? `Auto-Pilot executed: ${parts.join(' · ')}.`
        : 'All departments are already balanced — zero pending automations.';

    if (summary.totalActionsExecuted === 0) {
      return summary;
    }

    commitState((prev) => {
      // 1. Dispatch all dirty rooms to least-loaded HK attendants (In Progress)
      const nextHk = [...prev.housekeeping];
      for (const roomNo of report.pendingDirtyRoomNumbers) {
        const assignedAttendant = pickBalancedAttendant(nextHk, hkStaffNames);
        const existingIdx = nextHk.findIndex((h) => h.roomNumber === roomNo);
        if (existingIdx >= 0) {
          nextHk[existingIdx] = {
            ...nextHk[existingIdx],
            attendant: assignedAttendant,
            cleanState: 'In Progress',
            priority: 'High VIP',
            notes: `Auto-dispatched to ${assignedAttendant} at ${nowTimeLabel()}`,
          };
        } else {
          nextHk.push({
            roomNumber: roomNo,
            attendant: assignedAttendant,
            priority: 'High VIP',
            cleanState: 'In Progress',
            linenChanged: false,
            minibarChecked: false,
            amenitiesRestocked: false,
            lastCleanedAt: nowTimeLabel(),
            notes: `Auto-dispatched to ${assignedAttendant}`,
          });
        }
      }

      // 2. Auto-post ready/served room KOTs directly to their occupied room folios with exact 5% GST
      const kotsByRoom = new Map<string, KOTTicket[]>();
      for (const kot of report.readyRoomKotsToPost) {
        const list = kotsByRoom.get(kot.targetId) ?? [];
        list.push(kot);
        kotsByRoom.set(kot.targetId, list);
      }
      const nextRooms = prev.rooms.map((room) => {
        const roomKots = kotsByRoom.get(room.number);
        if (!roomKots || !room.currentGuest) return room;
        const addedCharges: FolioCharge[] = roomKots.map((kot) => {
          const taxable = Math.max(0, kot.subtotal - (kot.discountAmount ?? 0));
          return {
            id: `fc-auto-kot-${kot.id}`,
            date: prev.businessDate,
            description: `Auto-Posted ${kot.kotNumber} (${kot.orderSource ?? 'In-Room Dining'})`,
            category: 'fnb',
            amount: taxable,
            gstRate: 5,
            gstAmount: kot.gstAmount,
            total: kot.total,
          };
        });
        return {
          ...room,
          folioCharges: [...room.folioCharges, ...addedCharges],
        };
      });

      const nextKots = prev.kots.map((k) =>
        readyKotIds.has(k.id)
          ? { ...k, status: 'served' as const, settled: true, paymentMethod: 'Room Folio' as const }
          : k
      );

      // 3. Auto-assign new QR Concierge requests to balanced department staff
      const nextConcierge = prev.conciergeRequests.map((req) => {
        if (!newReqIds.has(req.id)) return req;
        const route = resolveConciergeDispatchRoute(req.category);
        const assigned =
          route.department === 'Housekeeping'
            ? pickBalancedAttendant(nextHk, hkStaffNames)
            : route.assignedTo;
        return {
          ...req,
          department: route.department,
          assignedTo: assigned,
          status: 'Dispatched' as const,
        };
      });

      // 4. Append Auto-Generated Approved Purchase Orders
      const nextPos = [...autoPOs, ...prev.purchaseOrders];

      return {
        ...prev,
        rooms: nextRooms,
        housekeeping: nextHk,
        kots: nextKots,
        conciergeRequests: nextConcierge,
        purchaseOrders: nextPos,
        liveEvents: pushEvent(
          prev.liveEvents,
          'Front Desk',
          'Smart Auto-Pilot Completed',
          summary.summaryLine,
          summary.roomKotsAmountPosted > 0 ? summary.roomKotsAmountPosted : undefined
        ),
      };
    });

    return summary;
  };

  const applyDynamicYieldRates = (deltaPct: number): { message: string } => {
    if (!Number.isFinite(deltaPct) || deltaPct === 0) {
      return { message: 'Rates are already at optimal parity (0% change).' };
    }
    const directionLabel = deltaPct > 0 ? `+${deltaPct}% Surge` : `${deltaPct}% Booster`;
    const categoryCount = latestStateRef.current.roomCategories.length;
    const message = `Dynamic Yield Applied (${directionLabel}): updated BAR across ${categoryCount} suite categories (rounded to ₹50) and synced active OTA channels.`;
    commitState((prev) => {
      const nextCategories = applyDynamicYieldMultiplier(prev.roomCategories, deltaPct);
      return {
        ...prev,
        roomCategories: nextCategories,
        channels: prev.channels.map((ch) =>
          ch.active && !ch.stopSell ? { ...ch, lastSyncedAt: nowTimeLabel() } : ch
        ),
        liveEvents: pushEvent(
          prev.liveEvents,
          'Channels',
          `Dynamic Yield Applied (${directionLabel})`,
          message
        ),
      };
    });
    return { message };
  };

  const pushEvent = (
    events: LiveEvent[],
    module: LiveEvent['module'],
    title: string,
    detail: string,
    amount?: number
  ): LiveEvent[] => {
    const entry: LiveEvent = {
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowTimeLabel(),
      module,
      title,
      detail,
      amount,
    };
    return [entry, ...events].slice(0, 40);
  };

  const upsertGuestInList = (
    profiles: GuestProfile[],
    data: {
      salutation?: Salutation;
      fullName: string;
      phone: string;
      email: string;
      nationality?: string;
      idProofType?: IdProofType;
      idProofNumber?: string;
      vipTier?: GuestVipTier;
      companyName?: string;
      companyGstin?: string;
      spendDelta?: number;
      visitDate: string;
      preferences?: string;
    }
  ): GuestProfile[] => {
    const cleanPhone = data.phone.replace(/\D/g, '').slice(-10);
    const existing = profiles.find(
      (p) =>
        p.phone.replace(/\D/g, '').slice(-10) === cleanPhone ||
        p.fullName.toLowerCase() === data.fullName.trim().toLowerCase()
    );
    if (existing) {
      return profiles.map((p) =>
        p.id === existing.id
          ? {
              ...p,
              email: data.email || p.email,
              idProofType: data.idProofType ?? p.idProofType,
              idProofNumber: data.idProofNumber || p.idProofNumber,
              companyName: data.companyName || p.companyName,
              companyGstin: data.companyGstin || p.companyGstin,
              vipTier: data.vipTier ?? p.vipTier,
              totalStays: p.totalStays + 1,
              lifetimeSpend: p.lifetimeSpend + (data.spendDelta ?? 0),
              lastVisit: data.visitDate,
              preferences: data.preferences || p.preferences,
            }
          : p
      );
    }
    const created: GuestProfile = {
      id: `gp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      salutation: data.salutation ?? 'Mr.',
      fullName: data.fullName.trim(),
      phone: data.phone.trim(),
      email: data.email.trim(),
      nationality: data.nationality || 'Indian',
      idProofType: data.idProofType ?? 'Aadhaar Card',
      idProofNumber: data.idProofNumber || 'Pending Verification',
      vipTier: data.vipTier ?? 'Standard',
      companyName: data.companyName?.trim(),
      companyGstin: data.companyGstin?.trim(),
      totalStays: 1,
      lifetimeSpend: data.spendDelta ?? 0,
      lastVisit: data.visitDate,
      preferences: data.preferences?.trim() || 'Direct Hotel ERP Guest Profile',
    };
    return [created, ...profiles];
  };

  const openWhatsAppModal = (payload: WhatsAppPreviewPayload) => setWhatsappModal(payload);
  const closeWhatsAppModal = () => setWhatsappModal(null);

  const recordWhatsAppDispatch = (payload: WhatsAppPreviewPayload) => {
    commitState((prev) => {
      const log: WhatsAppDispatchLog = {
        id: `wl-${Date.now()}`,
        timestamp: nowTimeLabel(),
        recipientPhone: payload.recipientPhone,
        recipientName: payload.recipientName,
        triggerType: payload.triggerType,
        preview: payload.message.split('\n').slice(0, 3).join(' · '),
      };
      return {
        ...prev,
        whatsappConfig: {
          ...prev.whatsappConfig,
          logs: [log, ...prev.whatsappConfig.logs].slice(0, 25),
        },
        liveEvents: pushEvent(
          prev.liveEvents,
          'WhatsApp',
          `${payload.triggerType} Sent`,
          `Dispatched to ${payload.recipientName} (${payload.recipientPhone})`
        ),
      };
    });
  };

  // Guest Portal Booking
  const createRoomBooking = (input: ConfirmBookingInput): ConfirmedBookingResult | null => {
    const current = latestStateRef.current;
    const category = current.roomCategories.find((c) => c.id === input.categoryId);
    if (!category) return null;

    const availableRoom = current.rooms.find(
      (r) => r.categoryId === input.categoryId && r.status === 'vacant_clean'
    );
    if (!availableRoom) return null;

    const ratePlan = current.ratePlans.find((rp) => rp.categoryId === input.categoryId);
    const activeTariff = ratePlan?.rackRate ?? category.tariff;
    const nights = calculateNights(input.checkIn, input.checkOut);
    const calc = calculateRoomBookingTotals(activeTariff, nights, input.selectedAddons);
    const bookingPrefix = current.propertyConfig.invoicePrefix.split('-')[0] || 'GHH';
    const bookingId = generateBookingId(current.bookingSequence + 1, bookingPrefix);
    const roomGstRate = getRoomGstRate(activeTariff);
    const roomGstAmount = Math.round((calc.roomBase * roomGstRate) / 100);

    const charges: FolioCharge[] = [
      {
        id: `fc-${Date.now()}-room`,
        date: input.checkIn,
        description: `${category.name} Tariff (${nights} Night${nights > 1 ? 's' : ''} · EP)`,
        category: 'room',
        amount: calc.roomBase,
        gstRate: roomGstRate,
        gstAmount: roomGstAmount,
        total: calc.roomBase + roomGstAmount,
      },
    ];

    for (const addonId of input.selectedAddons) {
      const addon = BOOKING_ADDONS.find((a) => a.id === addonId);
      if (!addon) continue;
      const base = addon.perNight ? addon.price * nights : addon.price;
      const gst = Math.round((base * 5) / 100);
      charges.push({
        id: `fc-${Date.now()}-${addon.id}`,
        date: input.checkIn,
        description: addon.perNight ? `${addon.name} (${nights} Nights)` : addon.name,
        category: 'addon',
        amount: base,
        gstRate: 5,
        gstAmount: gst,
        total: base + gst,
      });
    }

    const advancePaid = Math.round(calc.grandTotal * 0.25);

    commitState((prev) => ({
      ...prev,
      bookingSequence: prev.bookingSequence + 1,
      rooms: prev.rooms.map((r) =>
        r.number === availableRoom.number
          ? {
              ...r,
              status: 'reserved',
              currentGuest: {
                bookingId,
                salutation: 'Mr.',
                guestName: input.guestName.trim(),
                phone: input.phone.trim(),
                email: input.email.trim(),
                nationality: input.nationality || 'Indian',
                citizenType: input.citizenType ?? 'indian',
                isoCountryCode: input.isoCountryCode ?? (input.citizenType === 'international' ? 'OTH' : 'IND'),
                idProofType: input.idProofType,
                idProofNumber: input.maskedIdPreview,
                kycStatus: 'pending',
                bookingSource: 'Hotel Website',
                mealPlan: 'EP',
                vipTier: 'Standard',
                checkIn: input.checkIn,
                checkOut: input.checkOut,
                adults: input.adults,
                children: input.children,
                nights,
                nightlyRate: activeTariff,
                advancePaid,
                specialRequests: input.specialRequests?.trim(),
              },
              folioCharges: charges,
            }
          : r
      ),
      guestProfiles: upsertGuestInList(prev.guestProfiles, {
        fullName: input.guestName.trim(),
        phone: input.phone.trim(),
        email: input.email.trim(),
        nationality: input.nationality || 'Indian',
        idProofType: input.idProofType,
        idProofNumber: input.maskedIdPreview,
        spendDelta: calc.grandTotal,
        visitDate: input.checkIn,
        preferences: input.specialRequests,
      }),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Booking',
        `New Booking ${bookingId}`,
        `${input.guestName.trim()} reserved ${category.name} (Room ${availableRoom.number})`,
        calc.grandTotal
      ),
    }));

    return {
      bookingId,
      roomNumber: availableRoom.number,
      roomName: category.name,
      nights,
      grandTotal: calc.grandTotal,
    };
  };

  // Full IDS-Next Front Desk Walk-In / Reservation Creation
  const createFrontDeskReservation = (
    input: FrontDeskReservationInput
  ): ConfirmedBookingResult | null => {
    const current = latestStateRef.current;
    const targetRoom = current.rooms.find((r) => r.number === input.roomNumber);
    const category = current.roomCategories.find((c) => c.id === input.categoryId);
    if (!targetRoom || !category || targetRoom.status !== 'vacant_clean') return null;

    const ratePlan = current.ratePlans.find((rp) => rp.categoryId === input.categoryId);
    const baseRack = ratePlan?.rackRate ?? category.tariff;
    const computedRate =
      typeof input.customNightlyRate === 'number' && input.customNightlyRate > 0
        ? input.customNightlyRate
        : calculateRateWithMealPlan(baseRack, input.mealPlan, ratePlan);

    const nights = calculateNights(input.checkIn, input.checkOut);
    const roomBase = computedRate * nights;
    const gstRate = getRoomGstRate(computedRate);
    const gstAmount = Math.round((roomBase * gstRate) / 100);
    const grandTotal = roomBase + gstAmount;
    const bookingPrefix = current.propertyConfig.invoicePrefix.split('-')[0] || 'GHH';
    const bookingId = generateBookingId(current.bookingSequence + 1, bookingPrefix);

    const charge: FolioCharge = {
      id: `fc-${Date.now()}-fd`,
      date: input.checkIn,
      description: `${category.name} Tariff (${nights} Night${nights > 1 ? 's' : ''} · ${input.mealPlan})`,
      category: 'room',
      amount: roomBase,
      gstRate,
      gstAmount,
      total: grandTotal,
    };

    const nextStatus: RoomStatus = input.mode === 'walkin' ? 'occupied' : 'reserved';

    commitState((prev) => {
      const ledgerAdditions: LedgerEntry[] =
        input.advancePaid > 0
          ? [
              {
                id: `led-${Date.now()}`,
                voucherNo: `RV-2026-${1005 + prev.ledgerEntries.length}`,
                date: prev.businessDate,
                type: 'Income',
                category: 'Room Revenue',
                description: `Advance Deposit · Room ${input.roomNumber} (${input.guestName.trim()} · ${bookingId})`,
                paymentMode: input.advanceMode,
                baseAmount: Math.round(input.advancePaid / (1 + gstRate / 100)),
                gstRate,
                gstAmount:
                  input.advancePaid - Math.round(input.advancePaid / (1 + gstRate / 100)),
                totalAmount: input.advancePaid,
                referenceId: bookingId,
              },
            ]
          : [];

      // Zero-plaintext guarantee: operational state & localStorage ONLY ever receive masked previews
      const safeMaskedId =
        input.kycRecord?.maskedNumber ||
        (input.idProofNumber.trim()
          ? maskDocumentNumber(input.idProofType, input.idProofNumber)
          : 'Pending Verification');

      return {
        ...prev,
        bookingSequence: prev.bookingSequence + 1,
        rooms: prev.rooms.map((r) =>
          r.number === input.roomNumber
            ? {
                ...r,
                status: nextStatus,
                currentGuest: {
                  bookingId,
                  salutation: input.salutation,
                  guestName: input.guestName.trim(),
                  phone: input.phone.trim(),
                  email: input.email.trim(),
                  nationality: input.kycRecord?.nationality || input.nationality.trim() || 'Indian',
                  citizenType:
                    input.kycRecord?.citizenType ||
                    input.citizenType ||
                    (input.nationality.trim().toLowerCase() === 'indian' ? 'indian' : 'international'),
                  isoCountryCode:
                    input.kycRecord?.isoCountryCode ||
                    input.isoCountryCode ||
                    (input.citizenType === 'international' ? 'OTH' : 'IND'),
                  idProofType: input.kycRecord?.documentType || input.idProofType,
                  idProofNumber: safeMaskedId,
                  kycStatus: input.kycRecord ? 'verified' : 'pending',
                  kycVaultRecordId: input.kycRecord?.id,
                  kycScore: input.kycRecord?.verificationScore,
                  kycVerifiedAt: input.kycRecord?.verifiedAt,
                  kycVerifiedBy: input.kycRecord?.verifiedBy,
                  documentExpiry: input.kycRecord?.documentExpiry,
                  visaCategory: input.kycRecord?.visaCategory,
                  visaExpiry: input.kycRecord?.visaExpiry,
                  portOfEntry: input.kycRecord?.portOfEntry,
                  frroStatus: input.kycRecord?.frroStatus,
                  mrzVerified: input.kycRecord?.mrzVerified,
                  bookingSource: input.bookingSource,
                  mealPlan: input.mealPlan,
                  companyName: input.companyName?.trim(),
                  companyGstin: input.companyGstin?.trim().toUpperCase(),
                  vipTier: input.vipTier,
                  checkIn: input.checkIn,
                  checkOut: input.checkOut,
                  adults: input.adults,
                  children: input.children,
                  nights,
                  nightlyRate: computedRate,
                  advancePaid: input.advancePaid,
                  specialRequests: input.specialRequests?.trim(),
                  checkedInAt: input.mode === 'walkin' ? `Today, ${nowTimeLabel()}` : undefined,
                },
                folioCharges: [charge],
              }
            : r
        ),
        guestProfiles: upsertGuestInList(prev.guestProfiles, {
          salutation: input.salutation,
          fullName: input.guestName.trim(),
          phone: input.phone.trim(),
          email: input.email.trim(),
          nationality: input.kycRecord?.nationality || input.nationality,
          idProofType: input.kycRecord?.documentType || input.idProofType,
          idProofNumber: safeMaskedId,
          vipTier: input.vipTier,
          companyName: input.companyName,
          companyGstin: input.companyGstin?.toUpperCase(),
          spendDelta: grandTotal,
          visitDate: input.checkIn,
          preferences: input.specialRequests,
        }),
        ledgerEntries: [...ledgerAdditions, ...prev.ledgerEntries],
        liveEvents: pushEvent(
          prev.liveEvents,
          'Front Desk',
          `${input.mode === 'walkin' ? 'Walk-In Check-In' : 'Reservation'} ${bookingId}`,
          `${input.salutation} ${input.guestName.trim()} · Room ${input.roomNumber} (${input.mealPlan} · ${input.kycRecord ? `KYC ${input.kycRecord.maskedNumber}` : input.bookingSource})`,
          grandTotal
        ),
      };
    });

    return {
      bookingId,
      roomNumber: input.roomNumber,
      roomName: category.name,
      nights,
      grandTotal,
    };
  };

  const updateRoomStatus = (roomNumber: string, status: RoomStatus) => {
    commitState((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) =>
        r.number === roomNumber
          ? {
              ...r,
              status,
              ...(status === 'vacant_clean' || status === 'housekeeping' || status === 'maintenance'
                ? { currentGuest: undefined, folioCharges: [] }
                : {}),
            }
          : r
      ),
      housekeeping: prev.housekeeping.map((hk) =>
        hk.roomNumber === roomNumber
          ? {
              ...hk,
              cleanState:
                status === 'vacant_clean'
                  ? 'Inspected'
                  : status === 'housekeeping'
                    ? 'Dirty'
                    : status === 'maintenance'
                      ? 'OOO'
                      : hk.cleanState,
              lastCleanedAt: status === 'vacant_clean' ? nowTimeLabel() : hk.lastCleanedAt,
            }
          : hk
      ),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Front Desk',
        `Room ${roomNumber} Marked ${status.replace('_', ' ')}`,
        `Housekeeping & PMS status updated in real time`
      ),
    }));
  };

  const checkInRoom = (roomNumber: string, kycRecord?: EncryptedKycVaultRecord) => {
    commitState((prev) => {
      const target = prev.rooms.find((r) => r.number === roomNumber);
      return {
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.number === roomNumber
            ? {
                ...r,
                status: 'occupied',
                currentGuest: r.currentGuest
                  ? {
                      ...r.currentGuest,
                      ...(kycRecord
                        ? {
                            citizenType: kycRecord.citizenType,
                            nationality: kycRecord.nationality,
                            isoCountryCode: kycRecord.isoCountryCode,
                            idProofType: kycRecord.documentType,
                            idProofNumber: kycRecord.maskedNumber,
                            kycStatus: 'verified' as const,
                            kycVaultRecordId: kycRecord.id,
                            kycScore: kycRecord.verificationScore,
                            kycVerifiedAt: kycRecord.verifiedAt,
                            kycVerifiedBy: kycRecord.verifiedBy,
                            documentExpiry: kycRecord.documentExpiry,
                            visaCategory: kycRecord.visaCategory,
                            visaExpiry: kycRecord.visaExpiry,
                            portOfEntry: kycRecord.portOfEntry,
                            frroStatus: kycRecord.frroStatus,
                            mrzVerified: kycRecord.mrzVerified,
                          }
                        : {}),
                      checkedInAt: `Today, ${nowTimeLabel()}`,
                    }
                  : undefined,
              }
            : r
        ),
        liveEvents: pushEvent(
          prev.liveEvents,
          'Front Desk',
          `Room ${roomNumber} Checked In${kycRecord ? ' (KYC Verified)' : ''}`,
          `${target?.currentGuest?.guestName ?? 'Guest'} onboarded${kycRecord ? ` · ${kycRecord.documentType} ${kycRecord.maskedNumber} sealed in AES-256-GCM vault` : ' and keys issued'}`
        ),
      };
    });
  };

  const postCustomRoomCharge = (
    roomNumber: string,
    description: string,
    amount: number,
    gstRate: number
  ) => {
    const gstAmount = Math.round((amount * gstRate) / 100);
    const total = amount + gstAmount;
    const charge: FolioCharge = {
      id: `fc-${Date.now()}`,
      date: state.businessDate,
      description,
      category: 'service',
      amount,
      gstRate,
      gstAmount,
      total,
    };

    commitState((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) =>
        r.number === roomNumber ? { ...r, folioCharges: [...r.folioCharges, charge] } : r
      ),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Front Desk',
        `Service Charge Posted · Room ${roomNumber}`,
        description,
        total
      ),
    }));
  };

  const recordRoomAdvance = (roomNumber: string, amount: number, paymentMode: PaymentMethod) => {
    if (amount <= 0) return;
    commitState((prev) => {
      const target = prev.rooms.find((r) => r.number === roomNumber);
      if (!target?.currentGuest) return prev;
      const gstRate = getRoomGstRate(target.currentGuest.nightlyRate);
      const base = Math.round(amount / (1 + gstRate / 100));
      const newLedger: LedgerEntry = {
        id: `led-${Date.now()}`,
        voucherNo: `RV-2026-${1005 + prev.ledgerEntries.length}`,
        date: prev.businessDate,
        type: 'Income',
        category: 'Room Revenue',
        description: `Advance Receipt · Room ${roomNumber} (${target.currentGuest.guestName})`,
        paymentMode,
        baseAmount: base,
        gstRate,
        gstAmount: amount - base,
        totalAmount: amount,
        referenceId: target.currentGuest.bookingId,
      };
      return {
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.number === roomNumber && r.currentGuest
            ? {
                ...r,
                currentGuest: {
                  ...r.currentGuest,
                  advancePaid: r.currentGuest.advancePaid + amount,
                },
              }
            : r
        ),
        ledgerEntries: [newLedger, ...prev.ledgerEntries],
        liveEvents: pushEvent(
          prev.liveEvents,
          'Front Desk',
          `Advance Received · Room ${roomNumber}`,
          `${target.currentGuest.guestName} paid via ${paymentMode}`,
          amount
        ),
      };
    });
  };

  const transferRoom = (fromRoomNumber: string, toRoomNumber: string): boolean => {
    const source = state.rooms.find((r) => r.number === fromRoomNumber);
    const dest = state.rooms.find((r) => r.number === toRoomNumber);
    if (!source || !dest || !source.currentGuest || dest.status !== 'vacant_clean') {
      return false;
    }

    commitState((prev) => {
      const src = prev.rooms.find((r) => r.number === fromRoomNumber);
      if (!src || !src.currentGuest) return prev;
      const guestCopy = { ...src.currentGuest };
      const chargesCopy = [...src.folioCharges];
      const nextStatus = src.status;

      return {
        ...prev,
        rooms: prev.rooms.map((r) => {
          if (r.number === fromRoomNumber) {
            return { ...r, status: 'housekeeping', currentGuest: undefined, folioCharges: [] };
          }
          if (r.number === toRoomNumber) {
            return { ...r, status: nextStatus, currentGuest: guestCopy, folioCharges: chargesCopy };
          }
          return r;
        }),
        housekeeping: prev.housekeeping.map((hk) =>
          hk.roomNumber === fromRoomNumber
            ? { ...hk, cleanState: 'Dirty', notes: `Guest transferred to Room ${toRoomNumber}` }
            : hk
        ),
        liveEvents: pushEvent(
          prev.liveEvents,
          'Front Desk',
          `Room Transfer ${fromRoomNumber} → ${toRoomNumber}`,
          `${guestCopy.guestName} moved seamlessly with full folio intact`
        ),
      };
    });

    return true;
  };

  const extendRoomStay = (roomNumber: string, extraNights: number) => {
    if (extraNights <= 0) return;
    commitState((prev) => {
      const target = prev.rooms.find((r) => r.number === roomNumber);
      if (!target?.currentGuest) return prev;
      const guest = target.currentGuest;
      const newCheckOut = advanceBusinessDate(guest.checkOut, extraNights);
      const baseAmount = guest.nightlyRate * extraNights;
      const gstRate = getRoomGstRate(guest.nightlyRate);
      const gstAmount = Math.round((baseAmount * gstRate) / 100);
      const total = baseAmount + gstAmount;

      const extensionCharge: FolioCharge = {
        id: `fc-ext-${Date.now()}`,
        date: prev.businessDate,
        description: `Stay Extension (+${extraNights} Night${extraNights > 1 ? 's' : ''} · Till ${newCheckOut})`,
        category: 'room',
        amount: baseAmount,
        gstRate,
        gstAmount,
        total,
      };

      return {
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.number === roomNumber && r.currentGuest
            ? {
                ...r,
                currentGuest: {
                  ...r.currentGuest,
                  checkOut: newCheckOut,
                  nights: r.currentGuest.nights + extraNights,
                },
                folioCharges: [...r.folioCharges, extensionCharge],
              }
            : r
        ),
        liveEvents: pushEvent(
          prev.liveEvents,
          'Front Desk',
          `Stay Extended · Room ${roomNumber}`,
          `${guest.guestName} extended by +${extraNights} night (Checkout: ${newCheckOut})`,
          total
        ),
      };
    });
  };

  const applyRoomDiscount = (roomNumber: string, amount: number, reason: string) => {
    if (amount <= 0) return;
    commitState((prev) => {
      const target = prev.rooms.find((r) => r.number === roomNumber);
      if (!target?.currentGuest) return prev;
      const discountCharge: FolioCharge = {
        id: `fc-disc-${Date.now()}`,
        date: prev.businessDate,
        description: `Allowance / Discount · ${reason.trim() || 'Manager Approval'}`,
        category: 'discount',
        amount: -Math.abs(amount),
        gstRate: 0,
        gstAmount: 0,
        total: -Math.abs(amount),
      };
      return {
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.number === roomNumber
            ? { ...r, folioCharges: [...r.folioCharges, discountCharge] }
            : r
        ),
        liveEvents: pushEvent(
          prev.liveEvents,
          'Front Desk',
          `Folio Allowance Applied · Room ${roomNumber}`,
          `${reason.trim() || 'Manager Discount'} credited to ${target.currentGuest.guestName}`,
          -Math.abs(amount)
        ),
      };
    });
  };

  const settleRoomCheckout = (
    roomNumber: string,
    payments: SplitPaymentEntry[]
  ): IssuedTaxInvoice | null => {
    const current = latestStateRef.current;
    const currentRoom = current.rooms.find((r) => r.number === roomNumber);
    if (!currentRoom || !currentRoom.currentGuest) return null;

    const guest = currentRoom.currentGuest;
    const summary = calculateRoomFolioSummary(currentRoom);
    const gstSplit = calculateGstSplitByState(
      summary.totalGst,
      current.propertyConfig.stateCode,
      guest.companyGstin
    );
    const invoiceNo = formatTaxInvoiceNumber(
      current.propertyConfig.invoicePrefix,
      current.businessDate,
      current.invoiceSequence
    );
    const cleanPayments = payments.filter((p) => p.amount > 0);
    const issuedInvoice: IssuedTaxInvoice = {
      id: `inv-${Date.now()}`,
      invoiceNo,
      issuedAt: `${current.businessDate} ${nowTimeLabel()}`,
      businessDate: current.businessDate,
      roomNumber,
      bookingId: guest.bookingId,
      guestName: guest.guestName,
      guestPhone: guest.phone,
      companyName: guest.companyName,
      companyGstin: guest.companyGstin,
      isInterState: gstSplit.isInterState,
      taxableAmount: summary.totalBeforeTax,
      cgst: gstSplit.cgst,
      sgst: gstSplit.sgst,
      igst: gstSplit.igst,
      totalGst: summary.totalGst,
      grandTotal: summary.grandTotal,
      advancePaid: summary.advancePaid,
      netSettled: summary.pendingBalance,
      payments: cleanPayments,
      amountInWords: numberToIndianWords(summary.grandTotal),
      issuedBy: `${activeOperator.fullName} (${activeOperator.role})`,
    };

    const gstRate = getRoomGstRate(guest.nightlyRate, state.propertyConfig.roomGstThreshold);

    commitState((prev) => {
      const paymentLedgers: LedgerEntry[] = cleanPayments.map((p, idx) => {
        const base = Math.round(p.amount / (1 + gstRate / 100));
        return {
          id: `led-co-${Date.now()}-${idx}`,
          voucherNo: `RV-2026-${1005 + prev.ledgerEntries.length + idx}`,
          date: prev.businessDate,
          type: 'Income',
          category: 'Room Revenue',
          description: `Invoice ${invoiceNo} · Room ${roomNumber} (${guest.guestName})${
            p.reference ? ` · Ref ${p.reference}` : ''
          }`,
          paymentMode: p.method,
          baseAmount: base,
          gstRate,
          gstAmount: p.amount - base,
          totalAmount: p.amount,
          referenceId: invoiceNo,
        };
      });

      const updatedCorporates = prev.corporateAccounts.map((corp) => {
        const corpTender = cleanPayments
          .filter((p) => p.method === 'Corporate Credit' && p.corporateAccountId === corp.id)
          .reduce((sum, p) => sum + p.amount, 0);
        if (corpTender <= 0) return corp;
        return {
          ...corp,
          outstandingBalance: corp.outstandingBalance + corpTender,
        };
      });

      const tenderSummary =
        cleanPayments.length > 0
          ? cleanPayments.map((p) => `${p.method}`).join(' + ')
          : 'Advance Adjusted';

      return {
        ...prev,
        invoiceSequence: prev.invoiceSequence + 1,
        issuedInvoices: [issuedInvoice, ...prev.issuedInvoices],
        corporateAccounts: updatedCorporates,
        rooms: prev.rooms.map((r) =>
          r.number === roomNumber
            ? {
                ...r,
                status: 'housekeeping',
                currentGuest: undefined,
                folioCharges: [],
              }
            : r
        ),
        housekeeping: prev.housekeeping.map((hk) =>
          hk.roomNumber === roomNumber
            ? {
                ...hk,
                cleanState: 'Dirty',
                priority: 'Urgent',
                linenChanged: false,
                minibarChecked: false,
                amenitiesRestocked: false,
                notes: `Checkout turnover from ${guest.guestName} (${invoiceNo})`,
              }
            : hk
        ),
        ledgerEntries: [...paymentLedgers, ...prev.ledgerEntries],
        liveEvents: pushEvent(
          prev.liveEvents,
          'Front Desk',
          `Room ${roomNumber} Checked Out · ${invoiceNo}`,
          `${guest.guestName} settled via ${tenderSummary} · Operator: ${activeOperator.fullName}`,
          summary.grandTotal
        ),
      };
    });

    return issuedInvoice;
  };

  const checkoutRoom = (roomNumber: string, paymentMethod: PaymentMethod) => {
    const target = latestStateRef.current.rooms.find((r) => r.number === roomNumber);
    if (!target) return;
    const summary = calculateRoomFolioSummary(target);
    const payments: SplitPaymentEntry[] =
      summary.pendingBalance > 0
        ? [{ method: paymentMethod, amount: summary.pendingBalance }]
        : [];
    settleRoomCheckout(roomNumber, payments);
  };

  // Housekeeping & Engineering
  const updateHousekeepingRecord = (roomNumber: string, patch: Partial<HousekeepingRecord>) => {
    commitState((prev) => {
      const updatedHk = prev.housekeeping.map((hk) =>
        hk.roomNumber === roomNumber
          ? {
              ...hk,
              ...patch,
              lastCleanedAt:
                patch.cleanState === 'Inspected' || patch.cleanState === 'Clean'
                  ? nowTimeLabel()
                  : hk.lastCleanedAt,
            }
          : hk
      );

      // Sync room status if cleanState moved to Inspected/Dirty/OOO and room is not occupied/reserved
      const updatedRooms = prev.rooms.map((r) => {
        if (r.number !== roomNumber) return r;
        if (r.status === 'occupied' || r.status === 'reserved') return r;
        if (patch.cleanState === 'Inspected' || patch.cleanState === 'Clean') {
          return { ...r, status: 'vacant_clean' as RoomStatus };
        }
        if (patch.cleanState === 'Dirty' || patch.cleanState === 'In Progress') {
          return { ...r, status: 'housekeeping' as RoomStatus };
        }
        if (patch.cleanState === 'OOO') {
          return { ...r, status: 'maintenance' as RoomStatus };
        }
        return r;
      });

      return {
        ...prev,
        rooms: updatedRooms,
        housekeeping: updatedHk,
        liveEvents: pushEvent(
          prev.liveEvents,
          'Housekeeping',
          `Room ${roomNumber} HK Updated`,
          patch.cleanState
            ? `Status set to ${patch.cleanState}`
            : patch.attendant
              ? `Assigned to ${patch.attendant}`
              : 'Checklist & inspection updated'
        ),
      };
    });
  };

  const createMaintenanceTicket = (input: {
    roomOrArea: string;
    category: MaintenanceCategory;
    priority: MaintenanceTicket['priority'];
    description: string;
    assignedTo: string;
    estimatedCost: number;
    blockRoom?: boolean;
  }): MaintenanceTicket => {
    const newTicket: MaintenanceTicket = {
      id: `mt-${Date.now()}`,
      ticketCode: `ENG-2026-${104 + state.maintenanceTickets.length}`,
      roomOrArea: input.roomOrArea.trim(),
      category: input.category,
      priority: input.priority,
      description: input.description.trim(),
      assignedTo: input.assignedTo.trim(),
      status: 'Open',
      createdAt: `${state.businessDate} ${nowTimeLabel()}`,
      estimatedCost: input.estimatedCost,
    };

    commitState((prev) => ({
      ...prev,
      maintenanceTickets: [newTicket, ...prev.maintenanceTickets],
      rooms: input.blockRoom
        ? prev.rooms.map((r) =>
            r.number === input.roomOrArea && r.status !== 'occupied'
              ? { ...r, status: 'maintenance' }
              : r
          )
        : prev.rooms,
      housekeeping: input.blockRoom
        ? prev.housekeeping.map((hk) =>
            hk.roomNumber === input.roomOrArea ? { ...hk, cleanState: 'OOO' } : hk
          )
        : prev.housekeeping,
      liveEvents: pushEvent(
        prev.liveEvents,
        'Housekeeping',
        `Engineering Ticket ${newTicket.ticketCode}`,
        `${newTicket.roomOrArea} · ${newTicket.category} (${newTicket.priority})`,
        newTicket.estimatedCost
      ),
    }));

    return newTicket;
  };

  const updateMaintenanceTicketStatus = (ticketId: string, status: MaintenanceStatus) => {
    commitState((prev) => {
      const ticket = prev.maintenanceTickets.find((t) => t.id === ticketId);
      const releaseRoom = status === 'Resolved' && ticket;

      return {
        ...prev,
        maintenanceTickets: prev.maintenanceTickets.map((t) =>
          t.id === ticketId ? { ...t, status } : t
        ),
        rooms: releaseRoom
          ? prev.rooms.map((r) =>
              r.number === ticket.roomOrArea && r.status === 'maintenance'
                ? { ...r, status: 'housekeeping' }
                : r
            )
          : prev.rooms,
        housekeeping: releaseRoom
          ? prev.housekeeping.map((hk) =>
              hk.roomNumber === ticket.roomOrArea && hk.cleanState === 'OOO'
                ? { ...hk, cleanState: 'Dirty', notes: `${ticket.ticketCode} resolved · ready for cleaning` }
                : hk
            )
          : prev.housekeeping,
        liveEvents: pushEvent(
          prev.liveEvents,
          'Housekeeping',
          `${ticket?.ticketCode ?? 'Work Order'} → ${status}`,
          `${ticket?.roomOrArea ?? ''} · ${ticket?.category ?? ''}`
        ),
      };
    });
  };

  const addLostFoundItem = (input: Omit<LostFoundItem, 'id' | 'status'>) => {
    const item: LostFoundItem = {
      ...input,
      id: `lf-${Date.now()}`,
      status: 'Stored',
    };
    commitState((prev) => ({
      ...prev,
      lostAndFound: [item, ...prev.lostAndFound],
      liveEvents: pushEvent(
        prev.liveEvents,
        'Housekeeping',
        `Lost & Found Logged`,
        `${item.itemName} found at ${item.foundLocation}`
      ),
    }));
  };

  const updateLostFoundStatus = (itemId: string, status: LostFoundItem['status']) => {
    commitState((prev) => ({
      ...prev,
      lostAndFound: prev.lostAndFound.map((i) => (i.id === itemId ? { ...i, status } : i)),
    }));
  };

  // POS & KDS
  const fireKotOrder = (params: {
    targetType: 'table' | 'room';
    targetId: string;
    items: CartItem[];
    kitchenNote: string;
    outlet?: PosOutlet;
    captain?: string;
    discountPct?: number;
    orderSource?: 'POS Terminal' | 'Room QR';
  }): KOTTicket => {
    const current = latestStateRef.current;
    const calc = calculateFnbOrderTotals(params.items, params.discountPct ?? 0);
    const kotNumber = generateKotNumber(current.kotSequence + 1);

    let targetLabel = `Table ${params.targetId}`;
    if (params.targetType === 'room') {
      const room = current.rooms.find((r) => r.number === params.targetId);
      targetLabel = `Room ${params.targetId}${room?.currentGuest ? ` · ${room.currentGuest.guestName}` : ''}`;
    } else {
      const table = current.tables.find((t) => t.id === params.targetId);
      if (table) targetLabel = `Table ${table.label} · ${table.zone}`;
    }

    const orderSource = params.orderSource ?? 'POS Terminal';
    const newKot: KOTTicket = {
      id: `kot-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      kotNumber,
      outlet:
        params.outlet ??
        (params.targetType === 'room'
          ? 'In-Room Dining'
          : current.propertyConfig.primaryOutletName || 'The Grand Kitchen'),
      captain: params.captain ?? (orderSource === 'Room QR' ? 'Guest QR Order' : 'Debashis Roy (Sr. Captain)'),
      orderSource,
      targetType: params.targetType,
      targetId: params.targetId,
      targetLabel,
      items: params.items,
      kitchenNote: params.kitchenNote.trim(),
      status: 'new',
      createdAt: Date.now(),
      subtotal: calc.taxableAmount,
      discountPct: calc.discountPct,
      discountAmount: calc.discountAmount,
      gstAmount: calc.gstAmount,
      total: calc.total,
      settled: false,
    };

    commitState((prev) => {
      const deductions = computeRecipeStockDeductions(params.items, prev.inventory);
      const deductionMap = new Map(deductions.map((d) => [d.inventoryId, d.deductQty]));
      const nextInventory =
        deductionMap.size > 0
          ? prev.inventory.map((inv) => {
              const qty = deductionMap.get(inv.id);
              if (!qty) return inv;
              return {
                ...inv,
                stock: Math.max(0, Number((inv.stock - qty).toFixed(2))),
                lastUpdated: new Date().toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              };
            })
          : prev.inventory;

      return {
        ...prev,
        kotSequence: prev.kotSequence + 1,
        kots: [newKot, ...prev.kots],
        inventory: nextInventory,
        tables:
          params.targetType === 'table'
            ? prev.tables.map((t) =>
                t.id === params.targetId
                  ? { ...t, status: 'occupied', activeKotIds: [...t.activeKotIds, newKot.id] }
                  : t
              )
            : prev.tables,
        liveEvents: pushEvent(
          prev.liveEvents,
          orderSource === 'Room QR' ? 'QR Concierge' : 'POS / KDS',
          orderSource === 'Room QR'
            ? `Room QR Order ${kotNumber} → Kitchen KDS`
            : `${kotNumber} Fired to Kitchen`,
          `${targetLabel} · ${params.items.reduce((s, i) => s + i.quantity, 0)} items${
            deductions.length > 0 ? ` · Auto-deducted ${deductions.length} store SKU(s)` : ''
          }`,
          calc.total
        ),
      };
    });

    return newKot;
  };

  // QR In-Room Dining & Concierge Dispatch Engine
  const submitQrInRoomDiningOrder = (input: {
    roomNumber: string;
    items: CartItem[];
    kitchenNote: string;
    guestName?: string;
  }): KOTTicket => {
    const cleanNote = input.kitchenNote.trim();
    const guestTag = input.guestName?.trim()
      ? `[Room QR · ${input.guestName.trim()}]${cleanNote ? ` ${cleanNote}` : ''}`
      : cleanNote || 'Ordered via In-Room QR Menu';
    return fireKotOrder({
      targetType: 'room',
      targetId: input.roomNumber,
      items: input.items,
      kitchenNote: guestTag,
      outlet: 'In-Room Dining',
      captain: 'Guest QR Order',
      discountPct: 0,
      orderSource: 'Room QR',
    });
  };

  const submitQrConciergeRequest = (input: {
    roomNumber: string;
    category: ConciergeCategory;
    priority?: 'Normal' | 'Urgent';
    notes: string;
    guestName?: string;
    source?: 'Room QR' | 'Front Desk';
  }): ConciergeRequest => {
    const current = latestStateRef.current;
    const room = current.rooms.find((r) => r.number === input.roomNumber);
    const hkRecord = current.housekeeping.find((h) => h.roomNumber === input.roomNumber);
    const route = resolveConciergeDispatchRoute(input.category, hkRecord?.attendant);
    const nextSeq = (current.conciergeSequence ?? current.conciergeRequests.length) + 1;
    const requestCode = generateConciergeCode(nextSeq);
    const createdAt = Date.now();
    const createdAtLabel = nowTimeLabel();
    const guestName = input.guestName?.trim() || room?.currentGuest?.guestName || `Suite ${input.roomNumber} Guest`;
    const priority = input.priority ?? (route.autoCreateEngineeringTicket ? 'Urgent' : 'Normal');
    const noteText = input.notes.trim() || `${input.category} requested via Room QR`;

    let linkedTicket: MaintenanceTicket | null = null;
    if (route.autoCreateEngineeringTicket) {
      const nextMtCode = `ENG-${current.businessDate.slice(0, 4)}-${101 + current.maintenanceTickets.length}`;
      linkedTicket = {
        id: `mt-qr-${createdAt}`,
        ticketCode: nextMtCode,
        roomOrArea: input.roomNumber,
        category: noteText.toLowerCase().includes('wi-fi') || noteText.toLowerCase().includes('tv')
          ? 'IT & Wi-Fi'
          : noteText.toLowerCase().includes('tap') || noteText.toLowerCase().includes('plumb')
          ? 'Plumbing'
          : 'HVAC / AC',
        priority: priority === 'Urgent' ? 'Critical' : 'Medium',
        description: `[Room QR · ${requestCode}] ${noteText}`,
        assignedTo: route.assignedTo,
        status: 'Open',
        createdAt: `${current.businessDate} ${createdAtLabel}`,
        estimatedCost: 0,
      };
    }

    const newReq: ConciergeRequest = {
      id: `cr-${createdAt}-${Math.floor(Math.random() * 1000)}`,
      requestCode,
      roomNumber: input.roomNumber,
      guestName,
      category: input.category,
      department: route.department,
      priority,
      notes: noteText,
      assignedTo: route.assignedTo,
      status: 'New',
      createdAt,
      createdAtLabel,
      slaTargetMins: route.slaTargetMins,
      linkedTicketId: linkedTicket?.id,
      source: input.source ?? 'Room QR',
    };

    commitState((prev) => ({
      ...prev,
      conciergeSequence: (prev.conciergeSequence ?? prev.conciergeRequests.length) + 1,
      conciergeRequests: [newReq, ...prev.conciergeRequests],
      maintenanceTickets: linkedTicket
        ? [linkedTicket, ...prev.maintenanceTickets]
        : prev.maintenanceTickets,
      housekeeping: prev.housekeeping.map((hk) => {
        if (hk.roomNumber !== input.roomNumber) return hk;
        if (route.autoMarkHousekeepingPriority) {
          return {
            ...hk,
            priority: priority === 'Urgent' ? 'Urgent' : 'High VIP',
            notes: `QR ${requestCode}: ${noteText}`,
          };
        }
        if (input.category === 'Do Not Disturb') {
          return {
            ...hk,
            notes: `DND Active (${requestCode}): ${noteText}`,
          };
        }
        return hk;
      }),
      liveEvents: pushEvent(
        prev.liveEvents,
        'QR Concierge',
        `${requestCode} · Room ${input.roomNumber} (${input.category})`,
        `Auto-routed to ${route.department} · ${route.assignedTo}${linkedTicket ? ` & ${linkedTicket.ticketCode}` : ''}`
      ),
    }));

    return newReq;
  };

  const updateConciergeRequestStatus = (
    requestId: string,
    status: ConciergeStatus,
    assignedTo?: string
  ) => {
    commitState((prev) => {
      const target = prev.conciergeRequests.find((r) => r.id === requestId);
      if (!target) return prev;
      const doneAt = status === 'Completed' ? nowTimeLabel() : target.completedAtLabel;
      const nextAssigned = assignedTo?.trim() || target.assignedTo;

      return {
        ...prev,
        conciergeRequests: prev.conciergeRequests.map((r) =>
          r.id === requestId
            ? { ...r, status, assignedTo: nextAssigned, completedAtLabel: doneAt }
            : r
        ),
        maintenanceTickets:
          target.linkedTicketId && (status === 'In Progress' || status === 'Completed')
            ? prev.maintenanceTickets.map((t) =>
                t.id === target.linkedTicketId
                  ? { ...t, status: status === 'Completed' ? 'Resolved' : 'In Progress' }
                  : t
              )
            : prev.maintenanceTickets,
        liveEvents: pushEvent(
          prev.liveEvents,
          'Housekeeping',
          `${target.requestCode} → ${status}`,
          `Room ${target.roomNumber} · ${target.category} (${nextAssigned})`
        ),
      };
    });
  };

  const advanceKotStatus = (kotId: string, nextStatus: KOTStatus) => {
    commitState((prev) => {
      const target = prev.kots.find((k) => k.id === kotId);
      return {
        ...prev,
        kots: prev.kots.map((k) => (k.id === kotId ? { ...k, status: nextStatus } : k)),
        liveEvents: pushEvent(
          prev.liveEvents,
          'POS / KDS',
          `${target?.kotNumber ?? 'KOT'} → ${nextStatus.toUpperCase()}`,
          `${target?.targetLabel ?? 'Kitchen ticket'} status updated on KDS`
        ),
      };
    });
  };

  const settleKotOrder = (
    kotId: string,
    paymentMethod: PaymentMethod,
    targetRoomNumber?: string
  ) => {
    commitState((prev) => {
      const kot = prev.kots.find((k) => k.id === kotId);
      if (!kot || kot.settled) return prev;

      const roomToPost =
        paymentMethod === 'Room Folio'
          ? targetRoomNumber || (kot.targetType === 'room' ? kot.targetId : undefined)
          : undefined;

      const updatedRooms = roomToPost
        ? prev.rooms.map((r) => {
            if (r.number !== roomToPost) return r;
            const summaryItems = kot.items.map((i) => `${i.quantity}× ${i.name}`).join(', ');
            const folioCharge: FolioCharge = {
              id: `fc-kot-${Date.now()}`,
              date: prev.businessDate,
              description: `In-Room / Dining · ${kot.kotNumber} (${summaryItems})`,
              category: 'fnb',
              amount: kot.subtotal,
              gstRate: 5,
              gstAmount: kot.gstAmount,
              total: kot.total,
              kotId: kot.id,
            };
            return { ...r, folioCharges: [...r.folioCharges, folioCharge] };
          })
        : prev.rooms;

      const updatedKots = prev.kots.map((k) =>
        k.id === kotId ? { ...k, settled: true, status: 'served' as KOTStatus, paymentMethod } : k
      );

      const updatedTables =
        kot.targetType === 'table'
          ? prev.tables.map((t) => {
              if (t.id !== kot.targetId) return t;
              const remaining = t.activeKotIds.filter((id) => id !== kotId);
              return {
                ...t,
                activeKotIds: remaining,
                status: remaining.length === 0 ? ('available' as const) : t.status,
              };
            })
          : prev.tables;

      const ledgerEntries: LedgerEntry[] = !roomToPost
        ? [
            {
              id: `led-pos-${Date.now()}`,
              voucherNo: `RV-2026-${1005 + prev.ledgerEntries.length}`,
              date: prev.businessDate,
              type: 'Income',
              category: 'F&B POS',
              description: `${kot.outlet ?? 'Restaurant POS'} · ${kot.kotNumber} (${kot.targetLabel})`,
              paymentMode: paymentMethod,
              baseAmount: kot.subtotal,
              gstRate: 5,
              gstAmount: kot.gstAmount,
              totalAmount: kot.total,
              referenceId: kot.kotNumber,
            },
            ...prev.ledgerEntries,
          ]
        : prev.ledgerEntries;

      return {
        ...prev,
        rooms: updatedRooms,
        kots: updatedKots,
        tables: updatedTables,
        ledgerEntries,
        settledOrders: [
          {
            id: `so-${Date.now()}`,
            settledAt: nowTimeLabel(),
            targetLabel: kot.targetLabel,
            amount: kot.total,
            paymentMethod,
            postedToRoom: roomToPost,
            outlet: kot.outlet,
          },
          ...prev.settledOrders,
        ],
        liveEvents: pushEvent(
          prev.liveEvents,
          'POS / KDS',
          roomToPost
            ? `${kot.kotNumber} Posted to Room ${roomToPost} Folio`
            : `${kot.kotNumber} Settled via ${paymentMethod}`,
          `${kot.targetLabel} · Auto-synced across ERP`,
          kot.total
        ),
      };
    });
  };

  // Channel Manager & Rate Plans
  const toggleOtaChannel = (channelId: string, field: 'active' | 'stopSell') => {
    commitState((prev) => {
      const target = prev.channels.find((c) => c.id === channelId);
      return {
        ...prev,
        channels: prev.channels.map((c) =>
          c.id === channelId
            ? { ...c, [field]: !c[field], lastSyncedAt: nowTimeLabel() }
            : c
        ),
        liveEvents: pushEvent(
          prev.liveEvents,
          'Channels',
          `${target?.name ?? 'Channel'} ${field === 'stopSell' ? 'Stop-Sell' : 'Connection'} Toggled`,
          `Updated real-time distribution inventory feed`
        ),
      };
    });
  };

  const updateRatePlan = (categoryId: RoomCategoryId, patch: Partial<RatePlanConfig>) => {
    commitState((prev) => ({
      ...prev,
      ratePlans: prev.ratePlans.map((rp) =>
        rp.categoryId === categoryId ? { ...rp, ...patch } : rp
      ),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Channels',
        `Rate Plan Updated (${categoryId})`,
        `BAR Rack Rate & meal plan supplements revised in CRS`
      ),
    }));
  };

  const pushRatesToChannels = () => {
    const ts = nowTimeLabel();
    commitState((prev) => ({
      ...prev,
      channels: prev.channels.map((c) => (c.active ? { ...c, lastSyncedAt: ts } : c)),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Channels',
        'Bulk ARI Push Completed',
        `Synced live room inventory & dynamic rates across ${prev.channels.filter((c) => c.active && !c.stopSell).length} active channels`
      ),
    }));
  };

  const simulateOtaBooking = (channelId: string): ConfirmedBookingResult | null => {
    const current = latestStateRef.current;
    const channel = current.channels.find((c) => c.id === channelId);
    const vacant = current.rooms.find((r) => r.status === 'vacant_clean');
    if (!channel || !vacant) return null;

    const category = current.roomCategories.find((c) => c.id === vacant.categoryId);
    if (!category) return null;

    const ratePlan = current.ratePlans.find((rp) => rp.categoryId === vacant.categoryId);
    const rack = ratePlan?.rackRate ?? category.tariff;
    const adjustedRate = Math.round(rack * (1 + channel.rateParityMarkupPct / 100));
    const checkIn = current.businessDate;
    const checkOut = advanceBusinessDate(checkIn, 2);
    const sampleNames = [
      'Arijit Banerjee',
      'Sohini Mukherjee',
      'Kunal Verma',
      'Niharika Sharma',
      'Prasenjit Paul',
    ];
    const guestName = sampleNames[(current.bookingSequence + 1) % sampleNames.length];
    const phone = `9830${String(412000 + current.bookingSequence * 37).slice(-6)}`;

    const res = createFrontDeskReservation({
      mode: 'reservation',
      roomNumber: vacant.number,
      categoryId: vacant.categoryId,
      bookingSource: channel.bookingSource,
      mealPlan: 'CP',
      checkIn,
      checkOut,
      adults: 2,
      children: 0,
      customNightlyRate: adjustedRate,
      advancePaid: Math.round(adjustedRate * 2 * 0.5),
      advanceMode: 'Bank Transfer',
      salutation: 'Mr.',
      guestName,
      phone,
      email: `${guestName.toLowerCase().replace(/\s+/g, '.')}@ota-guest.in`,
      nationality: 'Indian',
      idProofType: 'Aadhaar Card',
      idProofNumber: `OTA-${channel.code}-${4800 + state.bookingSequence}`,
      vipTier: 'Standard',
      specialRequests: `Auto-pulled via ${channel.name} 2-Way XML Sync`,
    });

    if (res) {
      commitState((prev) => ({
        ...prev,
        channels: prev.channels.map((c) =>
          c.id === channelId
            ? {
                ...c,
                bookingsThisMonth: c.bookingsThisMonth + 1,
                revenueThisMonth: c.revenueThisMonth + res.grandTotal,
                lastSyncedAt: nowTimeLabel(),
              }
            : c
        ),
      }));
    }

    return res;
  };

  // Banquet & MICE
  const createBanquetEvent = (input: CreateBanquetInput): BanquetEvent => {
    const est = calculateBanquetEstimate({
      eventType: input.eventType,
      slot: input.slot,
      guestCount: input.guestCount,
      cateringTier: input.cateringTier,
      decorTier: input.decorTier,
    });

    const newEvent: BanquetEvent = {
      id: `bnq-${Date.now()}`,
      referenceCode: `BNQ-2026-${305 + state.banquetEvents.length}`,
      clientName: input.clientName.trim(),
      phone: input.phone.trim(),
      email: input.email?.trim(),
      eventType: input.eventType,
      layoutId: input.layoutId,
      date: input.date,
      slot: input.slot,
      guestCount: input.guestCount,
      cateringTier: input.cateringTier,
      decorTier: input.decorTier,
      perPlateRate: est.perPlateRate,
      hallRental: est.hallRental,
      decorCost: est.decorCost,
      totalContractValue: est.grandTotal,
      advanceReceived: input.advanceReceived ?? 0,
      status: input.status ?? 'Inquiry',
      notes: input.notes?.trim(),
    };

    commitState((prev) => ({
      ...prev,
      banquetEvents: [newEvent, ...prev.banquetEvents].sort((a, b) => a.date.localeCompare(b.date)),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Banquet',
        `${newEvent.status === 'Confirmed' ? 'Banquet Booked' : 'Banquet Lead'}: ${newEvent.referenceCode}`,
        `${newEvent.clientName} · ${newEvent.eventType} (${newEvent.date}, ${newEvent.slot})`,
        newEvent.totalContractValue
      ),
    }));

    return newEvent;
  };

  const recordBanquetPayment = (
    eventId: string,
    amount: number,
    paymentMode: PaymentMethod = 'Bank Transfer'
  ) => {
    if (amount <= 0) return;
    commitState((prev) => {
      const target = prev.banquetEvents.find((e) => e.id === eventId);
      const baseAmount = Math.round(amount / 1.12);
      const ledgerEntry: LedgerEntry = {
        id: `led-bnq-${Date.now()}`,
        voucherNo: `RV-2026-${1005 + prev.ledgerEntries.length}`,
        date: prev.businessDate,
        type: 'Income',
        category: 'Banquet',
        description: `Banquet Collection · ${target?.referenceCode ?? ''} (${target?.clientName ?? 'Client'})`,
        paymentMode,
        baseAmount,
        gstRate: 12,
        gstAmount: amount - baseAmount,
        totalAmount: amount,
        referenceId: target?.referenceCode,
      };
      return {
        ...prev,
        banquetEvents: prev.banquetEvents.map((e) =>
          e.id === eventId
            ? {
                ...e,
                advanceReceived: Math.min(e.totalContractValue, e.advanceReceived + amount),
                status: 'Confirmed',
              }
            : e
        ),
        ledgerEntries: [ledgerEntry, ...prev.ledgerEntries],
        liveEvents: pushEvent(
          prev.liveEvents,
          'Banquet',
          `Banquet Payment Recorded · ${target?.referenceCode ?? ''}`,
          `${target?.clientName ?? 'Client'} paid via ${paymentMode}`,
          amount
        ),
      };
    });
  };

  // Procurement & Inventory
  const updateInventoryStock = (itemId: string, delta: number) => {
    commitState((prev) => ({
      ...prev,
      inventory: prev.inventory.map((item) =>
        item.id === itemId
          ? {
              ...item,
              stock: Math.max(0, Number((item.stock + delta).toFixed(1))),
              lastUpdated: nowTimeLabel(),
            }
          : item
      ),
    }));
  };

  const addInventoryItem = (input: Omit<InventoryItem, 'id' | 'lastUpdated'>) => {
    const newItem: InventoryItem = {
      ...input,
      id: `inv-${Date.now()}`,
      lastUpdated: nowTimeLabel(),
    };
    commitState((prev) => ({
      ...prev,
      inventory: [newItem, ...prev.inventory],
      liveEvents: pushEvent(
        prev.liveEvents,
        'Procurement',
        `New SKU Added (${newItem.sku})`,
        `${newItem.name} · ${newItem.department} Store`
      ),
    }));
  };

  const addVendor = (input: Omit<Vendor, 'id'>) => {
    const vendor: Vendor = { ...input, id: `ven-${Date.now()}` };
    commitState((prev) => ({
      ...prev,
      vendors: [vendor, ...prev.vendors],
      liveEvents: pushEvent(
        prev.liveEvents,
        'Procurement',
        `Vendor Onboarded: ${vendor.name}`,
        `${vendor.category} · GSTIN ${vendor.gstin}`
      ),
    }));
  };

  const createPurchaseOrder = (input: {
    vendorId: string;
    inventoryItemId: string;
    quantity: number;
    expectedDate: string;
  }): PurchaseOrder | null => {
    const vendor = state.vendors.find((v) => v.id === input.vendorId);
    const invItem = state.inventory.find((i) => i.id === input.inventoryItemId);
    if (!vendor || !invItem || input.quantity <= 0) return null;

    const lineTotal = Math.round(invItem.unitCost * input.quantity);
    const gstRate = invItem.department === 'Kitchen' || invItem.department === 'Bar' ? 5 : 12;
    const gstAmount = Math.round((lineTotal * gstRate) / 100);
    const po: PurchaseOrder = {
      id: `po-${Date.now()}`,
      poNumber: `PO-2026-${803 + state.purchaseOrders.length}`,
      vendorId: vendor.id,
      vendorName: vendor.name,
      department: invItem.department,
      createdAt: state.businessDate,
      expectedDate: input.expectedDate,
      items: [
        {
          inventoryItemId: invItem.id,
          itemName: invItem.name,
          quantity: input.quantity,
          unit: invItem.unit,
          unitCost: invItem.unitCost,
          total: lineTotal,
        },
      ],
      subtotal: lineTotal,
      gstAmount,
      grandTotal: lineTotal + gstAmount,
      status: 'Approved',
    };

    commitState((prev) => ({
      ...prev,
      purchaseOrders: [po, ...prev.purchaseOrders],
      liveEvents: pushEvent(
        prev.liveEvents,
        'Procurement',
        `Purchase Order ${po.poNumber} Issued`,
        `${vendor.name} · ${input.quantity} ${invItem.unit} ${invItem.name}`,
        po.grandTotal
      ),
    }));

    return po;
  };

  const updatePoStatus = (poId: string, status: PurchaseOrderStatus) => {
    commitState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((po) =>
        po.id === poId ? { ...po, status } : po
      ),
    }));
  };

  const receivePurchaseOrderGrn = (poId: string) => {
    commitState((prev) => {
      const po = prev.purchaseOrders.find((p) => p.id === poId);
      if (!po || po.status === 'Received (GRN)') return prev;

      const grnNumber = `GRN-2026-${413 + prev.purchaseOrders.length}`;
      const updatedInventory = prev.inventory.map((item) => {
        const line = po.items.find((li) => li.inventoryItemId === item.id);
        if (!line) return item;
        return {
          ...item,
          stock: Number((item.stock + line.quantity).toFixed(1)),
          lastUpdated: nowTimeLabel(),
        };
      });

      const gstRate = po.subtotal > 0 ? Math.round((po.gstAmount / po.subtotal) * 100) : 12;
      const apEntry: LedgerEntry = {
        id: `led-grn-${Date.now()}`,
        voucherNo: `PV-2026-${405 + prev.ledgerEntries.length}`,
        date: prev.businessDate,
        type: 'Expense',
        category: 'Procurement / AP',
        description: `${grnNumber} · ${po.vendorName} (${po.poNumber})`,
        paymentMode: 'Bank Transfer',
        baseAmount: po.subtotal,
        gstRate,
        gstAmount: po.gstAmount,
        totalAmount: po.grandTotal,
        referenceId: po.poNumber,
      };

      return {
        ...prev,
        inventory: updatedInventory,
        purchaseOrders: prev.purchaseOrders.map((p) =>
          p.id === poId
            ? {
                ...p,
                status: 'Received (GRN)',
                grnNumber,
                receivedAt: prev.businessDate,
              }
            : p
        ),
        ledgerEntries: [apEntry, ...prev.ledgerEntries],
        liveEvents: pushEvent(
          prev.liveEvents,
          'Procurement',
          `${grnNumber} Received & Stock Updated`,
          `${po.poNumber} (${po.vendorName}) posted to Store & Accounts Payable`,
          po.grandTotal
        ),
      };
    });
  };

  // CRM & Corporate
  const upsertGuestProfile = (input: Omit<GuestProfile, 'id'> & { id?: string }) => {
    commitState((prev) => {
      if (input.id) {
        return {
          ...prev,
          guestProfiles: prev.guestProfiles.map((g) =>
            g.id === input.id ? { ...g, ...input, id: g.id } : g
          ),
          liveEvents: pushEvent(
            prev.liveEvents,
            'CRM',
            `Guest Profile Updated`,
            `${input.fullName} · ${input.vipTier}`
          ),
        };
      }
      const created: GuestProfile = { ...input, id: `gp-${Date.now()}` };
      return {
        ...prev,
        guestProfiles: [created, ...prev.guestProfiles],
        liveEvents: pushEvent(
          prev.liveEvents,
          'CRM',
          `New Guest Added to CRM`,
          `${created.salutation} ${created.fullName} (${created.vipTier})`
        ),
      };
    });
  };

  const addCorporateAccount = (input: Omit<CorporateAccount, 'id'>) => {
    const account: CorporateAccount = { ...input, id: `ca-${Date.now()}` };
    commitState((prev) => ({
      ...prev,
      corporateAccounts: [account, ...prev.corporateAccounts],
      liveEvents: pushEvent(
        prev.liveEvents,
        'CRM',
        `Corporate Account Created`,
        `${account.companyName} · ${account.negotiatedDiscountPct}% Contract Discount`
      ),
    }));
  };

  // Night Audit & Finance
  const addLedgerEntry = (input: {
    type: LedgerEntryType;
    category: LedgerEntry['category'];
    description: string;
    paymentMode: PaymentMethod;
    baseAmount: number;
    gstRate: number;
    date?: string;
    referenceId?: string;
  }) => {
    const gstAmount = Math.round((input.baseAmount * input.gstRate) / 100);
    const totalAmount = input.baseAmount + gstAmount;
    commitState((prev) => {
      const prefix = input.type === 'Income' ? 'RV' : 'PV';
      const entry: LedgerEntry = {
        id: `led-${Date.now()}`,
        voucherNo: `${prefix}-2026-${1010 + prev.ledgerEntries.length}`,
        date: input.date || prev.businessDate,
        type: input.type,
        category: input.category,
        description: input.description.trim(),
        paymentMode: input.paymentMode,
        baseAmount: input.baseAmount,
        gstRate: input.gstRate,
        gstAmount,
        totalAmount,
        referenceId: input.referenceId,
      };
      return {
        ...prev,
        ledgerEntries: [entry, ...prev.ledgerEntries],
        liveEvents: pushEvent(
          prev.liveEvents,
          'Night Audit',
          `${input.type} Voucher ${entry.voucherNo}`,
          `${input.category} · ${entry.description}`,
          totalAmount
        ),
      };
    });
  };

  const runNightAudit = (
    executedBy: string,
    notes: string,
    options?: { autoSettleOpenKots?: boolean }
  ): NightAuditSnapshot => {
    const current = latestStateRef.current;
    const autoSettleOpenKots = options?.autoSettleOpenKots ?? true;
    const summary = buildDailyNightAuditSummary(current, autoSettleOpenKots);
    const threshold = current.propertyConfig.roomGstThreshold ?? 7500;
    const closedPosCount = autoSettleOpenKots ? summary.openPosCount : 0;

    const snapshot: NightAuditSnapshot = {
      id: `na-${Date.now()}`,
      businessDate: current.businessDate,
      executedAt: `${current.businessDate} · ${nowTimeLabel()}`,
      executedBy: executedBy.trim() || 'Night Auditor · Duty Manager',
      occupiedRooms: summary.occupiedCount,
      totalRooms: summary.totalRooms,
      occupancyPct: summary.occupancyPct,
      adr: summary.adr,
      revpar: summary.revpar,
      roomTariffPosted: summary.roomBaseTotal,
      fnbRevenue: summary.posGrossTotal,
      banquetRevenue: summary.banquetGrossTotal,
      totalRevenue: summary.grandTotalCloseout,
      totalGstCollected: summary.grandTotalGst,
      roomGstCollected: summary.roomGstTotal,
      posGstCollected: summary.posGstTotal,
      banquetGstCollected: summary.banquetGstTotal,
      cgstTotal: summary.taxes.cgstHalf,
      sgstTotal: summary.taxes.sgstHalf,
      posTicketsClosed: closedPosCount,
      notes:
        notes.trim() ||
        `Auto-closed ${summary.occupiedCount} rooms, ${
          autoSettleOpenKots ? `${closedPosCount} open POS bills` : 'settled POS bills'
        } & GST (${summary.taxes.totalOutputGst}) and rolled business date.`,
    };

    const nextDate = advanceBusinessDate(current.businessDate, 1);

    commitState((prev) => {
      const openKotsToSettle = autoSettleOpenKots ? prev.kots.filter((k) => !k.settled) : [];
      const roomKotsByRoom = new Map<string, KOTTicket[]>();
      const tableKotsToLedger: KOTTicket[] = [];

      for (const kot of openKotsToSettle) {
        if (kot.targetType === 'room') {
          const list = roomKotsByRoom.get(kot.targetId) ?? [];
          list.push(kot);
          roomKotsByRoom.set(kot.targetId, list);
        } else {
          tableKotsToLedger.push(kot);
        }
      }

      const updatedRooms = prev.rooms.map((r) => {
        const extraCharges: FolioCharge[] = [];
        if (r.status === 'occupied' && r.currentGuest) {
          const rate = r.currentGuest.nightlyRate;
          const gstRate = getRoomGstRate(rate, threshold);
          const gstAmount = Math.round((rate * gstRate) / 100);
          extraCharges.push({
            id: `fc-na-${Date.now()}-${r.number}`,
            date: prev.businessDate,
            description: `Night Audit Room Tariff (${prev.businessDate} · ${r.currentGuest.mealPlan ?? 'EP'})`,
            category: 'room',
            amount: rate,
            gstRate,
            gstAmount,
            total: rate + gstAmount,
          });
        }

        const roomKots = roomKotsByRoom.get(r.number) ?? [];
        for (const kot of roomKots) {
          const base = Math.max(0, kot.subtotal - (kot.discountAmount ?? 0));
          extraCharges.push({
            id: `fc-na-pos-${kot.id}`,
            date: prev.businessDate,
            description: `Night Audit Auto-Posted ${kot.kotNumber} (${kot.outlet ?? 'In-Room Dining'})`,
            category: 'fnb',
            amount: base,
            gstRate: 5,
            gstAmount: kot.gstAmount,
            total: kot.total,
          });
        }

        if (extraCharges.length === 0) return r;
        return {
          ...r,
          folioCharges: [...r.folioCharges, ...extraCharges],
        };
      });

      const { updatedKots, updatedTables } = closeoutKotsAndTablesForNightAudit(
        prev.kots,
        prev.tables,
        autoSettleOpenKots
      );

      const auditLedgers: LedgerEntry[] = [];
      const seq = prev.nightAudits.length + 1;

      if (summary.roomBaseTotal > 0) {
        auditLedgers.push({
          id: `led-na-room-${Date.now()}`,
          voucherNo: `NA-RM-${seq}`,
          date: prev.businessDate,
          type: 'Income',
          category: 'Room Revenue',
          description: `Night Audit Room Revenue (${summary.occupiedCount} Occupied Suites · ${prev.businessDate})`,
          paymentMode: 'Room Folio',
          baseAmount: summary.roomBaseTotal,
          gstRate: summary.roomBaseTotal > 0 ? Math.round((summary.roomGstTotal / summary.roomBaseTotal) * 100) : 12,
          gstAmount: summary.roomGstTotal,
          totalAmount: summary.roomGrossTotal,
        });
      }

      if (tableKotsToLedger.length > 0) {
        const posBase = tableKotsToLedger.reduce(
          (s, k) => s + Math.max(0, k.subtotal - (k.discountAmount ?? 0)),
          0
        );
        const posGst = tableKotsToLedger.reduce((s, k) => s + k.gstAmount, 0);
        const posTotal = tableKotsToLedger.reduce((s, k) => s + k.total, 0);
        auditLedgers.push({
          id: `led-na-pos-${Date.now()}`,
          voucherNo: `NA-POS-${seq}`,
          date: prev.businessDate,
          type: 'Income',
          category: 'F&B POS',
          description: `Night Audit POS Closeout (${tableKotsToLedger.length} Open Restaurant Bills · ${prev.businessDate})`,
          paymentMode: 'Cash',
          baseAmount: posBase,
          gstRate: 5,
          gstAmount: posGst,
          totalAmount: posTotal,
        });
      }

      return {
        ...prev,
        businessDate: nextDate,
        rooms: updatedRooms,
        kots: updatedKots,
        tables: updatedTables,
        nightAudits: [snapshot, ...prev.nightAudits],
        ledgerEntries: [...auditLedgers, ...prev.ledgerEntries],
        liveEvents: pushEvent(
          prev.liveEvents,
          'Night Audit',
          `Night Audit Completed · Rolled to ${nextDate}`,
          `Rooms ${summary.occupiedCount} · POS Closed ${closedPosCount} · Total GST ₹${summary.grandTotalGst} · RevPAR ₹${summary.revpar}`,
          summary.grandTotalCloseout
        ),
      };
    });

    if (auth.currentUser?.uid && auth.currentUser?.emailVerified) {
      void saveNightAuditToCloud(
        state.propertyConfig.propertyId || 'default-property',
        snapshot
      ).catch(() => {
        // Non-blocking audit push
      });
    }

    return snapshot;
  };

  // Commercial White-Label Property Setup, Room Inventory & Staff RBAC
  const updatePropertyConfig = (patch: Partial<PropertyConfig>) => {
    commitState((prev) => {
      const nextConfig: PropertyConfig = {
        ...prev.propertyConfig,
        ...patch,
      };
      const nextRoomCategories =
        patch.clubCategoryName && patch.clubCategoryName.trim()
          ? prev.roomCategories.map((c) =>
              c.id === 'auresta-club'
                ? { ...c, name: patch.clubCategoryName!.trim() }
                : c
            )
          : prev.roomCategories;
      return {
        ...prev,
        propertyConfig: nextConfig,
        roomCategories: nextRoomCategories,
        liveEvents: pushEvent(
          prev.liveEvents,
          'Sync',
          'White-Label Brand & Tax Settings Updated',
          `${nextConfig.hotelName} (${nextConfig.softwareName || 'HotelOS Enterprise'}) · GSTIN ${
            nextConfig.gstin
          } · By ${activeOperator.fullName}`
        ),
      };
    });
  };

  const updateDashboardLayout = (nextLayout: HotelDashboardConfig) => {
    commitState((prev) => ({
      ...prev,
      propertyConfig: {
        ...prev.propertyConfig,
        dashboardLayout: nextLayout,
      },
      liveEvents: pushEvent(
        prev.liveEvents,
        'Sync',
        'Dashboard Layout Customized',
        `${prev.propertyConfig.hotelName} · Preset: ${nextLayout.presetId} (${
          nextLayout.widgets.filter((w) => w.visible).length
        } widgets, ${nextLayout.kpis.length} KPIs) · By ${activeOperator.fullName}`
      ),
    }));
  };

  const addRoomToInventory = (
    roomNumber: string,
    floor: number,
    categoryId: RoomCategoryId
  ): { ok: boolean; error?: string } => {
    const cleanNum = roomNumber.trim().toUpperCase();
    if (!cleanNum || !/^[A-Z0-9-]{2,8}$/.test(cleanNum)) {
      return { ok: false, error: 'Room number must be 2-8 alphanumeric characters (e.g. 105, 405).' };
    }
    if (state.rooms.some((r) => r.number.toUpperCase() === cleanNum)) {
      return { ok: false, error: `Room ${cleanNum} already exists in property inventory.` };
    }
    commitState((prev) => ({
      ...prev,
      rooms: [
        ...prev.rooms,
        {
          number: cleanNum,
          floor: Math.max(1, Math.min(50, Math.round(floor))),
          categoryId,
          status: 'vacant_clean' as RoomStatus,
          folioCharges: [],
        },
      ].sort((a, b) => a.floor - b.floor || a.number.localeCompare(b.number)),
      housekeeping: [
        ...prev.housekeeping,
        {
          roomNumber: cleanNum,
          attendant: HOUSEKEEPING_ATTENDANTS[0],
          priority: 'Normal',
          cleanState: 'Inspected',
          linenChanged: true,
          minibarChecked: true,
          amenitiesRestocked: true,
          lastCleanedAt: 'Ready',
        },
      ],
      liveEvents: pushEvent(
        prev.liveEvents,
        'Front Desk',
        `New Room ${cleanNum} Added to Inventory`,
        `Floor ${floor} · Added by ${activeOperator.fullName}`
      ),
    }));
    return { ok: true };
  };

  const removeRoomFromInventory = (roomNumber: string): { ok: boolean; error?: string } => {
    const target = state.rooms.find((r) => r.number === roomNumber);
    if (!target) return { ok: false, error: 'Room not found.' };
    if (target.status === 'occupied' || target.status === 'reserved') {
      return {
        ok: false,
        error: `Cannot remove Room ${roomNumber} while it is ${target.status.toUpperCase()}.`,
      };
    }
    if (state.rooms.length <= 1) {
      return { ok: false, error: 'Property must retain at least 1 active room.' };
    }
    commitState((prev) => ({
      ...prev,
      rooms: prev.rooms.filter((r) => r.number !== roomNumber),
      housekeeping: prev.housekeeping.filter((h) => h.roomNumber !== roomNumber),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Front Desk',
        `Room ${roomNumber} Retired from Inventory`,
        `Removed by ${activeOperator.fullName}`
      ),
    }));
    return { ok: true };
  };

  const updateRoomCategoryTariff = (categoryId: RoomCategoryId, tariff: number) => {
    if (tariff < 500) return;
    commitState((prev) => ({
      ...prev,
      roomCategories: prev.roomCategories.map((c) =>
        c.id === categoryId ? { ...c, tariff: Math.round(tariff) } : c
      ),
      ratePlans: prev.ratePlans.map((rp) =>
        rp.categoryId === categoryId ? { ...rp, rackRate: Math.round(tariff) } : rp
      ),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Channels',
        'Category Rack Rate Updated',
        `${categoryId} base tariff updated to ₹${Math.round(tariff)} by ${activeOperator.fullName}`
      ),
    }));
  };

  const addMenuItem = (input: Omit<MenuItem, 'id'>): { ok: boolean; error?: string } => {
    const cleanName = input.name.trim();
    if (cleanName.length < 2) {
      return { ok: false, error: 'Dish name must be at least 2 characters.' };
    }
    if (!Number.isFinite(input.price) || input.price < 10) {
      return { ok: false, error: 'Dish price must be at least ₹10.' };
    }
    const item: MenuItem = {
      ...input,
      id: `menu-${Date.now()}`,
      name: cleanName,
      price: Math.round(input.price),
      prepMinutes: Math.max(2, Math.round(input.prepMinutes || 15)),
      description: input.description.trim() || 'Prepared fresh in the hotel kitchen.',
    };
    commitState((prev) => ({
      ...prev,
      menuItems: [item, ...prev.menuItems],
      liveEvents: pushEvent(
        prev.liveEvents,
        'POS / KDS',
        `Menu Dish Added · ${cleanName}`,
        `${input.category} · ₹${item.price} · Added by ${activeOperator.fullName}`
      ),
    }));
    return { ok: true };
  };

  const updateMenuItem = (
    itemId: string,
    patch: Partial<Omit<MenuItem, 'id'>>
  ): { ok: boolean; error?: string } => {
    const existing = state.menuItems.find((m) => m.id === itemId);
    if (!existing) return { ok: false, error: 'Menu item not found.' };
    if (patch.name !== undefined && patch.name.trim().length < 2) {
      return { ok: false, error: 'Dish name must be at least 2 characters.' };
    }
    if (patch.price !== undefined && (!Number.isFinite(patch.price) || patch.price < 10)) {
      return { ok: false, error: 'Dish price must be at least ₹10.' };
    }
    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    const nextPrice = patch.price !== undefined ? Math.round(patch.price) : existing.price;
    const nextPrep =
      patch.prepMinutes !== undefined
        ? Math.max(5, Math.min(120, Math.round(patch.prepMinutes)))
        : existing.prepMinutes;
    commitState((prev) => ({
      ...prev,
      menuItems: prev.menuItems.map((m) =>
        m.id === itemId
          ? {
              ...m,
              ...patch,
              name: nextName,
              price: nextPrice,
              prepMinutes: nextPrep,
            }
          : m
      ),
      liveEvents: pushEvent(
        prev.liveEvents,
        'POS / KDS',
        `Menu Updated · ${nextName}`,
        `₹${nextPrice} · ${patch.available === false ? 'Marked Out of Stock' : 'Live'} · By ${activeOperator.fullName}`
      ),
    }));
    return { ok: true };
  };

  const toggleMenuItemAvailability = (
    itemId: string,
    available: boolean,
    outOfStockReason?: string
  ) => {
    const existing = state.menuItems.find((m) => m.id === itemId);
    if (!existing) return;
    commitState((prev) => ({
      ...prev,
      menuItems: prev.menuItems.map((m) =>
        m.id === itemId
          ? {
              ...m,
              available,
              outOfStockReason: available ? undefined : (outOfStockReason?.trim() || 'Sold out for current service'),
            }
          : m
      ),
      liveEvents: pushEvent(
        prev.liveEvents,
        'POS / KDS',
        available ? `Back In Stock · ${existing.name}` : `Marked Out of Stock · ${existing.name}`,
        `${available ? 'Available across POS & QR Menu' : outOfStockReason?.trim() || 'Sold out'} · By ${activeOperator.fullName}`
      ),
    }));
  };

  const updateMenuItemPrice = (itemId: string, price: number) => {
    if (!Number.isFinite(price) || price < 10) return;
    commitState((prev) => ({
      ...prev,
      menuItems: prev.menuItems.map((m) =>
        m.id === itemId ? { ...m, price: Math.round(price) } : m
      ),
    }));
  };

  const removeMenuItem = (itemId: string) => {
    commitState((prev) => ({
      ...prev,
      menuItems: prev.menuItems.filter((m) => m.id !== itemId),
    }));
  };

  const updateStaffVerification = (
    staffId: string,
    patch: Partial<
      Pick<
        StaffMember,
        | 'govIdType'
        | 'govIdMasked'
        | 'idVerified'
        | 'badgeCode'
        | 'signedBadgeToken'
        | 'idVerifiedAt'
        | 'baseMonthlySalaryInr'
      >
    >
  ) => {
    commitState((prev) => ({
      ...prev,
      staffMembers: prev.staffMembers.map((s) =>
        s.id === staffId ? { ...s, ...patch, lastActiveAt: new Date().toISOString() } : s
      ),
      liveEvents: pushEvent(
        prev.liveEvents,
        'Front Desk',
        `Staff ID Verified · ${staffId}`,
        `${patch.govIdType || 'ID'} ${patch.govIdMasked || ''} · Badge ${patch.badgeCode || 'Issued'}`
      ),
    }));
  };

  const addDiningTable = (
    tableNumber: string,
    seats: number,
    zone: string
  ): { ok: boolean; error?: string } => {
    const cleanNum = tableNumber.trim().toUpperCase();
    if (!cleanNum || !/^[A-Z0-9-]{2,8}$/.test(cleanNum)) {
      return { ok: false, error: 'Table code must be 2-8 characters (e.g. T13, L4, VIP1).' };
    }
    if (state.tables.some((t) => t.id.toUpperCase() === cleanNum)) {
      return { ok: false, error: `Table ${cleanNum} already exists.` };
    }
    const normalizedZone: 'Main Dining' | 'Brass Lounge' | 'Courtyard' =
      zone === 'Brass Lounge' || zone === 'Courtyard' ? zone : 'Main Dining';

    commitState((prev) => ({
      ...prev,
      tables: [
        ...prev.tables,
        {
          id: cleanNum,
          label: cleanNum,
          seats: Math.max(2, Math.min(24, Math.round(seats || 4))),
          status: 'available',
          zone: normalizedZone,
          activeKotIds: [],
        },
      ],
      liveEvents: pushEvent(
        prev.liveEvents,
        'POS / KDS',
        `Dining Table ${cleanNum} Added`,
        `${Math.max(2, Math.round(seats || 4))} seats · ${normalizedZone}`
      ),
    }));
    return { ok: true };
  };

  const removeDiningTable = (tableId: string): { ok: boolean; error?: string } => {
    const target = state.tables.find((t) => t.id === tableId);
    if (!target) return { ok: false, error: 'Table not found.' };
    if (target.status !== 'available') {
      return { ok: false, error: `Cannot remove Table ${target.label} while occupied.` };
    }
    if (state.tables.length <= 1) {
      return { ok: false, error: 'Restaurant must retain at least 1 active dining table.' };
    }
    commitState((prev) => ({
      ...prev,
      tables: prev.tables.filter((t) => t.id !== tableId),
    }));
    return { ok: true };
  };

  const addStaffMember = (input: Omit<StaffMember, 'id' | 'lastActiveAt'>) => {
    const newStaff: StaffMember = {
      ...input,
      id: `staff-${Date.now()}`,
      lastActiveAt: nowTimeLabel(),
    };
    commitState((prev) => ({
      ...prev,
      staffMembers: [...prev.staffMembers, newStaff],
      liveEvents: pushEvent(
        prev.liveEvents,
        'Sync',
        `Staff Account Added · ${input.fullName}`,
        `Role: ${input.role} (${input.department})`
      ),
    }));
  };

  const toggleStaffMemberActive = (staffId: string) => {
    commitState((prev) => ({
      ...prev,
      staffMembers: prev.staffMembers.map((s) =>
        s.id === staffId ? { ...s, active: !s.active } : s
      ),
    }));
  };

  const setActiveOperator = (staffId: string) => {
    commitState((prev) => {
      const target = prev.staffMembers.find((s) => s.id === staffId);
      if (!target) return prev;
      return {
        ...prev,
        activeOperatorId: staffId,
        staffMembers: prev.staffMembers.map((s) =>
          s.id === staffId ? { ...s, lastActiveAt: nowTimeLabel() } : s
        ),
      };
    });
  };

  const closeCashierShift = (input: {
    shiftName: CashierShiftRecord['shiftName'];
    cashierName: string;
    countedCash: number;
    notes: string;
  }): CashierShiftRecord => {
    const current = latestStateRef.current;
    const summary = computeCashierShiftSummary(current.ledgerEntries, current.businessDate);
    const counted = Math.max(0, Math.round(input.countedCash));
    const variance = counted - summary.expectedCash;
    const record: CashierShiftRecord = {
      id: `cs-${Date.now()}`,
      businessDate: current.businessDate,
      shiftName: input.shiftName,
      cashierName: input.cashierName.trim() || activeOperator.fullName,
      closedAt: `${current.businessDate} ${nowTimeLabel()}`,
      expectedCash: summary.expectedCash,
      countedCash: counted,
      cashVariance: variance,
      upiTotal: summary.upiTotal,
      cardTotal: summary.cardTotal,
      bankTransferTotal: summary.bankTransferTotal,
      corporateCreditTotal: summary.corporateCreditTotal,
      grandCollection: summary.grandCollection,
      notes: input.notes.trim() || 'Shift reconciled and handed over.',
    };
    commitState((prev) => ({
      ...prev,
      cashierShifts: [record, ...prev.cashierShifts],
      liveEvents: pushEvent(
        prev.liveEvents,
        'Night Audit',
        `${record.shiftName} Closed · ${record.cashierName}`,
        `Cash Counted ₹${counted} · Variance ₹${variance} · Total Collections ₹${summary.grandCollection}`,
        summary.grandCollection
      ),
    }));
    return record;
  };

  const importPropertyBackup = (rawJson: string): { ok: boolean; error?: string } => {
    try {
      const parsed = JSON.parse(rawJson) as Partial<AurestaState>;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.rooms) || parsed.rooms.length === 0) {
        return { ok: false, error: 'Invalid backup file: missing hotel rooms array.' };
      }
      const hydrated = mergeWithInitialState(parsed);
      persistSnapshotLocally(hydrated);
      setState(hydrated);
      channelRef.current?.postMessage({ type: 'STATE_SYNC', payload: hydrated });
      scheduleCloudPush(hydrated);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Could not parse JSON backup file.' };
    }
  };

  const initializeBlankHotel = (config: Partial<PropertyConfig>) => {
    const fresh = createBlankClientHotelState(config);
    persistSnapshotLocally(fresh);
    setState(fresh);
    channelRef.current?.postMessage({ type: 'STATE_SYNC', payload: fresh });
    scheduleCloudPush(fresh);
  };

  // WhatsApp & Sync
  const updateWhatsAppNumbers = (ownerPhone: string, receptionPhone: string) => {
    commitState((prev) => ({
      ...prev,
      whatsappConfig: {
        ...prev.whatsappConfig,
        ownerPhone,
        receptionPhone,
      },
      liveEvents: pushEvent(
        prev.liveEvents,
        'WhatsApp',
        'Gateway Numbers Updated',
        `Owner: ${ownerPhone} · Reception: ${receptionPhone}`
      ),
    }));
  };

  const toggleWhatsAppTrigger = (
    triggerId: AurestaState['whatsappConfig']['triggers'][number]['id']
  ) => {
    commitState((prev) => ({
      ...prev,
      whatsappConfig: {
        ...prev.whatsappConfig,
        triggers: prev.whatsappConfig.triggers.map((t) =>
          t.id === triggerId ? { ...t, enabled: !t.enabled } : t
        ),
      },
    }));
  };

  const broadcastSyncPing = () => {
    channelRef.current?.postMessage({ type: 'PING' });
    commitState((prev) => ({
      ...prev,
      liveEvents: pushEvent(
        prev.liveEvents,
        'Sync',
        'Live Server Heartbeat Broadcast',
        'Verified BroadcastChannel & Cloud/Local persistence across active terminals'
      ),
    }));
  };

  const applyLanSyncPacket = (packet: LanSyncPacket) => {
    isRemoteUpdateRef.current = true;
    commitState((prev) => {
      let nextKots = prev.kots;
      let nextRooms = prev.rooms;
      if (packet.kot) {
        nextKots = mergeLanKotTicket(prev.kots, packet.kot);
      }
      if (packet.roomPatch) {
        const { roomNumber, status } = packet.roomPatch;
        nextRooms = prev.rooms.map((r) =>
          r.number === roomNumber ? { ...r, status: status as RoomStatus } : r
        );
      }
      return {
        ...prev,
        kots: nextKots,
        rooms: nextRooms,
      };
    });
    setRemoteSyncBanner(`LAN Sync (${packet.sourceRole}): ${packet.summary}`);
  };

  const resetDemoData = () => {
    const fresh = createInitialAurestaState();
    persistSnapshotLocally(fresh);
    setState(fresh);
    channelRef.current?.postMessage({ type: 'STATE_SYNC', payload: fresh });
    scheduleCloudPush(fresh);
  };

  return (
    <AurestaContext.Provider
      value={{
        state,
        activeOperator,
        syncStatus,
        connectedTabsHint,
        cloudUser,
        authReady,
        cloudSyncState,
        cloudError,
        isOnline,
        pendingCloudModules,
        offlineOutbox,
        lastAutoSyncAt,
        autoSyncMessage,
        lastCloudLatencyMs,
        lastCloudWriteCount,
        remoteSyncBanner,
        dismissRemoteSyncBanner,
        localDbStats,
        localCheckpoints,
        createLocalCheckpoint,
        restoreLocalCheckpoint,
        removeLocalCheckpoint,
        lockPersistentStorage,
        refreshLocalDbDiagnostics,
        signInCloud,
        signOutCloud,
        syncNowToCloud,
        flushOfflineOutbox,
        recordOfflineTestMutation,
        pullFromCloud,
        whatsappModal,
        openWhatsAppModal,
        closeWhatsAppModal,
        recordWhatsAppDispatch,
        updatePropertyConfig,
        updateDashboardLayout,
        addRoomToInventory,
        removeRoomFromInventory,
        updateRoomCategoryTariff,
        addMenuItem,
        updateMenuItem,
        toggleMenuItemAvailability,
        updateMenuItemPrice,
        removeMenuItem,
        addDiningTable,
        removeDiningTable,
        addStaffMember,
        updateStaffVerification,
        toggleStaffMemberActive,
        setActiveOperator,
        importPropertyBackup,
        initializeBlankHotel,
        kycVaultRecords,
        sealGuestKycRecord,
        unsealGuestKycRecord,
        markFrroFormCFiled,
        createRoomBooking,
        createFrontDeskReservation,
        updateRoomStatus,
        checkInRoom,
        postCustomRoomCharge,
        recordRoomAdvance,
        transferRoom,
        extendRoomStay,
        applyRoomDiscount,
        checkoutRoom,
        settleRoomCheckout,
        updateHousekeepingRecord,
        createMaintenanceTicket,
        updateMaintenanceTicketStatus,
        addLostFoundItem,
        updateLostFoundStatus,
        submitQrInRoomDiningOrder,
        submitQrConciergeRequest,
        updateConciergeRequestStatus,
        fireKotOrder,
        advanceKotStatus,
        settleKotOrder,
        toggleOtaChannel,
        updateRatePlan,
        pushRatesToChannels,
        simulateOtaBooking,
        createBanquetEvent,
        recordBanquetPayment,
        updateInventoryStock,
        addInventoryItem,
        addVendor,
        createPurchaseOrder,
        updatePoStatus,
        receivePurchaseOrderGrn,
        upsertGuestProfile,
        addCorporateAccount,
        addLedgerEntry,
        closeCashierShift,
        runNightAudit,
        runSmartAutoPilot,
        applyDynamicYieldRates,
        verifyFirebaseCloud,
        updateWhatsAppNumbers,
        toggleWhatsAppTrigger,
        applyLanSyncPacket,
        broadcastSyncPing,
        resetDemoData,
      }}
    >
      {children}
    </AurestaContext.Provider>
  );
}

export function useAurestaStore(): AurestaContextValue {
  const ctx = useContext(AurestaContext);
  if (!ctx) throw new Error('useAurestaStore must be used inside AurestaProvider');
  return ctx;
}
