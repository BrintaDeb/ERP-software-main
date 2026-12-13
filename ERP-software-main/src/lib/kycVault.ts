import { IdProofType } from '../types/hotel';
import {
  CitizenCategory,
  KycVerificationInput,
  KycVerificationResult,
  VisaCategory,
} from '../utils/kycVerificationEngine';
import { generateSaltHex, sha256Hex } from './securityEngine';

export interface SensitiveKycPlaintext {
  documentNumber: string;
  dateOfBirth?: string;
  documentExpiry?: string;
  visaNumber?: string;
  visaCategory?: VisaCategory;
  visaExpiry?: string;
  portOfEntry?: string;
  arrivalDateInIndia?: string;
  mrzLine1?: string;
  mrzLine2?: string;
}

export interface EncryptedKycVaultRecord {
  id: string;
  bookingId: string;
  roomNumber: string;
  guestName: string;
  citizenType: CitizenCategory;
  nationality: string;
  isoCountryCode: string;
  documentType: IdProofType;
  maskedNumber: string;
  maskedVisaNumber?: string;
  documentExpiry?: string;
  visaCategory?: string;
  visaExpiry?: string;
  portOfEntry?: string;
  frroRequired: boolean;
  frroStatus: 'not_required' | 'ready_to_file' | 'filed';
  mrzVerified: boolean;
  verificationScore: number;
  checksPassed: number;
  checksTotal: number;
  status: 'verified' | 'revoked';
  verifiedBy: string;
  verifiedAt: string;
  // Cryptographic envelope (zero raw IDs stored anywhere)
  documentFingerprint: string; // 64-hex salted SHA-256 blind index
  algorithm: 'AES-256-GCM';
  ivHex: string; // 24-hex (96-bit nonce)
  saltHex: string; // 32-hex (128-bit PBKDF2 salt)
  encryptedPayload: string; // Base64 AES-256-GCM ciphertext + 128-bit GCM auth tag
}

// ============================================================================
// 1. WEB CRYPTO AES-256-GCM AUTHENTICATED ENCRYPTION ENGINE
// ============================================================================

function hexToUint8(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAes256GcmKey(
  masterSecretHex: string,
  saltHex: string,
  usages: KeyUsage[],
  iterations = 120000
): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto is required for AES-256-GCM KYC encryption.');
  }
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    enc.encode(masterSecretHex),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  const saltBytes = hexToUint8(saltHex);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages
  );
}

export async function encryptKycPlaintext(
  plaintext: SensitiveKycPlaintext,
  masterSecretHex: string,
  aadContext: string,
  iterations = 120000
): Promise<{ ivHex: string; saltHex: string; encryptedPayload: string }> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Secure Web Crypto context (HTTPS/localhost) required to encrypt KYC vault.');
  }
  const saltHex = generateSaltHex(16); // 128-bit salt
  const ivHex = generateSaltHex(12); // 96-bit GCM nonce
  const key = await deriveAes256GcmKey(masterSecretHex, saltHex, ['encrypt'], iterations);

  const enc = new TextEncoder();
  const ivBytes = hexToUint8(ivHex);
  const aadBytes = enc.encode(aadContext);
  const dataBytes = enc.encode(JSON.stringify(plaintext));

  const cipherBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes.buffer as ArrayBuffer,
      additionalData: aadBytes.buffer as ArrayBuffer,
      tagLength: 128,
    },
    key,
    dataBytes
  );

  return {
    ivHex,
    saltHex,
    encryptedPayload: bytesToBase64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptKycPlaintext(
  envelope: { ivHex: string; saltHex: string; encryptedPayload: string },
  masterSecretHex: string,
  aadContext: string,
  iterations = 120000
): Promise<SensitiveKycPlaintext> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Secure Web Crypto context required to decrypt KYC vault.');
  }
  const key = await deriveAes256GcmKey(masterSecretHex, envelope.saltHex, ['decrypt'], iterations);
  const ivBytes = hexToUint8(envelope.ivHex);
  const aadBytes = new TextEncoder().encode(aadContext);
  const cipherBytes = base64ToBytes(envelope.encryptedPayload);

  const plainBuf = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: ivBytes.buffer as ArrayBuffer,
      additionalData: aadBytes.buffer as ArrayBuffer,
      tagLength: 128,
    },
    key,
    cipherBytes.buffer as ArrayBuffer
  );

  const decoded = new TextDecoder().decode(plainBuf);
  return JSON.parse(decoded) as SensitiveKycPlaintext;
}

