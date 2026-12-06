/**
 * Hearth AI — Private Local IndexedDB Media Vault
 *
 * Stores full-resolution uploaded images & files strictly on the user's own device
 * (multi-GB browser storage, 100% private, zero external accounts, zero cost).
 * Meanwhile Firestore only stores a tiny ~5KB thumbnail, saving 95%+ of the 1 GB Spark quota!
 */

const DB_NAME = 'hearth-ai-media-vault';
const STORE_NAME = 'attachments';
const DB_VERSION = 1;

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveMediaToVault(id: string, dataUrl: string): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(dataUrl, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal if IndexedDB is unavailable in private browsing
  }
}

export async function loadMediaFromVault(id: string): Promise<string | null> {
  try {
    const db = await openVaultDb();
    const res = await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const getReq = tx.objectStore(STORE_NAME).get(id);
      getReq.onsuccess = () =>
        resolve(typeof getReq.result === 'string' ? getReq.result : null);
      getReq.onerror = () => reject(getReq.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function clearMediaVault(): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
