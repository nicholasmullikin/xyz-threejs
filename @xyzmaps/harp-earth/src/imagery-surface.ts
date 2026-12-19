import type { TileKey } from "@xyzmaps/harp-geoutils";
import type { Texture } from "three";
import { transform, type PageAddress } from "./math.ts";
import { residentPage, type ResidentPage } from "./imagery-provider.ts";

interface SurfacePage { texture: Texture; uv: number[]; fade: number; z: number }
export interface SurfaceState {
    mix: number;
    from: {entry: ResidentPage};
    to: {entry: ResidentPage};
    details?: {entry: ResidentPage; alpha: number}[];
}

// A wraparound neighbour belongs to another copy of the Mercator world.
// Select its shared edge before the sampler clamps the coordinates.
function neighbourTransform(tile: PageAddress, entry: PageAddress, sides: readonly (boolean | number)[]) {
    const uv = transform(tile, entry);
    const n = 2 ** entry.z;
    if (entry.z > 0) {
        if (sides[1] && tile.x === 2 ** tile.z - 1 && entry.x === 0) uv[2] -= n;
        else if (sides[0] && tile.x === 0 && entry.x === n - 1) uv[2] += n;
    }
    return uv;
}

const empty = Object.freeze({ base: null, details: Object.freeze([]) });
const MAX_LOOKUPS = 128;
function createSurfaceLookup(requestFrame: () => void) {
    let drawn: Set<ResidentPage> | undefined, fading = false;
    const memo = new Map<string, { base: SurfacePage | null; details: readonly SurfacePage[] }>();
    function reset() {
        drawn = undefined;
        fading = false;
        memo.clear();
    }
    function get(tileKey: Pick<TileKey, "column" | "row" | "level">, active: Iterable<SurfaceState>, samples: readonly {mx: number; my: number}[], cache: ReadonlyMap<string, ResidentPage>, limit = 4, now = performance.now()) {
        // A roof can span several terrain meshes with different transition clocks.
        // Blend from page arrival instead of inheriting any one mesh's opacity.
        function page(entry: ResidentPage): SurfacePage {
            const t = limit ? Math.min(1, Math.max(0, (now - entry.readyAt) / 200)) : 1;
            if (t < 1 && !fading) {
                fading = true;
                requestFrame();
            }
            return { texture: entry.texture, uv: transform(tile, entry), fade: t * t * (3 - 2 * t), z: entry.z };
        }
        const tile = { z: tileKey.level, x: tileKey.column, y: tileKey.row };
        const k = tile.z + "/" + tile.x + "/" + tile.y + "/" + limit;
        const cached = memo.get(k);
        if (cached) return cached;

        const details: SurfacePage[] = [];
        let base = null;
        for (let z = tile.z; z >= 0; z--) {
            const scale = 2 ** (tile.z - z);
            const ref = residentPage(
                cache,
                z + "/" + Math.floor(tile.x / scale) + "/" + Math.floor(tile.y / scale)
            );
            if (ref) {
                // Roof detail covers only part of a building tile. Keep its
                // fallback recent without pinning it or promoting canopy reads.
                if (limit) ref.last = now;
                // Keep the previous image underneath a newly arrived ancestor.
                if (base) details.unshift(base);
                base = page(ref);
                if (base.fade === 1 || details.length === limit) break;
            }
        }
        if (!limit) return base ? { base, details: empty.details } : empty;
        if (!drawn) {
            drawn = new Set();
            for (const state of active) {
                if (state.mix < 1) drawn.add(state.from.entry);
                if (state.mix > 0) drawn.add(state.to.entry);
                for (const detail of state.details || [])
                    if (detail.alpha > 0) drawn.add(detail.entry);
            }
        }
        const candidates: {entry: ResidentPage; indices: number[]}[] = [];
        function consider(entry: ResidentPage) {
            if (entry.z <= tile.z || entry.key.startsWith("c:")) return;
            const s = 2 ** (entry.z - tile.z);
            if (Math.floor(entry.x / s) !== tile.x || Math.floor(entry.y / s) !== tile.y) return;
            if (entry.compact && cache.has(entry.key.slice(2))) return;
            candidates.push({ entry, indices: [] });
        }
        for (const entry of drawn)
            if (entry && cache.get(entry.key) === entry) consider(entry);
        // Fill spare slots early without displacing pages visible on the ground.
        const spare = candidates.length + details.length < limit;
        if (spare) {
            for (const entry of cache.values())
                if (!drawn.has(entry)) consider(entry);
        }
        // At a grazing angle four roofs in the foreground may occupy more
        // pixels than a much larger patch farther back. Use the same visible
        // surface samples as the terrain stream instead of ranking by tile area.
        const relevant =
            candidates.length + details.length > limit
                ? samples.filter(
                      s =>
                          Math.floor(s.mx * 2 ** tile.z) === tile.x &&
                          Math.floor(s.my * 2 ** tile.z) === tile.y
                  )
                : [];
        const levels = relevant.map(() => details.at(-1)?.z ?? base?.z ?? 0);
        if (relevant.length) {
            for (const c of candidates) {
                const n = 2 ** c.entry.z;
                relevant.forEach((s, i) => {
                    if (Math.floor(s.mx * n) === c.entry.x && Math.floor(s.my * n) === c.entry.y)
                        c.indices.push(i);
                });
            }
        }
        while (candidates.length && details.length < limit) {
            let which = 0,
                highest = -1;
            for (let i = 0; i < candidates.length; i++) {
                const c = candidates[i];
                if (spare && drawn.has(c.entry)) break; // Already reserved, first in the list.
                let score = 2 ** (-2 * (c.entry.z - tile.z)) * 0.01;
                for (const index of c.indices) score += Math.max(0, c.entry.z - levels[index]);
                if (score > highest) {
                    highest = score;
                    which = i;
                }
            }
            const [c] = candidates.splice(which, 1);
            for (const i of c.indices) levels[i] = Math.max(levels[i], c.entry.z);
            details.push(page(c.entry));
        }
        details.sort((a, b) => a.z - b.z);
        const result = !base && !details.length ? empty : { base, details };
        if (memo.size >= MAX_LOOKUPS) memo.clear();
        memo.set(k, result);
        return result;
    }
    return {
        get, reset, empty,
        get fading() { return fading; }
    };
}
export { createSurfaceLookup, neighbourTransform };
