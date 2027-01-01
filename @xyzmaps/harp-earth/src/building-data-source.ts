import { earthWorkerUrl } from "./worker-url";
import { DataProvider, TileDataSource, TileFactory } from "@xyzmaps/harp-mapview-decoder";
import { Tile, TileLoaderState } from "@xyzmaps/harp-mapview";
import { DecodedTile, IndexedTechnique } from "@xyzmaps/harp-datasource-protocol";
import { TileKey, webMercatorTilingScheme } from "@xyzmaps/harp-geoutils";
import * as THREE from "three";
import { TileRepairs } from "./tile-repairs";
import { attachRoofTags } from "./roof-tags.ts";
import { withDeadline } from "./network";
import { buildingWindow } from "./buildings";
import { cityView } from "./night-view";
type RoofCatalog = ReturnType<typeof import("./roof-catalog.ts").createRoofCatalog>;
export interface BuildingStats {
    measuredBuildings: number;
    shapedRoofs: number;
    tiles: number;
    buildings: number;
    pending: number;
    cache: number;
    cacheBytes: number;
    visibleBytes: number;
    requests: number;
    failures: number;
    active: boolean;
}
export interface BuildingStyle {
    create(tile: Tile): THREE.Material;
}
class BuildingProvider extends DataProvider {
    private template?: Promise<string>;
    roofShapes = false;
    private roofGeneration = 0;
    // Keep a bounded copy only while a late roof record may require a second
    // decode. The first buffer is transferred to harp's decoder worker.
    private pendingFootprints = new Map<number, ArrayBuffer>();
    private footprintBytes = 0;
    private takeFootprint(id: number) {
        const data = this.pendingFootprints.get(id);
        if (data) {
            this.pendingFootprints.delete(id);
            this.footprintBytes -= data.byteLength;
        }
        return data;
    }
    private rememberFootprint(id: number, data: ArrayBuffer) {
        if (data.byteLength > 1024 * 1024) return;
        this.takeFootprint(id);
        while (
            this.footprintBytes + data.byteLength > 4 * 1024 * 1024 ||
            this.pendingFootprints.size >= 24
        )
            this.takeFootprint(this.pendingFootprints.keys().next().value!);
        this.pendingFootprints.set(id, data.slice(0));
        this.footprintBytes += data.byteLength;
    }
    private roofCatalog?: Promise<RoofCatalog | undefined>;
    setRoofShapes(value: boolean) {
        this.roofShapes = value;
        this.roofGeneration++;
        this.pendingFootprints.clear();
        this.footprintBytes = 0;
        if (!value) {
            this.roofCatalog?.then(catalog => catalog?.dispose());
            this.roofCatalog = undefined;
        }
    }
    private roofRecord(key: TileKey) {
        if (!this.roofShapes) return;
        this.roofCatalog ??= import(/* webpackChunkName: "earth-roof-catalog" */ "./roof-catalog.ts")
            .then(({ createRoofCatalog }) =>
                createRoofCatalog((codes: Set<number>) => this.repair?.(codes))
            )
            .catch(() => undefined);
        return this.roofCatalog.then(catalog => catalog?.get(key));
    }
    repair?: (codes: Set<number>) => void;
    private readonly repairs = new TileRepairs(codes => this.repair?.(codes));
    private disposed = false;
    private controllers = new Set<AbortController>();
    private waiters: Array<{
        resolve: () => void;
        reject: (error: Error) => void;
        abort: () => void;
    }> = [];
    constructor(private stats: BuildingStats) {
        super();
    }
    ready() {
        return true;
    }
    protected connect() {
        this.repairs.connect();
        return Promise.resolve();
    }
    private acquire(signal?: AbortSignal): Promise<void> {
        if (this.disposed || signal?.aborted) {
            return Promise.reject(new DOMException("Cancelled", "AbortError"));
        }
        if (this.stats.pending < 4) {
            this.stats.pending++;
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const waiter = {
                resolve: () => {
                    signal?.removeEventListener("abort", waiter.abort);
                    resolve();
                },
                reject: (error: Error) => {
                    signal?.removeEventListener("abort", waiter.abort);
                    reject(error);
                },
                abort: () => {
                    const index = this.waiters.indexOf(waiter);
                    if (index !== -1) this.waiters.splice(index, 1);
                    waiter.reject(new DOMException("Cancelled", "AbortError"));
                }
            };
            this.waiters.push(waiter);
            signal?.addEventListener("abort", waiter.abort, { once: true });
        });
    }
    private release() {
        const waiter = this.waiters.shift();
        if (waiter) waiter.resolve();
        else this.stats.pending--;
    }
    private waitFor<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
        if (signal.aborted) return Promise.reject(new DOMException("Cancelled", "AbortError"));
        return new Promise((resolve, reject) => {
            const cleanup = () => signal.removeEventListener("abort", abort);
            const abort = () => {
                cleanup();
                reject(new DOMException("Cancelled", "AbortError"));
            };
            signal.addEventListener("abort", abort, { once: true });
            promise.then(
                value => {
                    cleanup();
                    resolve(value);
                },
                error => {
                    cleanup();
                    reject(error);
                }
            );
        });
    }
    // Share TileJSON across simultaneous near-city requests. Orbiting the
    // globe never needs the building provider's metadata.
    private async fetchTemplate(): Promise<string> {
        const controller = new AbortController();
        this.controllers.add(controller);
        try {
            const template = await withDeadline(controller.signal, 15000, async (signal: AbortSignal) => {
                const response = await fetch("https://tiles.openfreemap.org/planet", { signal });
                if (!response.ok) throw Error(`Building metadata HTTP ${response.status}`);
                const metadata: unknown = await response.json();
                const tile: unknown = metadata && typeof metadata === "object" && "tiles" in metadata &&
                    Array.isArray(metadata.tiles) ? metadata.tiles[0] : undefined;
                if (typeof tile !== "string" || !["{z}", "{x}", "{y}"].every(part => tile.includes(part)))
                    throw Error("Invalid building metadata tiles");
                return tile;
            });
            if (this.disposed) throw new DOMException("Cancelled", "AbortError");
            return template;
        } finally {
            this.controllers.delete(controller);
        }
    }

    protected dispose() {
        this.disposed = true;
        this.setRoofShapes(false);
        this.repairs.dispose();
        for (const c of this.controllers) c.abort();
        for (const waiter of this.waiters.splice(0))
            waiter.reject(new DOMException("Cancelled", "AbortError"));
    }
    async getTile(key: TileKey, signal?: AbortSignal): Promise<ArrayBuffer> {
        await this.acquire(signal);
        if (this.disposed || signal?.aborted) {
            this.release();
            throw new DOMException("Cancelled", "AbortError");
        }
        const controller = new AbortController();
        const abort = () => controller.abort();
        signal?.addEventListener("abort", abort, { once: true });
        this.controllers.add(controller);
        let hasSlot = true;
        const roofRecord = this.roofRecord(key),
            generation = this.roofGeneration,
            id = key.mortonCode();
        const withRoof = async (tile: ArrayBuffer) => {
            if (!roofRecord) return tile;
            const rec = await roofRecord;
            if (generation !== this.roofGeneration) return tile;
            if (rec === null) {
                // The roof queue is full. Retry with the normal backoff and reuse this footprint.
                this.rememberFootprint(id, tile);
                this.repairs.failed(id);
                return tile;
            }
            if (rec?.data) return attachRoofTags(tile, rec.data);
            if (rec && !rec.done) {
                this.rememberFootprint(id, tile);
                rec.waiting.add(id);
            }
            return tile;
        };
        try {
            const footprint = this.takeFootprint(id);
            if (footprint) {
                this.repairs.success(id);
                return await withRoof(footprint);
            }
            for (let attempt = 0; ; attempt++) {
                this.stats.requests++;
                try {
                    this.template ??= this.fetchTemplate().catch(error => {
                        this.template = undefined;
                        throw error;
                    });
                    const template = await this.waitFor(this.template, controller.signal);
                    const url = template
                        .replace("{z}", String(key.level))
                        .replace("{x}", String(key.column))
                        .replace("{y}", String(key.row));
                    const tile = await withDeadline(controller.signal, 15000, async (signal: AbortSignal) => {
                        const response = await fetch(url, { signal });
                        if (response.status === 404 || response.status === 410) return new ArrayBuffer(0);
                        if (!response.ok) throw Error(`Building tile HTTP ${response.status}`);
                        return response.arrayBuffer();
                    });
                    this.repairs.success(key.mortonCode());
                    if (!tile.byteLength) return tile;
                    return await withRoof(tile);
                } catch (error) {
                    if (controller.signal.aborted) throw error;
                    this.stats.failures++;
                    if (attempt >= 2 || globalThis.navigator?.onLine === false) {
                        this.repairs.failed(key.mortonCode());
                        return new ArrayBuffer(0);
                    }
                    // A stalled tile must not hold a transfer slot through backoff. Keep
                    // shared metadata retries together until the template is available.
                    if (this.template) {
                        this.release();
                        hasSlot = false;
                    }
                    await new Promise<void>((resolve, reject) => {
                        const timer = setTimeout(done, 1000 * 2 ** attempt);
                        function done() {
                            controller.signal.removeEventListener("abort", cancel);
                            resolve();
                        }
                        function cancel() {
                            clearTimeout(timer);
                            reject(new DOMException("Cancelled", "AbortError"));
                        }
                        controller.signal.addEventListener("abort", cancel, { once: true });
                    });
                    if (!hasSlot) {
                        await this.acquire(controller.signal);
                        hasSlot = true;
                        controller.signal.throwIfAborted();
                    }
                }
            }
        } finally {
            this.controllers.delete(controller);
            signal?.removeEventListener("abort", abort);
            if (hasSlot) this.release();
        }
    }
}
class BuildingTile extends Tile {
    get loadingFootprint(): boolean {
        return this.tileLoader?.state === TileLoaderState.Loading;
    }

