/** 자동 저장 복구본: 데스크톱은 앱 데이터 폴더, 웹은 IndexedDB 한 칸. */
export interface RecoveryInfo {
  path: string | null;
  savedAt: number;
  title: string;
}

interface Stored {
  info: RecoveryInfo;
  bytes: Uint8Array;
}

const DB = "slideflow-web";
const STORE = "recovery";
const KEY = "current";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function saveRecovery(bytes: Uint8Array, info: RecoveryInfo): Promise<void> {
  await tx("readwrite", (s) => s.put({ info, bytes } satisfies Stored, KEY));
}

export async function loadRecovery(): Promise<Stored | null> {
  try {
    return (await tx<Stored | undefined>("readonly", (s) => s.get(KEY))) ?? null;
  } catch {
    return null; // 사생활 보호 모드 등에서 IndexedDB 를 못 쓰면 복구 없음
  }
}

export async function clearRecovery(): Promise<void> {
  try {
    await tx("readwrite", (s) => s.delete(KEY));
  } catch {
    /* 없으면 그만 */
  }
}
