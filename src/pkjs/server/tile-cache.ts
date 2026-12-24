// Tile cache.
//
// PebbleKit JS has no IndexedDB (iOS runs on JavaScriptCore with only
// localStorage/atob/btoa/XHR), so persistent storage is string-based and
// quota-limited. Two tiers:
//
//   1. In-memory LRU (MAX_MEMORY_TILES) — the hot path. No storage quota,
//      survives only for the session, but a render almost always reuses
//      tiles from the previous render.
//   2. Persistent localStorage cache — best effort only. Writes are wrapped
//      in try/catch; on quota errors the oldest entries are evicted and the
//      write retried once. If it still fails, the tile stays in memory only.

const MAX_MEMORY_TILES = 256;
const EVICT_BATCH = 16;
const INDEX_KEY = 'tile-cache:index';

const memory = new Map<string, Uint8Array>();

function key(z: number, x: number, y: number): string {
  return `tile:${z}/${x}/${y}`;
}

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && !!localStorage;
  } catch {
    return false;
  }
}

function encodeB64(data: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < data.length; i++) {
    binary += String.fromCharCode(data[i]);
  }
  return btoa(binary);
}

function decodeB64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function readIndex(): string[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePersistent(k: string, data: Uint8Array): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(k, encodeB64(data));
  } catch {
    // Quota exceeded (or storage unavailable): evict the oldest entries,
    // then retry once. If that still fails, keep the tile in memory only.
    const index = readIndex();
    const evicted = index.splice(0, Math.min(EVICT_BATCH, index.length));
    for (const oldKey of evicted) {
      try {
        localStorage.removeItem(oldKey);
      } catch {}
    }
    try {
      localStorage.setItem(k, encodeB64(data));
      const next = readIndex();
      next.push(k);
      localStorage.setItem(INDEX_KEY, JSON.stringify(next));
    } catch {}
    return;
  }
  const index = readIndex();
  const existing = index.indexOf(k);
  if (existing >= 0) index.splice(existing, 1);
  index.push(k);
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(index));
  } catch {}
}

function storeInMemory(k: string, data: Uint8Array): void {
  memory.delete(k);
  memory.set(k, data);
  while (memory.size > MAX_MEMORY_TILES) {
    const oldest = memory.keys().next();
    if (oldest.done) break;
    memory.delete(oldest.value);
  }
}

export function getCachedTile(z: number, x: number, y: number): Uint8Array | null {
  const k = key(z, x, y);
  const inMemory = memory.get(k);
  if (inMemory) {
    storeInMemory(k, inMemory);
    return inMemory;
  }
  if (!hasLocalStorage()) return null;
  try {
    const raw = localStorage.getItem(k);
    if (!raw) return null;
    const data = decodeB64(raw);
    storeInMemory(k, data);
    return data;
  } catch {
    return null;
  }
}

export function setCachedTile(z: number, x: number, y: number, data: Uint8Array): void {
  storeInMemory(key(z, x, y), data);
  writePersistent(key(z, x, y), data);
}
