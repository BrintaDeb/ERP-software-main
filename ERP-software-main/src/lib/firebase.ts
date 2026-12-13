import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  collection,
  getDocs,
  limit,
  query,
  where,
  Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { AurestaState, NightAuditSnapshot, PropertyConfig } from '../types/hotel';
import { EncryptedKycVaultRecord } from './kycVault';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_SERVER_INFO = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
  authDomain: firebaseConfig.authDomain,
} as const;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface FirebaseConnectionReport {
  reachable: boolean;
  authenticated: boolean;
  emailVerified: boolean;
  userEmail: string | null;
  projectId: string;
  databaseId: string;
  propertyId: string;
  propertyDocExists: boolean;
  syncedModulesCount: number;
  latencyMs: number;
  statusMessage: string;
}

/**
 * Startup connectivity validation against Firestore Enterprise.
 */
async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

/**
 * On-demand Firebase live connectivity & Firestore sync diagnostic check.
 */
export async function verifyFirebaseLiveConnection(
  propertyId: string
): Promise<FirebaseConnectionReport> {
  const started = performance.now();
  const safePropId = sanitizeFirestoreId(propertyId, 'default-property');
  const user = auth.currentUser;
  const authenticated = Boolean(user?.uid);
  const emailVerified = Boolean(user?.emailVerified);

  let reachable = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    if (msg.includes('client is offline') || msg.includes('network') || msg.includes('unavailable')) {
      reachable = false;
    }
  }

  let propertyDocExists = false;
  let syncedModulesCount = 0;

  if (reachable && authenticated && emailVerified) {
    try {
      const propSnap = await getDoc(doc(db, 'properties', safePropId));
      propertyDocExists = propSnap.exists();
      if (propertyDocExists) {
        const modSnaps = await getDocs(
          query(collection(db, 'properties', safePropId, 'modules'), limit(15))
        );
        syncedModulesCount = modSnaps.size;
      }
    } catch {
      // Permission or offline state reported cleanly below
    }
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  let statusMessage = '';
  if (!reachable) {
    statusMessage =
      'Offline or Firestore unreachable — ERP continues running safely on local IndexedDB until network returns.';
  } else if (!authenticated) {
    statusMessage =
      'Firebase server reachable. Sign in with your verified Google account to activate real-time multi-desk Firestore sync.';
  } else if (!emailVerified) {
    statusMessage = 'Signed-in Google account requires a verified email before Firestore sync is permitted.';
  } else if (propertyDocExists) {
    statusMessage = `Live Firestore sync verified (${syncedModulesCount}/9 department modules synced in ${latencyMs}ms).`;
  } else {
    statusMessage =
      'Connected to Firebase Auth & Firestore. Click Push to Firebase to initialize your cloud property record.';
  }

  return {
    reachable,
    authenticated,
    emailVerified,
    userEmail: user?.email ?? null,
    projectId: FIREBASE_SERVER_INFO.projectId,
    databaseId: FIREBASE_SERVER_INFO.firestoreDatabaseId,
    propertyId: safePropId,
    propertyDocExists,
    syncedModulesCount,
    latencyMs,
    statusMessage,
  };
}

export async function signInStaffWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutStaff(): Promise<void> {
  await signOut(auth);
}

/**
 * Sanitizes string values defensively to guarantee adherence to firestore.rules min/maxLength limits.
 */
function clampString(val: string | undefined, maxLen: number, fallback = ''): string {
  const safe = (val ?? fallback).trim();
  const effective = safe.length > 0 ? safe : fallback.trim();
  return effective.length > maxLen ? effective.slice(0, maxLen) : effective;
}

function clampStringRange(
  val: string | undefined,
  minLen: number,
  maxLen: number,
  fallback: string
): string {
  const raw = (val ?? '').trim();
  const candidate = raw.length >= minLen ? raw : fallback.trim();
  return candidate.length > maxLen ? candidate.slice(0, maxLen) : candidate;
}

function sanitizeFirestoreId(val: string | undefined, fallback = 'default-property'): string {
  const cleaned = (val ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 128);
  return cleaned.length >= 1 ? cleaned : fallback;
}

function clampFiniteNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

