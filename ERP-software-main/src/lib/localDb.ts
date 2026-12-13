import { AurestaState } from '../types/hotel';

const DB_NAME = 'HotelOS_LocalServerlessDB';
const DB_VERSION = 2;
const STORE_STATE = 'property_state';
const STORE_CHECKPOINTS = 'daily_checkpoints';
const STORE_CRYPTO_KEYS = 'crypto_keys';
const ACTIVE_KEY = 'active_hotel_database';
const MASTER_KEY_ID = 'aes_gcm_256_local_db_key_v1';
const MAX_CHECKPOINTS = 14;

export interface LocalDbCheckpoint {
  id: string;
  label: string;
  businessDate: string;
  savedAt: string;
  hotelName: string;
  recordCount: number;
  sizeBytes: number;
  snapshot: AurestaState;
}

interface EncryptedEnvelope {
  encrypted: true;
  alg: 'AES-256-GCM';
  version: 2;
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
  sha256Hex: string;
  savedAt: string;
  propertyId?: string;
}

interface StoredCheckpointRecord {
  id: string;
  label: string;
  businessDate: string;
  savedAt: string;
  hotelName: string;
  recordCount: number;
  sizeBytes: number;
  snapshot?: AurestaState; // Legacy v1 plaintext fallback
  encryptedSnapshot?: EncryptedEnvelope; // v2 AES-256-GCM encrypted payload
}

export interface LocalDbStats {
  engine: 'IndexedDB + AES-256-GCM Vault' | 'IndexedDB + Local Mirror' | 'LocalStorage Fallback';
  dbName: string;
  ready: boolean;
  encryptedAtRest: boolean;
  persistentGranted: boolean;
  estimatedUsageBytes: number;
  estimatedQuotaBytes: number;
  totalRecords: number;
  lastSavedAt: string | null;
  checkpointCount: number;
}

export function countHotelRecords(state: AurestaState): number {
  return (
    (state.rooms?.length ?? 0) +
    (state.menuItems?.length ?? 0) +
    (state.tables?.length ?? 0) +
    (state.kots?.length ?? 0) +
    (state.settledOrders?.length ?? 0) +
    (state.banquetEvents?.length ?? 0) +
    (state.guestProfiles?.length ?? 0) +
    (state.corporateAccounts?.length ?? 0) +
    (state.inventory?.length ?? 0) +
    (state.vendors?.length ?? 0) +
    (state.purchaseOrders?.length ?? 0) +
    (state.ledgerEntries?.length ?? 0) +
    (state.issuedInvoices?.length ?? 0) +
    (state.nightAudits?.length ?? 0) +
    (state.cashierShifts?.length ?? 0) +
    (state.staffMembers?.length ?? 0) +
    (state.maintenanceTickets?.length ?? 0) +
    (state.lostAndFound?.length ?? 0) +
    (state.conciergeRequests?.length ?? 0)
  );
}

function isWebCryptoAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.crypto !== 'undefined' &&
    typeof window.crypto.subtle !== 'undefined'
  );
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const hashBuf = await window.crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function openAurestaDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_STATE)) {
          db.createObjectStore(STORE_STATE);
        }
        if (!db.objectStoreNames.contains(STORE_CHECKPOINTS)) {
          db.createObjectStore(STORE_CHECKPOINTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_CRYPTO_KEYS)) {
          db.createObjectStore(STORE_CRYPTO_KEYS);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Retrieves or generates a non-extractable AES-256-GCM CryptoKey stored inside
 * IndexedDB's isolated `crypto_keys` store. Raw key material is NEVER exposed
 * to JavaScript, localStorage, or cookies.
 */
async function getOrCreateLocalDbKey(db: IDBDatabase): Promise<CryptoKey | null> {
  if (!isWebCryptoAvailable() || !db.objectStoreNames.contains(STORE_CRYPTO_KEYS)) {
    return null;
  }

  const existing = await new Promise<CryptoKey | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_CRYPTO_KEYS, 'readonly');
      const req = tx.objectStore(STORE_CRYPTO_KEYS).get(MASTER_KEY_ID);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val instanceof CryptoKey ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  if (existing) return existing;

  try {
    const freshKey = await window.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // Non-extractable hardware/browser-bound key handle
      ['encrypt', 'decrypt']
    );

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_CRYPTO_KEYS, 'readwrite');
        tx.objectStore(STORE_CRYPTO_KEYS).put(freshKey, MASTER_KEY_ID);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });

    return freshKey;
  } catch {
    return null;
  }
}

async function encryptJsonPayload(
  key: CryptoKey,
  data: unknown,
  savedAt: string,
  propertyId?: string
): Promise<{ envelope: EncryptedEnvelope; plaintextBytes: number }> {
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const sha256Hex = await computeSha256Hex(encoded);
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  return {
    plaintextBytes: encoded.byteLength,
    envelope: {
      encrypted: true,
      alg: 'AES-256-GCM',
      version: 2,
      iv,
      ciphertext,
      sha256Hex,
      savedAt,
      propertyId,
    },
  };
}

