"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCachedTile = getCachedTile;
exports.setCachedTile = setCachedTile;
var MAX_MEMORY_TILES = 256;
var EVICT_BATCH = 16;
var INDEX_KEY = 'tile-cache:index';
var memory = new Map();
function key(z, x, y) {
    return "tile:".concat(z, "/").concat(x, "/").concat(y);
}
function hasLocalStorage() {
    try {
        return typeof localStorage !== 'undefined' && !!localStorage;
    }
    catch (_a) {
        return false;
    }
}
function encodeB64(data) {
    var binary = '';
    for (var i = 0; i < data.length; i++) {
        binary += String.fromCharCode(data[i]);
    }
    return btoa(binary);
}
function decodeB64(b64) {
    var binary = atob(b64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}
function readIndex() {
    try {
        var raw = localStorage.getItem(INDEX_KEY);
        var parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    }
    catch (_a) {
        return [];
    }
}
function writePersistent(k, data) {
    if (!hasLocalStorage())
        return;
    try {
        localStorage.setItem(k, encodeB64(data));
    }
    catch (_a) {
        // Quota exceeded (or storage unavailable): evict the oldest entries,
        // then retry once. If that still fails, keep the tile in memory only.
        var index_1 = readIndex();
        var evicted = index_1.splice(0, Math.min(EVICT_BATCH, index_1.length));
        for (var _i = 0, evicted_1 = evicted; _i < evicted_1.length; _i++) {
            var oldKey = evicted_1[_i];
            try {
                localStorage.removeItem(oldKey);
            }
            catch (_b) { }
        }
        try {
            localStorage.setItem(k, encodeB64(data));
            var next = readIndex();
            next.push(k);
            localStorage.setItem(INDEX_KEY, JSON.stringify(next));
        }
        catch (_c) { }
        return;
    }
    var index = readIndex();
    var existing = index.indexOf(k);
    if (existing >= 0)
        index.splice(existing, 1);
    index.push(k);
    try {
        localStorage.setItem(INDEX_KEY, JSON.stringify(index));
    }
    catch (_d) { }
}
function storeInMemory(k, data) {
    memory.delete(k);
    memory.set(k, data);
    while (memory.size > MAX_MEMORY_TILES) {
        var oldest = memory.keys().next();
        if (oldest.done)
            break;
        memory.delete(oldest.value);
    }
}
function getCachedTile(z, x, y) {
    var k = key(z, x, y);
    var inMemory = memory.get(k);
    if (inMemory) {
        storeInMemory(k, inMemory);
        return inMemory;
    }
    if (!hasLocalStorage())
        return null;
    try {
        var raw = localStorage.getItem(k);
        if (!raw)
            return null;
        var data = decodeB64(raw);
        storeInMemory(k, data);
        return data;
    }
    catch (_a) {
        return null;
    }
}
function setCachedTile(z, x, y, data) {
    storeInMemory(key(z, x, y), data);
    writePersistent(key(z, x, y), data);
}