export async function computeDocumentBlindFingerprint(
  pepperHex: string,
  citizenType: CitizenCategory,
  documentType: IdProofType,
  normalizedNumber: string
): Promise<string> {
  const canonical = `${pepperHex}:${citizenType}:${documentType}:${normalizedNumber.toUpperCase()}`;
  return sha256Hex(canonical);
}

export async function sealVerifiedKycRecord(params: {
  bookingId: string;
  roomNumber: string;
  input: KycVerificationInput;
  result: KycVerificationResult;
  verifiedBy: string;
  masterSecretHex: string;
  pepperHex: string;
  iterations?: number;
}): Promise<EncryptedKycVaultRecord> {
  if (!params.result.passed) {
    throw new Error('Cannot seal unverified or rejected KYC record into the encrypted vault.');
  }
  const recordId = `kyc-${Date.now()}-${generateSaltHex(4)}`;
  const aadContext = `${recordId}|${params.bookingId}|${params.result.citizenType}`;

  const plaintext: SensitiveKycPlaintext = {
    documentNumber: params.result.normalizedNumber,
    dateOfBirth: params.input.dateOfBirth?.trim() || undefined,
    documentExpiry: params.input.documentExpiry?.trim() || undefined,
    visaNumber: params.input.visaNumber?.trim().toUpperCase() || undefined,
    visaCategory: params.input.visaCategory,
    visaExpiry: params.input.visaExpiry?.trim() || undefined,
    portOfEntry: params.input.portOfEntry?.trim() || undefined,
    arrivalDateInIndia: params.input.arrivalDateInIndia?.trim() || undefined,
    mrzLine1: params.input.mrzLine1?.trim().toUpperCase() || undefined,
    mrzLine2: params.input.mrzLine2?.trim().toUpperCase() || undefined,
  };

  const [encrypted, fingerprint] = await Promise.all([
    encryptKycPlaintext(plaintext, params.masterSecretHex, aadContext, params.iterations ?? 120000),
    computeDocumentBlindFingerprint(
      params.pepperHex,
      params.result.citizenType,
      params.result.documentType,
      params.result.normalizedNumber
    ),
  ]);

  return {
    id: recordId,
    bookingId: params.bookingId,
    roomNumber: params.roomNumber,
    guestName: params.input.guestName.trim(),
    citizenType: params.result.citizenType,
    nationality: params.input.nationality.trim() || (params.result.citizenType === 'indian' ? 'Indian' : 'Foreign National'),
    isoCountryCode: (params.input.isoCountryCode || (params.result.citizenType === 'indian' ? 'IND' : 'OTH')).toUpperCase(),
    documentType: params.result.documentType,
    maskedNumber: params.result.maskedNumber,
    maskedVisaNumber: params.result.maskedVisaNumber,
    documentExpiry: params.input.documentExpiry?.trim() || undefined,
    visaCategory: params.input.visaCategory,
    visaExpiry: params.input.visaExpiry?.trim() || undefined,
    portOfEntry: params.input.portOfEntry?.trim() || undefined,
    frroRequired: params.result.frroRequired,
    frroStatus: params.result.frroRequired ? 'ready_to_file' : 'not_required',
    mrzVerified: params.result.mrzVerified,
    verificationScore: params.result.score,
    checksPassed: params.result.checks.filter((c) => c.status === 'pass').length,
    checksTotal: params.result.checks.length,
    status: 'verified',
    verifiedBy: params.verifiedBy.trim() || 'Front Office',
    verifiedAt: new Date().toISOString(),
    documentFingerprint: fingerprint,
    algorithm: 'AES-256-GCM',
    ivHex: encrypted.ivHex,
    saltHex: encrypted.saltHex,
    encryptedPayload: encrypted.encryptedPayload,
  };
}

