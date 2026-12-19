// Each sparse z12 record holds roof attributes for four-by-four building tiles.
// One archive directory and a bounded set of records serve nearby camera moves.
import { PMTiles, SharedPromiseCache } from "pmtiles";
import { withDeadline } from "./network.ts";
function createRoofCatalog(repair: (codes: Set<number>) => void | undefined) {
    const controller = new AbortController(),
        records = new Map<number, { done: boolean; data?: ArrayBuffer; waiting: Set<number>; promise?: Promise<void> }>();
    const root = new URL("resources/earth/earth-data/mapped-buildings/", location.href);
    const directoryCache = new SharedPromiseCache(24),
        archives = new Map<string, PMTiles>();
    let index: Promise<Set<string>> | undefined, activeReads = 0;
    const readQueue: (() => void)[] = [];
    async function read(x: number, y: number) {
        if (activeReads < 4) activeReads++;
        else await new Promise<void>(resolve => readQueue.push(resolve));
        try {
            if (disposed) return;
            const archive = await archiveFor(x, y);
            if (!archive) return;
            return await withDeadline<Awaited<ReturnType<PMTiles["getZxy"]>>>(controller.signal, 15000, signal => archive.getZxy(12, x, y, signal));
        } finally {
            const next = readQueue.shift();
            if (next) next();
            else activeReads--;
        }
    }
    async function archiveFor(x: number, y: number) {
        index ??= withDeadline(controller.signal, 15000, async signal => {
            const response = await fetch(new URL("index.json", root), { signal });
            if (!response.ok) throw Error("Roof catalog unavailable");
            const data: unknown = await response.json();
            return data;
        })
            .then((data: unknown) => {
                if (!data || typeof data !== "object" || !("format" in data) || data.format !== "ERF4" ||
                    !("regions" in data) || !Array.isArray(data.regions) || !data.regions.every(name => typeof name === "string"))
                    throw Error("Unexpected roof catalog");
                return new Set<string>(data.regions);
            })
            .catch(error => {
                index = undefined;
                throw error;
            });
        const name = (x >> 8) + "-" + (y >> 8) + ".pmtiles";
        if (!(await index).has(name) || disposed) return;
        let archive = archives.get(name);
        if (!archive) {
            archive = new PMTiles(new URL(name, root).href, directoryCache);
            archives.set(name, archive);
            if (archives.size > 6) archives.delete(archives.keys().next().value!);
        }
        return archive;
    }
    let retryAfter = 0,
        disposed = false;
    function get(key: import("@xyzmaps/harp-geoutils").TileKey) {
        if (disposed || performance.now() < retryAfter) return;
        const x = key.column >> 2,
            y = key.row >> 2,
            id = x + 4096 * y;
        let rec = records.get(id);
        if (rec) {
            records.delete(id);
            records.set(id, rec);
            return rec;
        }
        // Let the footprint load finish before scheduling any retry for excess demand.
        if (readQueue.length >= 16) return null;
        rec = { done: false, data: undefined, waiting: new Set<number>() };
        records.set(id, rec);
        rec.promise = read(x, y)
            .then(result => {
                if (disposed) return;
                if (result && result.data.byteLength >= 4 && result.data.byteLength <= 2e6)
                    rec.data = result.data;
                if (rec.data && rec.waiting.size) repair(rec.waiting);
            })
            .catch(() => {
                records.delete(id);
                retryAfter = performance.now() + 30000;
            })
            .finally(() => {
                rec.done = true;
                rec.waiting.clear();
                for (const [k, v] of records) {
                    if (records.size <= 16) break;
                    if (v.done) records.delete(k);
                }
            });
        return rec;
    }
    return {
        get,
        dispose() {
            disposed = true;
            controller.abort();
            for (const resume of readQueue.splice(0)) resume();
            records.clear();
            archives.clear();
        }
    };
}
export { createRoofCatalog };
