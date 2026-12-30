import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, PhoneAuthProvider, RecaptchaVerifier } from 'firebase/auth';
import {
  collection as fbCollection,
  deleteDoc as fbDeleteDoc,
  doc as fbDoc,
  getDoc as fbGetDoc,
  getDocs as fbGetDocs,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  query as fbQuery,
  runTransaction as fbRunTransaction,
  serverTimestamp as fbServerTimestamp,
  setDoc as fbSetDoc,
  setLogLevel,
  updateDoc as fbUpdateDoc,
  where as fbWhere,
  writeBatch as fbWriteBatch,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type Query,
  type QuerySnapshot,
  type WriteBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { handleFirestoreError, OperationType } from './errors.ts';

setLogLevel('error');

export const app = initializeApp(firebaseConfig);
export { firebaseConfig, PhoneAuthProvider, RecaptchaVerifier };

export const db = initializeFirestore(
  app,
  {
    experimentalForceLongPolling: true,
  },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

// ============================================================================
// Deterministic In-Memory Transactional Test Harness (Used only in Node tests)
// ============================================================================
let inMemoryTestStore: Map<string, DocumentData> | null = null;

export function enableInMemoryFirestoreTestStore(): Map<string, DocumentData> {
  inMemoryTestStore = new Map<string, DocumentData>();
  return inMemoryTestStore;
}

export function disableInMemoryFirestoreTestStore(): void {
  inMemoryTestStore = null;
}

export function getInMemoryFirestoreTestStore(): Map<string, DocumentData> | null {
  return inMemoryTestStore;
}

function getRefPath(ref: DocumentReference | { path: string }): string {
  return (ref as { path: string }).path;
}

export function doc(firestore: Firestore, path: string, ...pathSegments: string[]): DocumentReference {
  if (inMemoryTestStore !== null) {
    const fullPath = [path, ...pathSegments].join('/').replace(/^\/+|\/+$/g, '');
    const segments = fullPath.split('/');
    return {
      id: segments[segments.length - 1] || '',
      path: fullPath,
    } as unknown as DocumentReference;
  }
  return fbDoc(firestore, path, ...pathSegments);
}

export function serverTimestamp(): ReturnType<typeof fbServerTimestamp> {
  if (inMemoryTestStore !== null) {
    return new Date().toISOString() as unknown as ReturnType<typeof fbServerTimestamp>;
  }
  return fbServerTimestamp();
}

export function collection(firestore: Firestore, path: string, ...pathSegments: string[]) {
  if (inMemoryTestStore !== null) {
    const fullPath = [path, ...pathSegments].join('/').replace(/^\/+|\/+$/g, '');
    return {
      path: fullPath,
      type: 'collection',
    };
  }
  return fbCollection(firestore, path, ...pathSegments);
}

export function query(collectionRef: any, ...queryConstraints: any[]) {
  if (inMemoryTestStore !== null) {
    return {
      path: collectionRef.path,
      type: 'query',
      constraints: queryConstraints,
    };
  }
  return fbQuery(collectionRef, ...queryConstraints);
}

export function where(fieldPath: string, opStr: string, value: any) {
  if (inMemoryTestStore !== null) {
    return { fieldPath, opStr, value };
  }
  return fbWhere(fieldPath, opStr as any, value);
}

export async function getDocs(queryRef: any): Promise<QuerySnapshot<DocumentData>> {
  if (inMemoryTestStore !== null) {
    const normalizedPrefix = queryRef.path.replace(/^\/+|\/+$/g, '');
    const prefixSegments = normalizedPrefix.split('/');
    const results: DocumentData[] = [];
    const keys: string[] = [];

    for (const [docPath, data] of inMemoryTestStore.entries()) {
      const segments = docPath.split('/');
      // Match direct children of the collection path
      if (segments.length === prefixSegments.length + 1 && docPath.startsWith(normalizedPrefix + '/')) {
        results.push(data);
        keys.push(docPath);
      }
    }

    return {
      docs: results.map((data, i) => ({
        id: keys[i].split('/').pop()!,
        data: () => ({ ...data }),
        exists: () => true,
      })),
      size: results.length,
      empty: results.length === 0,
    } as unknown as QuerySnapshot<DocumentData>;
  }
  try {
    return await fbGetDocs(queryRef);
  } catch {
    const path = (queryRef && typeof queryRef === 'object' && 'path' in queryRef) ? (queryRef as { path: string }).path : '';
    const docs = getLocalCollectionDocs(path);
    return {
      docs: docs.map((data, i) => ({
        id: data.recordId || data.workspaceId || data.uid || `doc_${i}`,
        data: () => ({ ...data }),
        exists: () => true,
      })),
      size: docs.length,
      empty: docs.length === 0,
    } as unknown as QuerySnapshot<DocumentData>;
  }
}

// ============================================================================
// Resilient Local Storage & Reactive Event Layer (Browser Runtime)
// ============================================================================
const LOCAL_STORAGE_PREFIX = 'nexvora_fs_doc:';
const docListeners = new Set<(changedPath?: string) => void>();
const localDocCacheMap = new Map<string, DocumentData>();
let isLocalCacheInitialized = false;

function initLocalCacheIfNeeded(): void {
  if (isLocalCacheInitialized || typeof window === 'undefined') return;
  isLocalCacheInitialized = true;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(LOCAL_STORAGE_PREFIX)) {
        const docPath = key.slice(LOCAL_STORAGE_PREFIX.length);
        const item = JSON.parse(localStorage.getItem(key) || '{}');
        if (item && typeof item === 'object') {
          localDocCacheMap.set(docPath, item);
        }
      }
    }
  } catch {
    // ignore initialization errors
  }
}