    waterMask?: Uint8Array;
    sitePoles?: Uint16Array;
    get decodedTile(): DecodedTile | undefined {
        return super.decodedTile;
    }
    set decodedTile(value: DecodedTile | undefined) {
        if (value) {
            const info = value.tileInfo as { water?: Uint8Array; sitePoles?: Uint16Array } | undefined;
            this.waterMask = info?.water;
            this.sitePoles = info?.sitePoles;
        }
        super.decodedTile = value;
    }
}
export class BuildingsDataSource extends TileDataSource {
    private focusFrame = -1;
    private focus?: ReturnType<typeof buildingWindow>;
    stationaryTileSelectionRevision = 0;
    approachFilter?: (key: TileKey) => boolean;
    readonly enableObjectFrustumCulling = true;
    readonly stats: BuildingStats;
    private readonly buildingProvider: BuildingProvider;
    setRoofShapes(value: boolean) {
        if (this.buildingProvider.roofShapes === value) return;
        this.buildingProvider.setRoofShapes(value);
        if (!this.isDetached()) {
            this.mapView.markTilesDirty(this);
            this.requestUpdate();
        }
    }
    constructor(private style: BuildingStyle) {
        const stats: BuildingStats = {
            measuredBuildings: 0,
            shapedRoofs: 0,
            tiles: 0,
            buildings: 0,
            pending: 0,
            cache: 0,
            cacheBytes: 0,
            visibleBytes: 0,
            requests: 0,
            failures: 0,
            active: false
        };
        const provider = new BuildingProvider(stats);
        super(new TileFactory(BuildingTile), {
            name: "buildings",
            tilingScheme: webMercatorTilingScheme,
            dataProvider: provider,
            concurrentDecoderServiceName: "earth-buildings",
            concurrentDecoderScriptUrl: earthWorkerUrl("earth-decoder"),
            minDataLevel: 14,
            maxDataLevel: 14,
            minDisplayLevel: 12,
            maxDisplayLevel: 22,
            maxGeometryHeight: 9000,
            minGeometryHeight: 0,
            dataSourceOrder: 1
        });
        provider.repair = codes => {
            if (this.isDetached()) return;
            this.mapView.markTilesDirty(this, tile => codes.has(tile.tileKey.mortonCode()));
            this.requestUpdate();
        };
        this.stats = stats;
        this.buildingProvider = provider;
        this.enabled = false;
    }
    warmCenter(column: number, row: number) {
        const map = this.mapView, n = 2 ** 14;
        for (let y = Math.max(0, row); y <= Math.min(n - 1, row + 1); ++y)
            for (const x of [column, column + 1]) {
                const key = TileKey.fromRowColumnLevel(y, (x + n) % n, 14);
                const tile = map.visibleTileSet.getTile(this, key, 0, map.frameNumber);
                // Match the priority of a full-screen tile while the center is approaching.
                if (tile?.tileLoader) tile.tileLoader.priority = Math.max(1, tile.tileLoader.priority);
            }
    }
    isVisible(zoom: number) {
        // The orbit pivot can fall below the display threshold before the street does.
        return super.isVisible(zoom < this.minDisplayLevel ? cityView(this.mapView)?.zoom ?? zoom : zoom);
    }
    shouldSubdivide(_zoom: number, key: TileKey) {
        return key.level < 14;
    }
    canGetTile(_zoom: number, key: TileKey) {
        if (key.level !== 14 || !this.enabled) return false;
        // Bound the native tile set to a city neighborhood. Harp handles frustum
        // selection, load cancellation, cache accounting, and geometry disposal.
        const map = this.mapView;
        if (!this.focus || this.focusFrame !== map.frameNumber) {
            this.focus = buildingWindow(map);
            this.focusFrame = map.frameNumber;
        }
        const { x, left, right, top, bottom } = this.focus;
        const u = key.column + .5 + 16384 * Math.round((x - key.column - .5) / 16384);
        if (u < left || u >= right || key.row + .5 < top || key.row + .5 >= bottom) return false;
        // Narrow new work only. Never drop a resident block or interrupt an existing transfer.
        return !this.approachFilter || this.approachFilter(key) ||
            !!this.mapView.visibleTileSet.peekCachedTile(this, key, 0);
    }
    createTileMaterial(tile: Tile, _technique: IndexedTechnique) {
        return this.style.create(tile);
    }
}
