import { getCachedTile, setCachedTile } from './tile-cache';

export const TILE_SIZE = 256;
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const UA = 'pebble-map-renderer/1.0';

// De-duplicate identical tile requests across concurrent renders.
const inflight = new Map<string, Promise<Uint8Array | null>>();

export function worldPixel(lat: number, lng: number, zoom: number) {
  const n = 2 ** zoom;
  const x = (lng + 180) / 360;
  const y =
    (1 -
      Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) /
    2;
  return { wx: x * n * TILE_SIZE, wy: y * n * TILE_SIZE };
}

export async function getTile(z: number, x: number, y: number): Promise<Uint8Array | null> {
  const cached = getCachedTile(z, x, y);
  if (cached) return cached;

  const inflightKey = `${z}/${x}/${y}`;
  const pending = inflight.get(inflightKey);
  if (pending) return pending;

  const promise = (async (): Promise<Uint8Array | null> => {
    const url = TILE_URL.replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) return null;
      const bytes = new Uint8Array(await res.arrayBuffer());
      setCachedTile(z, x, y, bytes);
      return bytes;
    } catch {
      return null;
    }
  })();
  inflight.set(inflightKey, promise);
  const result = await promise;
  inflight.delete(inflightKey);
  return result;
}