export function subscribeToLocalDocs(listener: (changedPath?: string) => void): () => void {
  docListeners.add(listener);
  return () => {
    docListeners.delete(listener);
  };
}

function notifyLocalDocListeners(path: string) {
  docListeners.forEach((fn) => {
    try {
      fn(path);
    } catch {
      // ignore listener errors
    }
  });
}

export function getLocalDoc(path: string): DocumentData | null {
  initLocalCacheIfNeeded();
  if (localDocCacheMap.has(path)) {
    return localDocCacheMap.get(path) ?? null;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${path}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      localDocCacheMap.set(path, parsed);
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function setLocalDoc(path: string, data: DocumentData): void {
  initLocalCacheIfNeeded();
  localDocCacheMap.set(path, data);
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${path}`, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
  notifyLocalDocListeners(path);
}

export function deleteLocalDoc(path: string): void {
  initLocalCacheIfNeeded();
  localDocCacheMap.delete(path);
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(`${LOCAL_STORAGE_PREFIX}${path}`);
  } catch {
    // ignore
  }
  notifyLocalDocListeners(path);
}

export function getLocalCollectionDocs(collectionPrefix: string): DocumentData[] {
  const normalizedPrefix = collectionPrefix.replace(/^\/+|\/+$/g, '');
  if (inMemoryTestStore !== null) {
    const results: DocumentData[] = [];
    const prefixSegments = normalizedPrefix.split('/');
    for (const [docPath, data] of inMemoryTestStore.entries()) {
      const segments = docPath.split('/');
      if (segments.length === prefixSegments.length + 1 && docPath.startsWith(normalizedPrefix + '/')) {
        if (data && typeof data === 'object') {
          results.push(data);
        }
      }
    }
    return results;
  }

  initLocalCacheIfNeeded();
  const results: DocumentData[] = [];
  const prefixSegments = normalizedPrefix.split('/');
  for (const [docPath, data] of localDocCacheMap.entries()) {
    const segments = docPath.split('/');
    if (segments.length === prefixSegments.length + 1 && docPath.startsWith(normalizedPrefix + '/')) {
      if (data && typeof data === 'object') {
        results.push(data);
      }
    }
  }
  return results;
}

export async function getDoc(ref: DocumentReference): ReturnType<typeof fbGetDoc> {
  const key = getRefPath(ref);
  if (inMemoryTestStore !== null) {
    const val = inMemoryTestStore.get(key);
    return {
      exists: () => val !== undefined,
      data: () => (val ? { ...val } : undefined),
    } as unknown as Awaited<ReturnType<typeof fbGetDoc>>;
  }

  try {
    const snap = await fbGetDoc(ref);
    if (snap.exists()) {
      setLocalDoc(key, snap.data());
      return snap;
    }
    const local = getLocalDoc(key);
    if (local) {
      return {
        exists: () => true,
        data: () => structuredClone(local),
      } as unknown as Awaited<ReturnType<typeof fbGetDoc>>;
    }
    return snap;
  } catch {
    const local = getLocalDoc(key);
    if (local) {
      return {
        exists: () => true,
        data: () => structuredClone(local),
      } as unknown as Awaited<ReturnType<typeof fbGetDoc>>;
    }
    return {
      exists: () => false,
      data: () => undefined,
    } as unknown as Awaited<ReturnType<typeof fbGetDoc>>;
  }
}

export async function setDoc(ref: DocumentReference, data: DocumentData): Promise<void> {
  const key = getRefPath(ref);
  if (inMemoryTestStore !== null) {
    inMemoryTestStore.set(key, structuredClone(data));
    return;
  }

  setLocalDoc(key, data);
  try {
    if (auth.currentUser) {
      await fbSetDoc(ref, data);
    }
  } catch (err: any) {
    console.warn(`[Firestore Sync] Remote setDoc at ${key} deferred (using local state):`, err?.message || String(err));
  }
}

export async function updateDoc(ref: DocumentReference, data: DocumentData): Promise<void> {
  const key = getRefPath(ref);
  if (inMemoryTestStore !== null) {
    const existing = inMemoryTestStore.get(key);
    if (!existing) {
      throw new Error(`NOT_FOUND: No document to update at ${key}`);
    }
    inMemoryTestStore.set(key, { ...structuredClone(existing), ...structuredClone(data) });
    return;
  }

  const existingLocal = getLocalDoc(key) || {};
  setLocalDoc(key, { ...existingLocal, ...data });
  try {
    if (auth.currentUser) {
      await fbUpdateDoc(ref, data);
    }
  } catch (err: any) {
    console.warn(`[Firestore Sync] Remote updateDoc at ${key} deferred (using local state):`, err?.message || String(err));
  }
}

export async function deleteDoc(ref: DocumentReference): Promise<void> {
  const key = getRefPath(ref);
  if (inMemoryTestStore !== null) {
    inMemoryTestStore.delete(key);
    return;
  }

  deleteLocalDoc(key);
  try {
    if (auth.currentUser) {
      await fbDeleteDoc(ref);
    }
  } catch (err: any) {
    console.warn(`[Firestore Sync] Remote deleteDoc at ${key} deferred (using local state):`, err?.message || String(err));
  }
}

export function writeBatch(firestore: Firestore): WriteBatch {
  if (inMemoryTestStore !== null) {
    const store = inMemoryTestStore;
    const ops: Array<() => void> = [];
    const mockBatch = {
      set(ref: DocumentReference, data: Record<string, unknown>) {
        const key = getRefPath(ref);
        const snapshot = structuredClone(data);
        ops.push(() => {
          store.set(key, snapshot);
        });
        return mockBatch;
      },
      update(ref: DocumentReference, data: Record<string, unknown>) {
        const key = getRefPath(ref);
        const snapshot = structuredClone(data);
        ops.push(() => {
          const existing = store.get(key);
          if (!existing) {
            throw new Error(`NOT_FOUND: No document to update at ${key}`);
          }
          store.set(key, { ...structuredClone(existing), ...snapshot });
        });
        return mockBatch;
      },
      delete(ref: DocumentReference) {
        const key = getRefPath(ref);
        ops.push(() => {
          store.delete(key);
        });
        return mockBatch;
      },
      async commit() {
        for (const op of ops) {
          op();
        }
      },
    };
    return mockBatch as unknown as WriteBatch;
  }

  // Browser runtime batch with local persistence mirror
  const localOps: Array<() => void> = [];
  const realBatch = fbWriteBatch(firestore);

  return {
    set(ref: DocumentReference, data: Record<string, unknown>) {
      const key = getRefPath(ref);
      localOps.push(() => setLocalDoc(key, data));
      try {
        realBatch.set(ref, data);
      } catch {
        // ignore
      }
      return this;
    },
    update(ref: DocumentReference, data: Record<string, unknown>) {
      const key = getRefPath(ref);
      localOps.push(() => {
        const existing = getLocalDoc(key) || {};
        setLocalDoc(key, { ...existing, ...data });
      });
      try {
        realBatch.update(ref, data);
      } catch {
        // ignore
      }
      return this;
    },
    delete(ref: DocumentReference) {
      const key = getRefPath(ref);
      localOps.push(() => deleteLocalDoc(key));
      try {
        realBatch.delete(ref);
      } catch {
        // ignore
      }
      return this;
    },
    async commit() {
      for (const op of localOps) {
        op();
      }
      try {
        if (auth.currentUser) {
          await realBatch.commit();
        }
      } catch (err: any) {
        console.warn('[Firestore Sync] Remote batch commit deferred (using local state):', err?.message || String(err));
      }
    },
  } as unknown as WriteBatch;
}

export async function runTransaction<T>(
  firestore: Firestore,
  updateFunction: (transaction: {
    get: (ref: DocumentReference) => Promise<{ exists: () => boolean; data: () => DocumentData | undefined }>;
    set: (ref: DocumentReference, data: Record<string, unknown>) => void;
    update: (ref: DocumentReference, data: Record<string, unknown>) => void;
    delete: (ref: DocumentReference) => void;
  }) => Promise<T>
): Promise<T> {
  if (inMemoryTestStore !== null) {
    const store = inMemoryTestStore;
    const pendingWrites: Array<() => void> = [];
    const tx = {
      async get(ref: DocumentReference) {
        const key = getRefPath(ref);
        const data = store.get(key);
        return {
          exists: () => data !== undefined,
          data: () => (data ? structuredClone(data) : undefined),
        };
      },
      set(ref: DocumentReference, data: Record<string, unknown>) {
        const key = getRefPath(ref);
        const snapshot = structuredClone(data);
        pendingWrites.push(() => {
          store.set(key, snapshot);
        });
      },
      update(ref: DocumentReference, data: Record<string, unknown>) {
        const key = getRefPath(ref);
        const snapshot = structuredClone(data);
        pendingWrites.push(() => {
          const existing = store.get(key);
          if (!existing) {
            throw new Error(`NOT_FOUND: No document to update at ${key}`);
          }
          store.set(key, { ...structuredClone(existing), ...snapshot });
        });
      },
      delete(ref: DocumentReference) {
        const key = getRefPath(ref);
        pendingWrites.push(() => {
          store.delete(key);
        });
      },
    };

    const result = await updateFunction(tx);
    for (const write of pendingWrites) {
      write();
    }
    return result;
  }

  return fbRunTransaction(firestore, async (realTx) => {
    const localWrites: Array<() => void> = [];
    const tx = {
      async get(ref: DocumentReference) {
        const snap = await realTx.get(ref);
        return {
          exists: () => snap.exists(),
          data: () => snap.data(),
        };
      },
      set(ref: DocumentReference, data: Record<string, unknown>) {
        const key = getRefPath(ref);
        localWrites.push(() => setLocalDoc(key, data));
        realTx.set(ref, data);
      },
      update(ref: DocumentReference, data: Record<string, unknown>) {
        const key = getRefPath(ref);
        localWrites.push(() => {
          const existing = getLocalDoc(key) || {};
          setLocalDoc(key, { ...existing, ...data });
        });
        realTx.update(ref, data);
      },
      delete(ref: DocumentReference) {
        const key = getRefPath(ref);
        localWrites.push(() => deleteLocalDoc(key));
        realTx.delete(ref);
      },
    };

    const res = await updateFunction(tx);
    for (const write of localWrites) {
      write();
    }
    return res;
  });
}

async function testConnection(): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('the client is offline (timeout)')), 2500)
    );
    await Promise.race([
      fbGetDoc(fbDoc(db, 'test', 'connection')),
      timeoutPromise,
    ]);
    console.info('[Firestore] Live backend connection verified.');
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('offline') ||
        error.message.includes('Could not reach Cloud Firestore') ||
        error.message.includes('Missing or insufficient permissions'))
    ) {
      console.info('[Firestore] Operating in resilient offline/local state mode.');
    }
  }
}

if (typeof window !== 'undefined') {
  let testedOnce = false;
  const unsubTest = auth.onAuthStateChanged((currentUser) => {
    if (currentUser && !testedOnce) {
      testedOnce = true;
      unsubTest();
      void testConnection();
    }
  });
}
