/**
 * Web Crypto Local Security Architecture for Clinic OS.
 *
 * Security rules:
 * - Encrypted stores (PHI, financials, cash custody, attachments, pending sync)
 *   FAIL CLOSED when Web Crypto or IndexedDB keystore is unavailable.
 * - Never fall back silently to plaintext writes or silent empty-array returns
 *   when decryption fails.
 * - Never expose raw keys or secrets in localStorage or sessionStorage.
 */

const KEYSTORE_DB = 'clinic_os_keystore_v1';
const KEYSTORE_STORE = 'keys';
const LEGACY_MASTER_KEY_ID = 'clinic_os_local_master_aes_gcm';

export type CryptoErrorCode =
  | 'CRYPTO_UNAVAILABLE'
  | 'KEYSTORE_FAILED'
  | 'ENCRYPTION_FAILED'
  | 'DECRYPTION_FAILED';

export class ClinicCryptoError extends Error {
  public readonly code: CryptoErrorCode;

  constructor(code: CryptoErrorCode, message: string) {
    super(message);
    this.name = 'ClinicCryptoError';
    this.code = code;
  }
}

export interface EncryptedEnvelope {
  v: 1;
  iv: string; // base64 12-byte IV
  ciphertext: string; // base64 AES-GCM ciphertext
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEYSTORE_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEYSTORE_STORE)) {
        db.createObjectStore(KEYSTORE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(
        new ClinicCryptoError(
          'KEYSTORE_FAILED',
          'Unable to open Web Crypto IndexedDB keystore.'
        )
      );
  });
}

export async function getOrCreateLocalMasterKey(
  accountKeyId = LEGACY_MASTER_KEY_ID
): Promise<CryptoKey> {
  if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) {
    throw new ClinicCryptoError(
      'CRYPTO_UNAVAILABLE',
      'Web Crypto AES-GCM or IndexedDB is unavailable in this browser context.'
    );
  }

  const db = await openKeystoreDb();
  try {
    const existing = await new Promise<CryptoKey | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(KEYSTORE_STORE, 'readonly');
        const req = tx.objectStore(KEYSTORE_STORE).get(accountKeyId);
        req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
        req.onerror = () =>
          reject(
            new ClinicCryptoError(
              'KEYSTORE_FAILED',
              'Failed reading local encryption key.'
            )
          );
      }
    );

    if (existing) {
      return existing;
    }

    const generated = await globalThis.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE, 'readwrite');
      tx.objectStore(KEYSTORE_STORE).put(generated, accountKeyId);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(
          new ClinicCryptoError(
            'KEYSTORE_FAILED',
            'Failed storing local non-extractable encryption key.'
          )
        );
    });

    return generated;
  } finally {
    db.close();
  }
}

export async function encryptSensitiveJson<T>(
  data: T,
  key: CryptoKey
): Promise<EncryptedEnvelope> {
  try {
    const iv = globalThis.crypto.getRandomValues(
      new Uint8Array(new ArrayBuffer(12))
    );
    const encoded = new TextEncoder().encode(JSON.stringify(data));
    const cipherBuffer = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );
    return {
      v: 1,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    };
  } catch (err) {
    throw new ClinicCryptoError(
      'ENCRYPTION_FAILED',
      err instanceof Error ? err.message : 'AES-GCM encryption failed.'
    );
  }
}

export async function decryptSensitiveJson<T>(
  envelope: EncryptedEnvelope,
  key: CryptoKey
): Promise<T> {
  try {
    const iv = base64ToBytes(envelope.iv);
    const ciphertext = base64ToBytes(envelope.ciphertext);
    const plainBuffer = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext
    );
    const json = new TextDecoder().decode(plainBuffer);
    return JSON.parse(json) as T;
  } catch {
    throw new ClinicCryptoError(
      'DECRYPTION_FAILED',
      'Local encrypted clinic record could not be decrypted with the device key.'
    );
  }
}

export async function getWebCryptoHealthStatus(
  accountKeyId = LEGACY_MASTER_KEY_ID
): Promise<{
  available: boolean;
  keyReady: boolean;
}> {
  if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) {
    return { available: false, keyReady: false };
  }
  try {
    await getOrCreateLocalMasterKey(accountKeyId);
    return { available: true, keyReady: true };
  } catch {
    return { available: true, keyReady: false };
  }
}

export async function wipeKeystore(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(KEYSTORE_DB);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

export async function deleteLocalMasterKey(accountKeyId: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openKeystoreDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE, 'readwrite');
      tx.objectStore(KEYSTORE_STORE).delete(accountKeyId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