async function decryptJsonPayload<T>(key: CryptoKey, envelope: EncryptedEnvelope): Promise<T | null> {
  try {
    const ivBytes =
      envelope.iv instanceof Uint8Array
        ? envelope.iv
        : new Uint8Array(envelope.iv as ArrayBufferLike);
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes as BufferSource },
      key,
      envelope.ciphertext
    );
    const plainBytes = new Uint8Array(plainBuf);
    // Verify SHA-256 integrity seal before trusting decrypted state
    if (envelope.sha256Hex) {
      const actualHash = await computeSha256Hex(plainBytes);
      if (actualHash !== envelope.sha256Hex) {
        return null;
      }
    }
    const text = new TextDecoder().decode(plainBytes);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function isEncryptedEnvelope(val: unknown): val is EncryptedEnvelope {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val as EncryptedEnvelope).encrypted === true &&
      (val as EncryptedEnvelope).alg === 'AES-256-GCM' &&
      (val as EncryptedEnvelope).ciphertext
  );
}

export async function loadStateFromIndexedDb(): Promise<Partial<AurestaState> | null> {
  const db = await openAurestaDb();
  if (!db) return null;

  try {
    const rawVal = await new Promise<unknown>((resolve) => {
      try {
        const tx = db.transaction(STORE_STATE, 'readonly');
        const req = tx.objectStore(STORE_STATE).get(ACTIVE_KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    if (!rawVal || typeof rawVal !== 'object') {
      db.close();
      return null;
    }

    if (isEncryptedEnvelope(rawVal)) {
      const key = await getOrCreateLocalDbKey(db);
      db.close();
      if (!key) return null;
      const decrypted = await decryptJsonPayload<{ state?: Partial<AurestaState> }>(key, rawVal);
      if (decrypted?.state && typeof decrypted.state === 'object') {
        return decrypted.state;
      }
      return (decrypted as Partial<AurestaState>) || null;
    }

    db.close();
    // Transparent migration path for legacy v1 plaintext records
    const legacy = rawVal as { state?: Partial<AurestaState> } | Partial<AurestaState>;
    if ('state' in legacy && legacy.state && typeof legacy.state === 'object') {
      return legacy.state;
    }
    return legacy as Partial<AurestaState>;
  } catch {
    db.close();
    return null;
  }
}

export async function saveStateToIndexedDb(
  state: AurestaState
): Promise<{ ok: boolean; savedAt: string; sizeBytes: number; encrypted: boolean }> {
  const savedAt = new Date().toISOString();
  const payload = {
    version: 2,
    savedAt,
    propertyId: state.propertyConfig.propertyId,
    state,
  };

  const db = await openAurestaDb();
  if (!db) {
    return {
      ok: false,
      savedAt,
      sizeBytes: JSON.stringify(payload).length,
      encrypted: false,
    };
  }

  try {
    const key = await getOrCreateLocalDbKey(db);
    let recordToStore: unknown = payload;
    let sizeBytes = 0;
    let encrypted = false;

    if (key) {
      const enc = await encryptJsonPayload(key, payload, savedAt, state.propertyConfig.propertyId);
      recordToStore = enc.envelope;
      sizeBytes = enc.plaintextBytes;
      encrypted = true;
    } else {
      sizeBytes = JSON.stringify(payload).length;
    }

    const ok = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE_STATE, 'readwrite');
        tx.objectStore(STORE_STATE).put(recordToStore, ACTIVE_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });

    db.close();
    return { ok, savedAt, sizeBytes, encrypted };
  } catch {
    db.close();
    return { ok: false, savedAt, sizeBytes: 0, encrypted: false };
  }
}

export async function saveLocalDbCheckpoint(
  state: AurestaState,
  label: string
): Promise<LocalDbCheckpoint | null> {
  const db = await openAurestaDb();
  if (!db) return null;

  const savedAt = new Date().toISOString();
  const id = `chk-${Date.now()}`;
  const sizeBytes = JSON.stringify(state).length;
  const recordCount = countHotelRecords(state);

  try {
    const key = await getOrCreateLocalDbKey(db);
    const storedRecord: StoredCheckpointRecord = {
      id,
      label,
      businessDate: state.businessDate,
      savedAt,
      hotelName: state.propertyConfig.hotelName,
      recordCount,
      sizeBytes,
    };

    if (key) {
      const enc = await encryptJsonPayload(key, state, savedAt, state.propertyConfig.propertyId);
      storedRecord.encryptedSnapshot = enc.envelope;
    } else {
      storedRecord.snapshot = state;
    }

    const saved = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE_CHECKPOINTS, 'readwrite');
        const store = tx.objectStore(STORE_CHECKPOINTS);
        store.put(storedRecord);

        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const all = (getAllReq.result as StoredCheckpointRecord[]).sort((a, b) =>
            b.savedAt.localeCompare(a.savedAt)
          );
          if (all.length > MAX_CHECKPOINTS) {
            all.slice(MAX_CHECKPOINTS).forEach((old) => store.delete(old.id));
          }
        };

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });

    db.close();
    if (!saved) return null;

    return {
      id,
      label,
      businessDate: state.businessDate,
      savedAt,
      hotelName: state.propertyConfig.hotelName,
      recordCount,
      sizeBytes,
      snapshot: state,
    };
  } catch {
    db.close();
    return null;
  }
}