/**
 * Recursively strips undefined keys from plain objects so Firestore setDoc never rejects them.
 */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function ensureUserProfiles(user: User, activePropertyId: string): Promise<void> {
  if (!user.uid || !user.emailVerified) return;
  const publicPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;
  const safePropId = sanitizeFirestoreId(activePropertyId, 'default-property');
  try {
    const pubRef = doc(db, 'users', user.uid);
    const pubSnap = await getDoc(pubRef);
    const safeName = clampStringRange(
      user.displayName || user.email?.split('@')[0],
      1,
      100,
      'Hotel Staff'
    );
    if (!pubSnap.exists()) {
      await setDoc(pubRef, {
        uid: user.uid,
        displayName: safeName,
        activePropertyId: safePropId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(pubRef, {
        displayName: safeName,
        activePropertyId: safePropId,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  try {
    const privRef = doc(db, 'users', user.uid, 'private', 'info');
    const privSnap = await getDoc(privRef);
    const safeEmail = clampStringRange(user.email ?? undefined, 3, 160, 'staff@hotel.local');
    if (!privSnap.exists()) {
      await setDoc(privRef, {
        uid: user.uid,
        email: safeEmail,
        department: 'Management',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(privRef, {
        email: safeEmail,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }
}

export type SyncedModuleKey =
  | 'rooms'
  | 'housekeeping'
  | 'pos'
  | 'channels'
  | 'inventory'
  | 'banquet'
  | 'crm'
  | 'finance'
  | 'whatsapp';

export async function savePropertyConfigToCloud(
  propertyId: string,
  config: PropertyConfig,
  businessDate: string,
  invoiceSeq: number
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || !user.emailVerified) return;

  const safePropId = sanitizeFirestoreId(propertyId, 'default-property');
  const path = `properties/${safePropId}`;
  const ref = doc(db, 'properties', safePropId);
  const safeGstin = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(config.gstin)
    ? config.gstin
    : '16AABCA9421K1Z8';
  const safeStateCode = /^[0-9]{2}$/.test(config.stateCode) ? config.stateCode : '16';
  const safePin = /^[0-9]{6}$/.test(config.pinCode) ? config.pinCode : '799003';
  const safeDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(businessDate) ? businessDate : '2026-12-05';

  const basePayload = {
    hotelName: clampStringRange(config.hotelName, 2, 120, 'Grand Heritage Hotel'),
    brandSubtitle: clampString(config.brandSubtitle, 120, 'Luxury Suites & Banquet'),
    legalName: clampStringRange(config.legalName, 2, 140, 'Grand Heritage Hospitality Pvt. Ltd.'),
    address: clampStringRange(config.address, 4, 240, '14 Heritage Avenue, City Centre'),
    city: clampStringRange(config.city, 2, 80, 'Agartala'),
    state: clampStringRange(config.state, 2, 80, 'Tripura'),
    stateCode: safeStateCode,
    pinCode: safePin,
    phone: clampStringRange(config.phone, 7, 24, '+91 98620 44500'),
    email: clampString(config.email, 160, 'concierge@grandheritage.com'),
    gstin: safeGstin,
    fssaiNo: clampString(config.fssaiNo, 20, '12625001000482'),
    invoicePrefix: clampStringRange(config.invoicePrefix, 2, 16, 'HTL-INV'),
    sacRoom: clampString(config.sacRoom, 10, '996311'),
    sacRestaurant: clampString(config.sacRestaurant, 10, '996332'),
    sacBanquet: clampString(config.sacBanquet, 10, '996334'),
    roomGstThreshold: Math.round(clampFiniteNumber(config.roomGstThreshold, 0, 100000, 7500)),
    fnbGstRate: clampFiniteNumber(config.fnbGstRate, 0, 28, 5),
    checkInTime: clampString(config.checkInTime, 16, '2:00 PM'),
    checkOutTime: clampString(config.checkOutTime, 16, '11:00 AM'),
    bankName: clampString(config.bankName, 100, 'HDFC Bank'),
    bankAccountNo: clampString(config.bankAccountNo, 32, '50200084910234'),
    bankIfsc: clampString(config.bankIfsc, 16, 'HDFC0001824'),
    upiId: clampString(config.upiId, 80, 'grandheritage@hdfcbank'),
    softwareName: clampString(config.softwareName, 80, 'HotelOS Enterprise'),
    softwareBadge: clampString(config.softwareBadge, 60, 'Enterprise Cloud ERP'),
    primaryOutletName: clampString(config.primaryOutletName, 80, 'The Grand Kitchen'),
    loungeOutletName: clampString(config.loungeOutletName, 80, 'The Terrace Lounge'),
    banquetVenueName: clampString(config.banquetVenueName, 80, 'The Grand Ballroom'),
    clubCategoryName: clampString(config.clubCategoryName, 80, 'Signature Club Room'),
    portalDomain: clampString(config.portalDomain, 120, 'https://hotel-erp.app'),
    vendorName: clampString(config.vendorName, 100, 'Hospitality ERP Systems'),
    brandMonogram: clampString(config.brandMonogram, 4, 'GH'),
    businessDate: safeDate,
    invoiceSeq: Math.round(clampFiniteNumber(invoiceSeq, 1, 9999999, 1)),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        propertyId: safePropId,
        ownerId: user.uid,
        ...basePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...basePayload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveModuleStateToCloud(
  propertyId: string,
  moduleKey: SyncedModuleKey,
  data: Record<string, unknown>,
  revision: number
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || !user.emailVerified) return;

  const safePropId = sanitizeFirestoreId(propertyId, 'default-property');
  const path = `properties/${safePropId}/modules/${moduleKey}`;
  const ref = doc(db, 'properties', safePropId, 'modules', moduleKey);
  const safeName = clampStringRange(user.displayName || user.email || undefined, 1, 100, 'Operator');
  const cleanData = stripUndefined(data);
  const safeRevision = Math.round(clampFiniteNumber(revision, 1, 10000000, 1));

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        propertyId: safePropId,
        moduleKey,
        updatedBy: user.uid,
        updatedByName: safeName,
        revision: safeRevision,
        data: cleanData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingRev = Math.round(clampFiniteNumber(snap.data()?.revision, 1, 9999999, 1));
      await updateDoc(ref, {
        updatedBy: user.uid,
        updatedByName: safeName,
        revision: Math.min(10000000, Math.max(existingRev + 1, safeRevision)),
        data: cleanData,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveNightAuditToCloud(
  propertyId: string,
  snapshot: NightAuditSnapshot
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.uid || !user.emailVerified) return;

  const safePropId = sanitizeFirestoreId(propertyId, 'default-property');
  const safeDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(snapshot.businessDate)
    ? snapshot.businessDate
    : new Date().toISOString().slice(0, 10);
  const path = `properties/${safePropId}/audits/${safeDate}`;
  const ref = doc(db, 'properties', safePropId, 'audits', safeDate);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) return; // Immutable terminal snapshot
    await setDoc(ref, {
      propertyId: safePropId,
      businessDate: safeDate,
      auditorUid: user.uid,
      auditorName: clampStringRange(snapshot.executedBy, 2, 100, 'Night Auditor'),
      occupiedRooms: Math.round(clampFiniteNumber(snapshot.occupiedRooms, 0, 5000, 0)),
      occupancyPct: clampFiniteNumber(snapshot.occupancyPct, 0, 100, 0),
      adr: clampFiniteNumber(snapshot.adr, 0, 100000000, 0),
      revpar: clampFiniteNumber(snapshot.revpar, 0, 100000000, 0),
      roomTariffPosted: clampFiniteNumber(snapshot.roomTariffPosted, 0, 1000000000, 0),
      fnbRevenue: clampFiniteNumber(snapshot.fnbRevenue, 0, 1000000000, 0),
      banquetRevenue: clampFiniteNumber(snapshot.banquetRevenue, 0, 1000000000, 0),
      totalGstCollected: clampFiniteNumber(snapshot.totalGstCollected, 0, 1000000000, 0),
      status: 'finalized',
      notes: clampString(snapshot.notes, 400, ''),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function buildModulePayloads(
  state: AurestaState
): Record<SyncedModuleKey, Record<string, unknown>> {
  return {
    rooms: {
      rooms: state.rooms,
      roomCategories: state.roomCategories,
      bookingSequence: state.bookingSequence,
    },
    housekeeping: {
      housekeeping: state.housekeeping,
      maintenanceTickets: state.maintenanceTickets,
      lostAndFound: state.lostAndFound,
      conciergeRequests: state.conciergeRequests,
      conciergeSequence: state.conciergeSequence,
    },
    pos: {
      menuItems: state.menuItems,
      tables: state.tables,
      kots: state.kots.slice(0, 120),
      settledOrders: state.settledOrders.slice(0, 120),
      kotSequence: state.kotSequence,
    },
    channels: {
      channels: state.channels,
      ratePlans: state.ratePlans,
    },
    inventory: {
      inventory: state.inventory,
      vendors: state.vendors,
      purchaseOrders: state.purchaseOrders.slice(0, 120),
    },
    banquet: {
      banquetEvents: state.banquetEvents.slice(0, 100),
    },
    crm: {
      guestProfiles: state.guestProfiles.slice(0, 200),
      corporateAccounts: state.corporateAccounts,
    },
    finance: {
      ledgerEntries: state.ledgerEntries.slice(0, 200),
      nightAudits: state.nightAudits.slice(0, 90),
      issuedInvoices: state.issuedInvoices.slice(0, 120),
      cashierShifts: state.cashierShifts.slice(0, 90),
    },
    whatsapp: {
      whatsappConfig: {
        ...state.whatsappConfig,
        logs: state.whatsappConfig.logs.slice(0, 60),
      },
      staffMembers: state.staffMembers,
      liveEvents: state.liveEvents.slice(0, 40),
    },
  };
}

export function computeStateModuleFingerprints(state: AurestaState): Record<string, string> {
  const payloads = buildModulePayloads(state);
  const hashes: Record<string, string> = {
    property: JSON.stringify({
      propertyConfig: state.propertyConfig,
      businessDate: state.businessDate,
      invoiceSequence: state.invoiceSequence,
    }),
  };
  for (const key of Object.keys(payloads) as SyncedModuleKey[]) {
    hashes[key] = JSON.stringify(payloads[key]);
  }
  return hashes;
}

export async function pushDirtyModulesToCloud(
  propertyId: string,
  state: AurestaState,
  revision: number,
  dirtyKeys: Set<string>
): Promise<{ writtenCount: number; durationMs: number }> {
  const startedAt = performance.now();
  const payloads = buildModulePayloads(state);
  let writtenCount = 0;

  // CRITICAL: Always write the parent property document FIRST before any subcollection /modules/{key}
  // writes so Firestore security rule `isPropertyOwner(propertyId)` succeeds cleanly on first connect.
  if (dirtyKeys.has('property')) {
    await savePropertyConfigToCloud(
      propertyId,
      state.propertyConfig,
      state.businessDate,
      state.invoiceSequence
    );
    writtenCount += 1;
  }

  const moduleTasks: Promise<void>[] = [];
  for (const key of Object.keys(payloads) as SyncedModuleKey[]) {
    if (dirtyKeys.has(key)) {
      moduleTasks.push(saveModuleStateToCloud(propertyId, key, payloads[key], revision));
    }
  }

  if (moduleTasks.length > 0) {
    await Promise.all(moduleTasks);
    writtenCount += moduleTasks.length;
  }

  return {
    writtenCount,
    durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
  };
}

export async function pushFullStateSnapshotToCloud(
  propertyId: string,
  state: AurestaState,
  revision: number
): Promise<{ writtenCount: number; durationMs: number }> {
  const allKeys = new Set<string>([
    'property',
    'rooms',
    'housekeeping',
    'pos',
    'channels',
    'inventory',
    'banquet',
    'crm',
    'finance',
    'whatsapp',
  ]);
  return pushDirtyModulesToCloud(propertyId, state, revision, allKeys);
}

export async function fetchPropertyFromCloud(
  propertyId: string
): Promise<Partial<AurestaState> | null> {
  const user = auth.currentUser;
  if (!user?.uid || !user.emailVerified) return null;

  const safePropId = sanitizeFirestoreId(propertyId, 'default-property');
  const propPath = `properties/${safePropId}`;
  try {
    const propSnap = await getDoc(doc(db, 'properties', safePropId));
    if (!propSnap.exists()) return null;

    const pData = propSnap.data();
    const modulesQuery = query(
      collection(db, 'properties', safePropId, 'modules'),
      limit(15)
    );
    const modSnaps = await getDocs(modulesQuery);

    const merged: Partial<AurestaState> = {
      businessDate: typeof pData.businessDate === 'string' ? pData.businessDate : undefined,
      invoiceSequence: typeof pData.invoiceSeq === 'number' ? pData.invoiceSeq : undefined,
      propertyConfig: {
        propertyId: safePropId,
        hotelName: pData.hotelName,
        brandSubtitle: pData.brandSubtitle ?? 'Luxury Suites & Banquet',
        legalName: pData.legalName,
        address: pData.address,
        city: pData.city,
        state: pData.state,
        stateCode: pData.stateCode,
        pinCode: pData.pinCode ?? '799003',
        phone: pData.phone ?? '+91 98620 44500',
        email: pData.email ?? 'concierge@grandheritage.com',
        gstin: pData.gstin,
        fssaiNo: pData.fssaiNo ?? '12625001000482',
        invoicePrefix: pData.invoicePrefix ?? 'HTL-INV',
        sacRoom: pData.sacRoom ?? '996311',
        sacRestaurant: pData.sacRestaurant ?? '996332',
        sacBanquet: pData.sacBanquet ?? '996334',
        roomGstThreshold: Number(pData.roomGstThreshold ?? 7500),
        fnbGstRate: Number(pData.fnbGstRate ?? 5),
        checkInTime: pData.checkInTime ?? '2:00 PM',
        checkOutTime: pData.checkOutTime ?? '11:00 AM',
        bankName: pData.bankName ?? 'HDFC Bank',
        bankAccountNo: pData.bankAccountNo ?? '50200084910234',
        bankIfsc: pData.bankIfsc ?? 'HDFC0001824',
        upiId: pData.upiId ?? 'grandheritage@hdfcbank',
        softwareName: pData.softwareName ?? 'HotelOS Enterprise',
        softwareBadge: pData.softwareBadge ?? 'Enterprise Cloud ERP',
        primaryOutletName: pData.primaryOutletName ?? 'The Grand Kitchen',
        loungeOutletName: pData.loungeOutletName ?? 'The Terrace Lounge',
        banquetVenueName: pData.banquetVenueName ?? 'The Grand Ballroom',
        clubCategoryName: pData.clubCategoryName ?? 'Signature Club Room',
        portalDomain: pData.portalDomain ?? 'https://hotel-erp.app',
        vendorName: pData.vendorName ?? 'Hospitality ERP Systems',
        brandMonogram: pData.brandMonogram ?? 'GH',
        licenseEdition: 'Enterprise Commercial Edition',
      },
    };

    modSnaps.forEach((docSnap) => {
      const mod = docSnap.data();
      if (mod?.data && typeof mod.data === 'object') {
        Object.assign(merged, mod.data);
      }
    });

    return merged;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, propPath);
  }
}

export function subscribePropertyCloudUpdates(
  propertyId: string,
  onRemotePatch: (patch: Partial<AurestaState>, updatedByUid: string) => void
): Unsubscribe {
  const safePropId = sanitizeFirestoreId(propertyId, 'default-property');
  const propPath = `properties/${safePropId}`;
  const modulesPath = `properties/${safePropId}/modules`;

  // Subscribe to parent property config (hotel details, businessDate, invoiceSeq)
  let initialPropSkipped = false;
  const unsubProp = onSnapshot(
    doc(db, 'properties', safePropId),
    (snap) => {
      if (!initialPropSkipped) {
        initialPropSkipped = true;
        return;
      }
      if (!snap.exists()) return;
      const pData = snap.data();
      const patch: Partial<AurestaState> = {
        businessDate: typeof pData.businessDate === 'string' ? pData.businessDate : undefined,
        invoiceSequence: typeof pData.invoiceSeq === 'number' ? pData.invoiceSeq : undefined,
        propertyConfig: {
          propertyId: safePropId,
          hotelName: pData.hotelName,
          brandSubtitle: pData.brandSubtitle ?? 'Luxury Suites & Banquet',
          legalName: pData.legalName,
          address: pData.address,
          city: pData.city,
          state: pData.state,
          stateCode: pData.stateCode,
          pinCode: pData.pinCode ?? '799003',
          phone: pData.phone ?? '+91 98620 44500',
          email: pData.email ?? 'concierge@grandheritage.com',
          gstin: pData.gstin,
          fssaiNo: pData.fssaiNo ?? '12625001000482',
          invoicePrefix: pData.invoicePrefix ?? 'HTL-INV',
          sacRoom: pData.sacRoom ?? '996311',
          sacRestaurant: pData.sacRestaurant ?? '996332',
          sacBanquet: pData.sacBanquet ?? '996334',
          roomGstThreshold: Number(pData.roomGstThreshold ?? 7500),
          fnbGstRate: Number(pData.fnbGstRate ?? 5),
          checkInTime: pData.checkInTime ?? '2:00 PM',
          checkOutTime: pData.checkOutTime ?? '11:00 AM',
          bankName: pData.bankName ?? 'HDFC Bank',
          bankAccountNo: pData.bankAccountNo ?? '50200084910234',
          bankIfsc: pData.bankIfsc ?? 'HDFC0001824',
          upiId: pData.upiId ?? 'grandheritage@hdfcbank',
          softwareName: pData.softwareName ?? 'HotelOS Enterprise',
          softwareBadge: pData.softwareBadge ?? 'Enterprise Cloud ERP',
          primaryOutletName: pData.primaryOutletName ?? 'The Grand Kitchen',
          loungeOutletName: pData.loungeOutletName ?? 'The Terrace Lounge',
          banquetVenueName: pData.banquetVenueName ?? 'The Grand Ballroom',
          clubCategoryName: pData.clubCategoryName ?? 'Signature Club Room',
          portalDomain: pData.portalDomain ?? 'https://hotel-erp.app',
          vendorName: pData.vendorName ?? 'Hospitality ERP Systems',
          brandMonogram: pData.brandMonogram ?? 'GH',
          licenseEdition: 'Enterprise Commercial Edition',
        },
      };
      onRemotePatch(patch, '');
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, propPath);
    }
  );

  // Subscribe to all departmental modules in real time
  const modulesQuery = query(collection(db, 'properties', safePropId, 'modules'), limit(15));
  const unsubModules = onSnapshot(
    modulesQuery,
    (snapshot) => {
      const combinedPatch: Partial<AurestaState> = {};
      let lastActor = '';
      let hasChanges = false;
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added' || change.type === 'modified') {
          const docData = change.doc.data();
          if (docData?.data && typeof docData.data === 'object') {
            Object.assign(combinedPatch, docData.data);
            lastActor = String(docData.updatedBy ?? '');
            hasChanges = true;
          }
        }
      });
      if (hasChanges) {
        onRemotePatch(combinedPatch, lastActor);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, modulesPath);
    }
  );

  return () => {
    unsubProp();
    unsubModules();
  };
}

// ============================================================================
// ISOLATED ZERO-PLAINTEXT ENCRYPTED KYC VAULT FIRESTORE SYNC
// ============================================================================

export async function saveEncryptedKycRecordToCloud(
  propertyId: string,
  record: EncryptedKycVaultRecord
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user?.uid || !user.emailVerified) return false;

  const safePropId = sanitizeFirestoreId(propertyId, 'default-property');
  const safeRecordId = sanitizeFirestoreId(record.id, `kyc-${Date.now()}`);
  const path = `properties/${safePropId}/kycVault/${safeRecordId}`;
  const ref = doc(db, 'properties', safePropId, 'kycVault', safeRecordId);

  const isoCode = /^[A-Z]{3}$/.test(record.isoCountryCode)
    ? record.isoCountryCode
    : record.citizenType === 'indian'
      ? 'IND'
      : 'OTH';

  const payload: Record<string, unknown> = {
    id: safeRecordId,
    propertyId: safePropId,
    bookingId: clampStringRange(record.bookingId, 2, 64, 'BOOKING'),
    roomNumber: clampStringRange(record.roomNumber, 1, 16, '000'),
    guestName: clampStringRange(record.guestName, 2, 100, 'Guest'),
    citizenType: record.citizenType,
    nationality: clampStringRange(record.nationality, 2, 64, 'Indian'),
    isoCountryCode: isoCode,
    documentType: record.citizenType === 'international' ? 'Passport' : record.documentType,
    maskedNumber: clampStringRange(record.maskedNumber, 4, 32, '****'),
    frroRequired: record.citizenType === 'international' ? true : Boolean(record.frroRequired),
    frroStatus: record.frroStatus,
    mrzVerified: Boolean(record.mrzVerified),
    verificationScore: Math.round(clampFiniteNumber(record.verificationScore, 0, 100, 95)),
    checksPassed: Math.round(clampFiniteNumber(record.checksPassed, 0, 30, 1)),
    checksTotal: Math.round(clampFiniteNumber(record.checksTotal, 1, 30, 1)),
    status: 'verified',
    verifiedByUid: user.uid,
    verifiedBy: clampStringRange(record.verifiedBy, 1, 100, 'Front Office'),
    documentFingerprint: record.documentFingerprint,
    algorithm: 'AES-256-GCM',
    ivHex: record.ivHex,
    saltHex: record.saltHex,
    encryptedPayload: record.encryptedPayload.slice(0, 8192),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (record.maskedVisaNumber) {
    payload.maskedVisaNumber = clampString(record.maskedVisaNumber, 32);
  }
  if (record.documentExpiry && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(record.documentExpiry)) {
    payload.documentExpiry = record.documentExpiry;
  }
  if (record.visaCategory) {
    payload.visaCategory = clampString(record.visaCategory, 64);
  }
  if (record.visaExpiry && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(record.visaExpiry)) {
    payload.visaExpiry = record.visaExpiry;
  }
  if (record.portOfEntry) {
    payload.portOfEntry = clampString(record.portOfEntry, 100);
  }

  try {
    await setDoc(ref, payload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateKycFrroStatusInCloud(
  propertyId: string,
  recordId: string,
  frroStatus: 'not_required' | 'ready_to_file' | 'filed',
  status: 'verified' | 'revoked' = 'verified'
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user?.uid || !user.emailVerified) return false;

  const safePropId = sanitizeFirestoreId(propertyId, 'default-property');
  const safeRecordId = sanitizeFirestoreId(recordId, 'invalid');
  const path = `properties/${safePropId}/kycVault/${safeRecordId}`;
  const ref = doc(db, 'properties', safePropId, 'kycVault', safeRecordId);
  try {
    await updateDoc(ref, {
      frroStatus,
      status,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchEncryptedKycVaultFromCloud(
  propertyId: string
): Promise<EncryptedKycVaultRecord[]> {
  const user = auth.currentUser;
  if (!user?.uid || !user.emailVerified) return [];

  const safePropId = sanitizeFirestoreId(propertyId, 'default-property');
  const path = `properties/${safePropId}/kycVault`;
  try {
    const q = query(
      collection(db, 'properties', safePropId, 'kycVault'),
      where('propertyId', '==', safePropId),
      limit(100)
    );
    const snap = await getDocs(q);
    const records: EncryptedKycVaultRecord[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (d && d.algorithm === 'AES-256-GCM' && typeof d.encryptedPayload === 'string') {
        records.push({
          id: String(d.id || docSnap.id),
          bookingId: String(d.bookingId || ''),
          roomNumber: String(d.roomNumber || ''),
          guestName: String(d.guestName || ''),
          citizenType: d.citizenType === 'international' ? 'international' : 'indian',
          nationality: String(d.nationality || 'Indian'),
          isoCountryCode: String(d.isoCountryCode || 'IND'),
          documentType: d.documentType,
          maskedNumber: String(d.maskedNumber || '****'),
          maskedVisaNumber: typeof d.maskedVisaNumber === 'string' ? d.maskedVisaNumber : undefined,
          documentExpiry: typeof d.documentExpiry === 'string' ? d.documentExpiry : undefined,
          visaCategory: typeof d.visaCategory === 'string' ? d.visaCategory : undefined,
          visaExpiry: typeof d.visaExpiry === 'string' ? d.visaExpiry : undefined,
          portOfEntry: typeof d.portOfEntry === 'string' ? d.portOfEntry : undefined,
          frroRequired: Boolean(d.frroRequired),
          frroStatus: d.frroStatus || 'not_required',
          mrzVerified: Boolean(d.mrzVerified),
          verificationScore: Number(d.verificationScore ?? 100),
          checksPassed: Number(d.checksPassed ?? 1),
          checksTotal: Number(d.checksTotal ?? 1),
          status: d.status === 'revoked' ? 'revoked' : 'verified',
          verifiedBy: String(d.verifiedBy || 'Front Office'),
          verifiedAt:
            typeof d.createdAt?.toDate === 'function'
              ? d.createdAt.toDate().toISOString()
              : new Date().toISOString(),
          documentFingerprint: String(d.documentFingerprint || ''),
          algorithm: 'AES-256-GCM',
          ivHex: String(d.ivHex || ''),
          saltHex: String(d.saltHex || ''),
          encryptedPayload: String(d.encryptedPayload || ''),
        });
      }
    });
    records.sort((a, b) => Date.parse(b.verifiedAt) - Date.parse(a.verifiedAt));
    return records;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