export async function unsealKycRecord(
  record: EncryptedKycVaultRecord,
  masterSecretHex: string,
  iterations = 120000
): Promise<SensitiveKycPlaintext> {
  const aadContext = `${record.id}|${record.bookingId}|${record.citizenType}`;
  return decryptKycPlaintext(
    {
      ivHex: record.ivHex,
      saltHex: record.saltHex,
      encryptedPayload: record.encryptedPayload,
    },
    masterSecretHex,
    aadContext,
    iterations
  );
}

// ============================================================================
// 2. ISOLATED INDEXEDDB ENCRYPTED KYC VAULT & KEYSTORE (ZERO LOCALSTORAGE PII)
// ============================================================================

const KYC_DB_NAME = 'AurestaOS_KycEncryptedVaultDB';
const KYC_DB_VERSION = 1;
const KEYSTORE_STORE = 'keystore';
const RECORDS_STORE = 'kyc_records';
const MASTER_KEY_ID = 'vault_master_secrets_v1';

interface VaultMasterSecrets {
  masterSecretHex: string; // 256-bit cryptographically random key generated locally
  pepperHex: string; // 256-bit cryptographically random blind-index pepper
  createdAt: string;
}

// Ephemeral in-memory fallback for non-IndexedDB environments (e.g. Node unit tests)
let memorySecrets: VaultMasterSecrets | null = null;
let memoryRecords: EncryptedKycVaultRecord[] = [];

function openKycDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(KYC_DB_NAME, KYC_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KEYSTORE_STORE)) {
          db.createObjectStore(KEYSTORE_STORE);
        }
        if (!db.objectStoreNames.contains(RECORDS_STORE)) {
          db.createObjectStore(RECORDS_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getOrCreateVaultMasterSecrets(): Promise<VaultMasterSecrets> {
  const db = await openKycDb();
  if (!db) {
    if (!memorySecrets) {
      memorySecrets = {
        masterSecretHex: generateSaltHex(32),
        pepperHex: generateSaltHex(32),
        createdAt: new Date().toISOString(),
      };
    }
    return memorySecrets;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(KEYSTORE_STORE, 'readwrite');
      const store = tx.objectStore(KEYSTORE_STORE);
      const getReq = store.get(MASTER_KEY_ID);
      getReq.onsuccess = () => {
        const existing = getReq.result as VaultMasterSecrets | undefined;
        if (existing?.masterSecretHex && existing?.pepperHex) {
          db.close();
          resolve(existing);
          return;
        }
        const fresh: VaultMasterSecrets = {
          masterSecretHex: generateSaltHex(32),
          pepperHex: generateSaltHex(32),
          createdAt: new Date().toISOString(),
        };
        store.put(fresh, MASTER_KEY_ID);
        tx.oncomplete = () => {
          db.close();
          resolve(fresh);
        };
        tx.onerror = () => {
          db.close();
          resolve(fresh);
        };
      };
      getReq.onerror = () => {
        db.close();
        resolve({
          masterSecretHex: generateSaltHex(32),
          pepperHex: generateSaltHex(32),
          createdAt: new Date().toISOString(),
        });
      };
    } catch {
      db.close();
      resolve({
        masterSecretHex: generateSaltHex(32),
        pepperHex: generateSaltHex(32),
        createdAt: new Date().toISOString(),
      });
    }
  });
}

export async function saveEncryptedKycRecordLocally(
  record: EncryptedKycVaultRecord
): Promise<boolean> {
  const db = await openKycDb();
  if (!db) {
    memoryRecords = [record, ...memoryRecords.filter((r) => r.id !== record.id)];
    return true;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(RECORDS_STORE, 'readwrite');
      tx.objectStore(RECORDS_STORE).put(record);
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

export async function loadAllEncryptedKycRecordsLocally(): Promise<EncryptedKycVaultRecord[]> {
  const db = await openKycDb();
  if (!db) {
    return [...memoryRecords];
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(RECORDS_STORE, 'readonly');
      const req = tx.objectStore(RECORDS_STORE).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as EncryptedKycVaultRecord[]) : [];
        db.close();
        list.sort((a, b) => Date.parse(b.verifiedAt) - Date.parse(a.verifiedAt));
        resolve(list);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}