export async function listLocalDbCheckpoints(): Promise<LocalDbCheckpoint[]> {
  const db = await openAurestaDb();
  if (!db) return [];

  try {
    const rawList = await new Promise<StoredCheckpointRecord[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_CHECKPOINTS, 'readonly');
        const req = tx.objectStore(STORE_CHECKPOINTS).getAll();
        req.onsuccess = () => resolve((req.result as StoredCheckpointRecord[]) || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    const key = await getOrCreateLocalDbKey(db);
    db.close();

    const decryptedList: LocalDbCheckpoint[] = [];
    for (const item of rawList) {
      let snapshot: AurestaState | null = null;
      if (item.encryptedSnapshot && key) {
        snapshot = await decryptJsonPayload<AurestaState>(key, item.encryptedSnapshot);
      } else if (item.snapshot) {
        snapshot = item.snapshot;
      }
      if (snapshot) {
        decryptedList.push({
          id: item.id,
          label: item.label,
          businessDate: item.businessDate,
          savedAt: item.savedAt,
          hotelName: item.hotelName,
          recordCount: item.recordCount,
          sizeBytes: item.sizeBytes,
          snapshot,
        });
      }
    }

    decryptedList.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    return decryptedList;
  } catch {
    db.close();
    return [];
  }
}

export async function deleteLocalDbCheckpoint(id: string): Promise<boolean> {
  const db = await openAurestaDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHECKPOINTS, 'readwrite');
      tx.objectStore(STORE_CHECKPOINTS).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function requestWindowsPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getLocalDbDiagnostics(state: AurestaState): Promise<LocalDbStats> {
  let persistentGranted = false;
  let estimatedUsageBytes = JSON.stringify(state).length;
  let estimatedQuotaBytes = 256 * 1024 * 1024;
  let checkpointCount = 0;
  let ready = false;
  let encryptedAtRest = false;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      persistentGranted = Boolean(await navigator.storage.persisted?.());
      const estimate = await navigator.storage.estimate?.();
      if (estimate?.usage) estimatedUsageBytes = estimate.usage;
      if (estimate?.quota) estimatedQuotaBytes = estimate.quota;
    }
    const db = await openAurestaDb();
    if (db) {
      ready = true;
      const key = await getOrCreateLocalDbKey(db);
      encryptedAtRest = Boolean(key);
      db.close();
      const cps = await listLocalDbCheckpoints();
      checkpointCount = cps.length;
    }
  } catch {
    // fallback safely
  }

  return {
    engine: ready
      ? encryptedAtRest
        ? 'IndexedDB + AES-256-GCM Vault'
        : 'IndexedDB + Local Mirror'
      : 'LocalStorage Fallback',
    dbName: DB_NAME,
    ready,
    encryptedAtRest,
    persistentGranted,
    estimatedUsageBytes,
    estimatedQuotaBytes,
    totalRecords: countHotelRecords(state),
    lastSavedAt: state.lastSyncedAt || null,
    checkpointCount,
  };
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Generates a ready-to-run Windows Desktop Launcher (.bat) so any Windows 10/11 hotel
 * reception PC can open AurestaOS in standalone frameless desktop mode with a dedicated
 * isolated local profile & encrypted IndexedDB database — zero server fees, zero Node.js required.
 */
export function buildWindowsDesktopLauncherBat(appUrl: string, hotelName: string): string {
  const safeName = hotelName.replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'HotelOS Enterprise';
  const cleanUrl = appUrl.replace(/\/+$/, '') + '/?mode=os';
  return [
    '@echo off',
    `title ${safeName} - Serverless Hotel ERP (Windows Desktop Edition)`,
    'setlocal',
    `set "ERP_URL=${cleanUrl}"`,
    'set "DATA_DIR=%LOCALAPPDATA%\\HotelOS_LocalDB"',
    'if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"',
    '',
    'echo ====================================================================',
    `echo   Launching ${safeName} Desktop ERP (Encrypted Local Database)`,
    'echo   Local DB Profile: %DATA_DIR%',
    'echo ====================================================================',
    '',
    'set "EDGE=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not exist "%EDGE%" set "EDGE=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'set "CHROME=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    '',
    'if exist "%EDGE%" (',
    '  start "" "%EDGE%" --app="%ERP_URL%" --user-data-dir="%DATA_DIR%" --start-maximized',
    '  exit /b 0',
    ')',
    'if exist "%CHROME%" (',
    '  start "" "%CHROME%" --app="%ERP_URL%" --user-data-dir="%DATA_DIR%" --start-maximized',
    '  exit /b 0',
    ')',
    'start "" "%ERP_URL%"',
    'exit /b 0',
    '',
  ].join('\r\n');
}
