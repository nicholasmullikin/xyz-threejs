import {
    PNG_DECODER_SERVICE_TYPE, cropParentSurface, parentPatchLayout,
    TerrainBaseline, type ReliefPayload, isRasterError
} from "@xyzmaps/harp-terrain-datasource/raster";
import { earthWorkerUrl } from "./worker-url";
import * as THREE from "three";
import { DataProvider, TileDataSource, TileFactory } from "@xyzmaps/harp-mapview-decoder";
import type { DecodedTile, IndexedTechnique, ITileDecoder } from "@xyzmaps/harp-datasource-protocol";
import { Tile, DataSource, MapViewUtils, ConcurrentDecoderFacade } from "@xyzmaps/harp-mapview";
import { GeoCoordinates, TileKey, webMercatorTilingScheme } from "@xyzmaps/harp-geoutils";
import type { TileKeyEntry } from "@xyzmaps/harp-mapview";
import { setTerrainRetreat } from "@xyzmaps/harp-terrain-datasource/geomorph/index.ts";
import { createTerrainStream } from "./terrain-stream.ts";
import { regionalFallbackCut, selectTerrainTiles, surveyWindow } from "./terrain-selection.ts";
import { getTerrainMorph, getNativeTerrainSurface, terrainTopology } from "@xyzmaps/harp-terrain-datasource/geomorph/terrain-sample.ts";
import { gridWidth, terrainPositionMetadata, type TerrainPositionMetadata } from "@xyzmaps/harp-terrain-datasource/geomorph/terrain-grid.ts";
import { fetchTerrain } from "./math";
import { TerrainPack, DETAIL_BASE } from "./terrain-pack";
import type { WorldTerrain } from "./world-terrain";
import { TileRepairs } from "./tile-repairs";
import { TerrainEndpoint } from "./terrain-endpoint";
import { elevationSource, providerOf, sourcePriority } from "./terrain-providers";
export const supportsWorldTerrain = () =>
    typeof OffscreenCanvas !== "undefined" && typeof createImageBitmap === "function";
export const loadWorldTerrain = async () =>
    (await import(/* webpackChunkName: "earth-open-terrain" */ "./world-terrain")).WorldTerrain;

class TerrainProvider extends DataProvider {
    readonly openOcean = new WeakSet<TileKey>();
    private readonly repairs = new TileRepairs(codes => {
        this.health.repairAttempts += codes.size;
        this.repair?.(codes);
    });
    pack?: TerrainPack;
    world?: WorldTerrain;
    get globalBase() {
        return !this.token || (!!this.world && this.endpoint.paused);
    }
    fallback?: (key: TileKey, maxLevel?: number) => object;
    repair?: (codes: Set<number>) => void;
    private transferMs?: number;
    private closed = false;
    private readonly availabilityAtRequest = new WeakMap<object, number>();

    private guard(signal?: AbortSignal) {
        signal?.throwIfAborted();
        if (this.closed) throw new Error("Terrain provider is disposed");
    }

    private availability(key: TileKey, request = false) {
        return this.pack?.availability(key, request) ?? 0;
    }
    readonly endpoint = new TerrainEndpoint();
    readonly baseline = new TerrainBaseline();
    // A failed regional page can finish before its parent mesh. Reuse the
    // coarser page in that case so the first ready tile still has relief.
    private async parentOrCoarse(key: TileKey, signal?: AbortSignal) {
        const parent = this.fallback?.(key) as { kind: string; terrainProvider?: number } | undefined;
        if (parent?.kind === "parent-terrain-surface" && parent.terrainProvider !== 5) return parent;
        if (key.level >= 4) {
            const coarse = await this.baseline.read(key, signal, false, 3).catch(() => undefined);
            this.guard(signal);
            if (coarse) return coarse;
        }
        return parent ?? { kind: "sea-level-fallback" };
    }
    private async availableSurface(key: TileKey, signal?: AbortSignal, repair = false, remoteFailure = false) {
        this.guard(signal);
        const surface = this.fallback?.(key) as { sourceLevel?: number } | undefined;
        if ((surface?.sourceLevel ?? -1) >= Math.min(6, key.level) || !supportsWorldTerrain())
            return surface ?? { kind: "sea-level-fallback" };
        try {
            const relief = await this.baseline.read(key, signal, repair);
            this.guard(signal);
            if (!remoteFailure) this.repairs.success(key.mortonCode());
            return relief ?? surface ?? { kind: "sea-level-fallback" };
        } catch {
            this.guard(signal);
            if (!remoteFailure) this.repairs.failed(key.mortonCode());
            return this.parentOrCoarse(key, signal);
        }
    }
    private heldSurface(key: TileKey, signal: AbortSignal | undefined, repair: boolean) {
        this.guard(signal);
        this.endpoint.held.add(key);
        this.openOcean.delete(key);
        this.health.fallbackTiles++;
        return this.availableSurface(key, signal, repair);
    }
    readonly health = { fallbackTiles: 0, repairAttempts: 0, constrained: false };
    constructor(private token: string) {
        super();
    }
    ready() {
        return true;
    }
    protected connect() {
        this.repairs.connect();
        return Promise.resolve();
    }
    dispose() {
        if (this.closed) return;
        this.closed = true;
        this.baseline.dispose();
        this.endpoint.dispose();
        this.repairs.dispose();
    }
    createDecoder(): ITileDecoder {
        const worker = ConcurrentDecoderFacade.getTileDecoder(PNG_DECODER_SERVICE_TYPE, earthWorkerUrl("earth-decoder"));
        const decodeFallback = async (...args: Parameters<ITileDecoder["decodeTile"]>) => {
            const [, key, projection, controller] = args;
            let payload = args[0];
            while ("kind" in payload && payload.kind === "bundled-relief") {
                try {
                    return await worker.decodeTile(payload, key, projection, controller);
                } catch (error) {
                    this.guard(controller?.signal);
                    if (!isRasterError(error)) throw error;
                    const page = payload as ReliefPayload;
                    await this.baseline.rejectPage(page);
                    this.guard(controller?.signal);
                    this.repairs.failed(key.mortonCode());
                    payload = page.level === 4
                        ? await this.parentOrCoarse(key, controller?.signal)
                        : this.fallback?.(key) ?? { kind: "sea-level-fallback" };
                }
            }
            return worker.decodeTile(payload, key, projection, controller);
        };
        return {
            connect: () => worker.connect(),
            dispose: () => worker.dispose(),
            configure: (options, custom) => worker.configure(options, custom),
            getTileInfo: (...args) => worker.getTileInfo(...args),
            decodeTile: async (data, key, projection, controller) => {
                const signal = controller?.signal;
                for (;;) {
                    this.guard(signal);
                    const availability = this.availabilityAtRequest.get(data);
                    if (availability !== undefined && availability !== this.availability(key)) {
                        data = await this.getTile(key, signal);
                        continue;
                    }
                    const kind = "kind" in data ? data.kind : undefined;
                    const raster = data instanceof ArrayBuffer || kind === "terrarium-webp" ||
                        kind === "terrain-detail" || kind === "terrain-pack-raster";
                    let decoded: DecodedTile | undefined;
                    try {
                        decoded = await decodeFallback(data, key, projection, controller);
                    } catch (error) {
                        this.guard(signal);
                        if (!raster || !isRasterError(error)) throw error;
                        if (kind === "terrarium-webp" && "page" in data && typeof data.page === "number")
                            this.world?.rejectPage(data.page);
                        const fallback = await this.failedSurface(key, signal);
                        decoded = await decodeFallback(fallback, key, projection, controller);
                        this.guard(signal);
                        if (availability === undefined || availability === this.availability(key))
                            return decoded;
                        data = await this.getTile(key, signal);
                        continue;
                    }
                    this.guard(signal);
                    if (availability === undefined || availability === this.availability(key)) {
                        if (raster) this.repairs.success(key.mortonCode());
                        return decoded;
                    }
                    data = await this.getTile(key, signal);
                }
            }
        };
    }
    private failedSurface(key: TileKey, signal?: AbortSignal) {
        this.guard(signal);
        this.openOcean.delete(key);
        this.health.fallbackTiles++;
        const repair = this.repairs.pending(key.mortonCode());
        this.repairs.failed(key.mortonCode());
        return this.availableSurface(key, signal, repair, true);
    }
    async getTile(key: TileKey, signal?: AbortSignal) {
        for (;;) {
            this.guard(signal);
            const availability = this.availability(key, true);
            const payload = await this.readSurface(key, availability, signal);
            this.guard(signal);
            if (availability === this.availability(key)) {
                this.availabilityAtRequest.set(payload, availability);
                return payload;
            }
        }
    }

    private async readSurface(key: TileKey, kind: number, signal?: AbortSignal) {
        try {
            const start = performance.now();
            const repair = this.repairs.pending(key.mortonCode());
            if (kind) {
                // Hold the actual parent while the detail tile is in flight.
                const parent = kind !== 1 ? this.fallback?.(key, DETAIL_BASE) : undefined;
                const raster = await this.pack!.read(key, signal, repair);
                this.guard(signal);
                return kind === 1
                    ? { kind: "terrain-pack-raster", raster }
                    : {
                          kind: "terrain-detail",
                          raster,
                          parent,
                          edgeDistancePixels: this.pack!.edgeDistancePixels
                      };
            }
            // Keep the normal base through its native limit. Beyond it the world
            // directory admits only branches with published higher-detail data.
            if (this.world && (this.globalBase || key.level > DETAIL_BASE)) {
                try {
                    const open = await this.world.read(key, this.globalBase, signal, repair);
                    this.guard(signal);
                    if (open) {
                        if (this.token && this.endpoint.cooling && key.level <= DETAIL_BASE)
                            this.endpoint.held.add(key);
                        this.openOcean.delete(key);
                        return open;
                    }
                } catch (error) {
                    this.guard(signal);
                    if (this.globalBase || key.level > DETAIL_BASE) {
                        if (this.world.endpoint.held.has(key))
                            return this.availableSurface(key, signal, repair);
                        throw error;
                    }
                    // An unavailable optional survey can fall back to the regular source.
                }
            }
            if (key.level > DETAIL_BASE || !this.token)
                return this.availableSurface(key, signal, repair);
            let payload;
            try {
                payload = await this.endpoint.fetch(
                    () => fetchTerrain(key, this.token, signal, repair),
                    signal
                );
                this.guard(signal);
                this.endpoint.held.delete(key);
            } catch (error) {
                this.guard(signal);
                if (this.endpoint.cooling) {
                    this.endpoint.held.add(key);
                    // The open elevation pyramid also covers base tiles if the
                    // configured paid endpoint temporarily refuses the browser.
                    if (this.world && key.level <= DETAIL_BASE) {
                        const open = await this.world.read(key, true, signal, repair);
                        if (open) return open;
                    }
                    return this.heldSurface(key, signal, repair);
                }
                throw error;
            }
            if (payload instanceof ArrayBuffer && payload.byteLength >= 16_384) {
                const elapsed = Math.min(5000, performance.now() - start);
                this.transferMs =
                    this.transferMs === undefined
                        ? elapsed
                        : 0.75 * this.transferMs + 0.25 * elapsed;
                // Too many downloads at once delay the patch under the pointer
                // on shared connections. Hysteresis avoids switching every tile.
                if (this.transferMs > 500) this.health.constrained = true;
                else if (this.transferMs < 250) this.health.constrained = false;
            }
            if ("kind" in payload && payload.kind === "empty-ocean-dem") {
                this.openOcean.add(key);
                this.repairs.success(key.mortonCode());
            } else this.openOcean.delete(key);
            return payload;
        } catch (error) {
            if (this.closed || signal?.aborted || (error instanceof Error && error.name === "AbortError"))
                throw error;
            return this.failedSurface(key, signal);
        }
    }
}
class TangentTile extends Tile {
    constructor(source: DataSource, key: TileKey) {
        super(source, key, 0, true);
    }

    protected retainAfterLoadError() {
        return this.objects.some(object => (object as THREE.Mesh).isMesh);
    }

    protected acceptTileUpdate(decoded: DecodedTile | undefined) {
        const mesh = this.objects.find(object => (object as THREE.Mesh).isMesh) as THREE.Mesh | undefined;
        if (!mesh) return true;
        const meta = decoded?.geometries[0]?.vertexAttributes?.find(a => a.name === "position")?.metadata;
        if (!meta) return false;
        const source = this.dataSource as EarthTerrainDataSource;
        const before = elevationSource(mesh, this.tileKey.level).sourceLevel;
        const after = meta.terrainNativeSourceLevel ?? meta.terrainSourceLevel ?? this.tileKey.level;
        const oldPriority = sourcePriority(providerOf(mesh), before, source.usesOpenBase);
        const newPriority = sourcePriority(meta.terrainProvider, after, source.usesOpenBase);
        return newPriority > oldPriority || (newPriority === oldPriority && after >= before);
    }
}
export class EarthTerrainDataSource extends TileDataSource<TangentTile> {
    stationaryTileSelectionRevision = 0;
    get usesOpenBase() {
        return this.terrainProvider.globalBase;
    }
    getCachedElevationTile(row: number, column: number, level: number) {
        if (!this.isDetached())
            return this.mapView.peekCachedTile(this, TileKey.fromRowColumnLevel(row, column, level));
    }
    private readonly terrainProvider: TerrainProvider;
    constructor(
        token: string,
        packUrl?: URL,
        World?: typeof WorldTerrain
    ) {
        const provider = new TerrainProvider(token);
        super(new TileFactory(TangentTile), {
            name: "terrain",
            tilingScheme: webMercatorTilingScheme,
            dataProvider: provider,
            decoder: provider.createDecoder(),
            minDataLevel: 0,
            maxDataLevel: 15,
            minGeometryHeight: -500,
            maxGeometryHeight: 9000,
            dataSourceOrder: -1
        });
        this.terrainProvider = provider;
        provider.endpoint.changed = this.coverageChanged;
        if (packUrl) provider.pack = new TerrainPack(packUrl, region => {
            this.coverageChanged();
            if (region === undefined || this.isDetached()) return;
            this.mapView.markTilesDirty(this, tile => {
                const key = tile.tileKey;
                if (key.level <= DETAIL_BASE) return false;
                const root = key.changedLevelBy(8 - key.level);
                if (root.row * 256 + root.column !== region || !provider.pack?.availability(key, false))
                    return false;
                const mesh = tile.objects.find((object): object is THREE.Mesh => (object as THREE.Mesh).isMesh);
                return providerOf(mesh) !== 3;
            }, true);
        });
        if (World) this.enableWorld(World);
        provider.fallback = (key, maxLevel) => this.parentSurface(key, maxLevel);
        provider.endpoint.refresh = single => this.refreshHeld(provider.endpoint, single);
        provider.repair = codes => {
            if (this.isDetached()) return;
            this.mapView.markTilesDirty(this, tile => codes.has(tile.tileKey.mortonCode()), true);
            this.requestUpdate();
        };
    }
    private readonly coverageChanged = () => {
        const provider = this.terrainProvider;
        this.maxDataLevel =
            provider.world || provider.pack?.stats.indexedRegions ? 17 : DETAIL_BASE;
        this.stationaryTileSelectionRevision++;
        if (!this.isDetached()) this.requestUpdate();
    };
    private enableWorld(World: typeof WorldTerrain) {
        const world = new World(this.coverageChanged);
        this.terrainProvider.world = world;
        world.endpoint.refresh = single => this.refreshHeld(world.endpoint, single);
        this.maxDataLevel = 17;
    }
    private refreshHeld(endpoint: TerrainEndpoint, single: boolean) {
        if (this.isDetached()) return;
        const view = this.mapView;
        // Revisit one visible failure to test recovery. Once healthy, refill
        // a few at a time so a stationary camera cannot burst 100 requests.
        const entry = view.getDataSourceTiles(this);
        const visible = new Set<TileKey>();
        for (const tile of entry?.visibleTiles ?? []) visible.add(tile.tileKey);
        for (const tile of entry?.renderedTiles.values() ?? []) visible.add(tile.tileKey);
        const chosen = new Set<TileKey>();
        let remaining = false;
        for (const key of visible) {
            if (!endpoint.held.has(key)) continue;
            if (chosen.size >= (single ? 1 : 4)) {
                remaining = true;
                break;
            }
            chosen.add(key);
            endpoint.held.delete(key);
        }
        // If the probe missed every held tile, leave a deferred refresh on
        // cached fallbacks. The endpoint gate admits one probe on return.
        const deferOffscreen = !single || chosen.size === 0;
        view.markTilesDirty(
            this,
            tile =>
                chosen.has(tile.tileKey) ||
                (deferOffscreen && !visible.has(tile.tileKey) && endpoint.held.has(tile.tileKey)),
            true
        );
        if (!single && remaining && !endpoint.paused) endpoint.queue(false, 150);
        this.requestUpdate();
    }
    get terrainBaseline() {
        return this.terrainProvider.baseline.stats;
    }
    get terrainHealth() {
        return this.terrainProvider.health;
    }
    get worldTerrain() {
        return this.terrainProvider.world?.stats;
    }
    get terrainDetail() {
        return this.terrainProvider.pack?.stats;
    }
    openingTiles?: TileKey[];
    private foregroundFrame = -1;
    private foregroundZoom = 0;
    private foregroundActive = false;
    private survey?: (key: TileKey, split: boolean) => boolean;
    private foregroundFocus?: GeoCoordinates;
    private readonly lookDirection = new THREE.Vector3();
    getDataZoomLevel(zoomLevel: number) {
        const level = super.getDataZoomLevel(zoomLevel);
        if (this.isDetached()) return level;
        const map = this.mapView;
        if (this.foregroundFrame !== map.frameNumber) {
            this.foregroundFrame = map.frameNumber;
            const previousZoom = this.foregroundZoom;
            const wasActive = this.foregroundActive;
            this.foregroundActive = false;
            this.foregroundZoom = 0;
            this.foregroundFocus = undefined;
            const eye = map.camera.position;
            const radius = eye.length();
            const altitude = radius - this.projection.unitScale;
            if (level < this.maxDataLevel && altitude < 15000 && radius > 0) {
                const geo = this.projection.unprojectPoint(eye);
                const ground = map.elevationProvider?.getHeight(geo, DETAIL_BASE) ?? 0;
                const direction = map.camera.getWorldDirection(this.lookDirection);
                const downward = -direction.dot(eye) / radius;
                // The true center hit can be kilometers across a canyon. Near
                // terrain in the lower viewport still projects to many pixels.
                const range = Math.max(20, altitude - ground) / Math.max(0.2, downward);
                if (range * (wasActive ? 1.35 : 1.5) < map.targetDistance) {
                    this.foregroundActive = true;
                    const zoom = MapViewUtils.calculateZoomLevelFromDistance(map, range);
                    this.foregroundZoom = wasActive && zoom >= previousZoom - 0.18 && zoom < previousZoom + 1.18
                        ? previousZoom : Math.floor(zoom);
                    this.foregroundFocus = this.projection.unprojectPoint(
                        direction.multiplyScalar(range).add(eye)
                    );
                }
            }
            this.survey = this.maxDataLevel > DETAIL_BASE
                ? surveyWindow(this.foregroundFocus ?? map.target, map.targetDistance,
                    this.projection.unitScale, DETAIL_BASE, !!this.survey)
                : undefined;
        }
        const wanted = Math.max(level, super.getDataZoomLevel(this.foregroundZoom));
        return this.survey ? wanted : Math.min(DETAIL_BASE, wanted);
    }
    shouldSubdivide(zoom: number, key: TileKey) {
        const source = this.terrainProvider;
        if (key.level < DETAIL_BASE) {
            if (!super.shouldSubdivide(zoom, key)) return false;
            return !source.globalBase || !source.world || source.world.canRefine(key);
        }
        return (
            key.level < zoom &&
            key.level < 17 &&
            !!this.survey?.(key, this.previousSplits.has(key.mortonCode())) &&
            (!!source.pack?.canRefine(key) || !!source.world?.canRefine(key))
        );
    }
    private parentSurface(child: TileKey, maxLevel = Infinity) {
        if (!this.isDetached())
            for (let key = child; key.level > 0;) {
                key = key.parent();
                if (key.level > maxLevel) continue;
                const tile = this.mapView.getCachedTile(this, key);
                const mesh = tile?.objects.find(o => (o as THREE.Mesh).isMesh) as
                    THREE.Mesh | undefined;
                const position = mesh?.geometry.attributes.position;
                if (!tile || tile.disposed || !position || !("isBufferAttribute" in position))
                    continue;
                const width = gridWidth(mesh!.geometry);
                if (!Number.isInteger(width)) continue;
                // The worker receives a structured clone without detaching the drawable tile.
                return this.surface(tile, mesh!, width);
            }
        return { kind: "sea-level-fallback" };
    }
    private surface(tile: Tile, mesh: THREE.Mesh, width = gridWidth(mesh.geometry), shade = false) {
        const identity = elevationSource(mesh, tile.tileKey.level);
        const meta = terrainPositionMetadata(mesh.geometry);
        const normal = shade ? mesh.geometry.attributes.normal as THREE.BufferAttribute | undefined : undefined;
        return {
            kind: "parent-terrain-surface",
            terrainProvider: meta?.terrainProvider,
            sourceLevel: meta?.terrainSourceLevel ?? tile.tileKey.level,
            nativeSourceLevel: identity.sourceLevel,
            sourceRevision: identity.sourceRevision,
            width,
            positions: (mesh.geometry.attributes.position as THREE.BufferAttribute).array,
            topology: terrainTopology(mesh.geometry),
            diagonal: meta?.terrainDiagonal,
            // Render-only crops retain the displayed blend and its normals.
            morph: shade ? getTerrainMorph(mesh.geometry) : undefined,
            normals: normal?.array,
            normalScale: normal?.array instanceof Int16Array ? 1 / 32767 : 1,
            matrix: tile.boundingBox.getRotationMatrix().setPosition(tile.center).toArray(),
            level: tile.tileKey.level,
            column: tile.tileKey.column,
            row: tile.tileKey.row,
            ...(!shade ? getNativeTerrainSurface(mesh.geometry) : {})
        };
    }
    private readonly cropped = new Map<number, { tile: Tile; source: THREE.BufferGeometry }>();
    private cropTile(key: TileKey, parentKey: TileKey) {
        const frame = this.mapView.frameNumber;
        const parent = this.mapView.getCachedTile(this, parentKey);
        const source = parent?.objects.find(object => (object as THREE.Mesh).isMesh) as
            THREE.Mesh | undefined;
        if (!parent || !source) return;
        const code = key.mortonCode(),
            old = this.cropped.get(code);
        if (old?.source === source.geometry) {
            old.tile.frameNumLastRequested = frame;
            return old.tile;
        }
        old?.tile.dispose();
        const tile = new TangentTile(this, key);
        const surface = this.surface(parent, source, gridWidth(source.geometry), true);
        const layout = parentPatchLayout(surface, key);
        const patch = cropParentSurface(
            surface,
            key,
            tile.boundingBox,
            layout.width,
            this.projection.unitScale,
            layout.skirtVertices
        );
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(patch.positions, 3));
        if (patch.normals)
            geometry.setAttribute("normal", new THREE.BufferAttribute(patch.normals, 3, true));
        geometry.setAttribute("uv", new THREE.BufferAttribute(layout.uv, 2, true));
        geometry.setIndex(new THREE.BufferAttribute(layout.index, 1));
        geometry.userData.attributeMetadata = {
            position: {
                terrainGridWidth: layout.width,
                terrainSurfaceNormals: patch.normals ? 1 : 0,
                terrainSourceLevel: surface.sourceLevel,
                terrainNativeSourceLevel: surface.nativeSourceLevel,
                terrainSourceRevision: surface.sourceRevision,
                terrainProvider: surface.terrainProvider,
                terrainDiagonal: layout.diagonal,
                minHeight: patch.minHeight,
                maxHeight: patch.maxHeight
            } satisfies TerrainPositionMetadata
        };
        const mesh = new THREE.Mesh(
            geometry,
            this.createTileMaterial(tile, source.userData.technique as IndexedTechnique)
        );
        mesh.userData.tileKey = key;
        mesh.userData.terrainCropLevel = parentKey.level;
        mesh.renderOrder = source.renderOrder;
        tile.objects.push(mesh);
        tile.frameNumLastRequested = frame;
        this.cropped.set(code, { tile, source: source.geometry });
        return tile;
    }
    isOpenOcean(key: TileKey) {
        return this.terrainProvider.openOcean.has(key);
    }
    diagnostic?: {
        holdTerrain: boolean; prefetchOff: boolean; frame?: number;
        candidates?: TileKeyEntry[]; desired?: TileKeyEntry[]; requests?: TileKeyEntry[];
    };
    private readonly previousSplits = new Set<number>();
    private selection?: {
        entries: TileKeyEntry[];
        limit: number;
        usedFeedback: boolean;
        tiles: TileKeyEntry[];
    };
    selectBudgetedTiles(entries: TileKeyEntry[], limit: number): TileKeyEntry[] {
        const map = this.mapView;
        if (this.diagnostic) {
            this.diagnostic.frame = map.frameNumber;
            this.diagnostic.candidates = entries;
        }
        const survey =
            !!(this.terrainProvider.pack || this.terrainProvider.world) &&
            entries.some(e => e.tileKey.level > DETAIL_BASE);
        // Smaller device budgets can otherwise spend every slot on distant patches
        // while a single coarse tile owns nearly the entire foreground.
        const prioritize = survey || entries.some(e => e.tileKey.level >= 13);
        const visibleShare = prioritize
            ? this.stream.visibleShare(map, performance.now())
            : undefined;
        const cached = this.selection;
        if (
            cached?.entries === entries &&
            cached.limit === limit &&
            (!visibleShare || cached.usedFeedback)
        )
            return cached.tiles;
        const tiles = selectTerrainTiles(
            entries,
            limit,
            prioritize ? (this.foregroundFocus ?? map.target) : undefined,
            visibleShare,
            survey,
            this.previousSplits
        );
        this.selection = { entries, limit, tiles, usedFeedback: !!visibleShare };
        return tiles;
    }
    private readonly stream = createTerrainStream(
        () => this.terrainProvider.health.constrained || !!this.terrainProvider.world?.constrained,
        DETAIL_BASE
    );
    updateTerrainFeedback(
        samples: Array<{ mx: number; my: number; ndcX: number; ndcY: number }>,
        now: number
    ) {
        this.stream.setFeedback(this.mapView, samples, now);
    }
    // Keep a complete, opaque cover while the outgoing children approach their
    // parent's elevation. Missing quadrants use the existing parent crop path.
    private retreats = new Map<Tile, { parent: Tile; start: number }>();
    private retiringMeshes = new Set<THREE.Mesh>();
    private smoothRetreat(rendered: Array<Tile | TileKeyEntry>, last: Tile[], now: number) {
        for (const mesh of this.retiringMeshes) setTerrainRetreat(mesh);
        this.retiringMeshes.clear();
        const families = new Map<number, Map<number, Tile>>();
        for (const child of last) {
            if (child.disposed || child.tileKey.level < 9) continue;
            const id = child.tileKey.parent().mortonCode();
            let group = families.get(id);
            if (!group) families.set(id, group = new Map<number, Tile>());
            group.set(child.tileKey.mortonCode(), child);
        }
        const next = new Map<Tile, { parent: Tile; start: number }>();
        const cover: Array<Tile | TileKeyEntry> = [];
        const frame = this.mapView.frameNumber;
        // Finish already visible blends first when budget sorting changes as the
        // camera tilts. Preserve the incoming order for all other candidates.
        const continuing = new Set(Array.from(this.retreats.keys(), t => t.tileKey.mortonCode()));
        const ordered = continuing.size
            ? [...rendered.filter(e => continuing.has(e.tileKey.mortonCode())),
               ...rendered.filter(e => !continuing.has(e.tileKey.mortonCode()))]
            : rendered;
        const groups = this.mapView.maxVisibleDataSourceTiles <= 65
            ? 2 : Math.max(2, Math.min(5, Math.ceil(this.mapView.canvas.height / 640)));
        for (const entry of ordered) {
            const key = entry.tileKey;
            const children = families.get(key.mortonCode());
            const parent = children && !(entry instanceof Tile) && !("cropFrom" in entry)
                ? this.mapView.getCachedTile(this, key) : undefined;
            const retreat = parent && (this.retreats.get(parent) ?? { parent, start: now + 120 });
            const finished = retreat && now >= retreat.start && children &&
                Array.from(children.values()).every(child => {
                    const morph = getTerrainMorph((child.objects[0] as THREE.Mesh | undefined)?.geometry);
                    return !morph || morph.atParent;
                });
            if (!parent || !children || !retreat || finished || next.size >= groups) {
                cover.push(entry);
                continue;
            }
            const parts: Tile[] = [];
            for (let i = 0; i < 4; i++) {
                const k = TileKey.fromRowColumnLevel(key.row * 2 + (i >> 1), key.column * 2 + (i & 1), key.level + 1);
                const part = children.get(k.mortonCode()) ?? this.cropTile(k, key);
                if (part) parts.push(part);
            }
            if (parts.length !== 4) {
                cover.push(entry);
                continue;
            }
            for (const part of parts) {
                part.frameNumLastRequested = frame;
                const mesh = part.objects[0] as THREE.Mesh;
                if (mesh && mesh.userData.terrainCropLevel !== key.level) {
                    setTerrainRetreat(mesh, retreat);
                    this.retiringMeshes.add(mesh);
                }
            }
            next.set(parent, retreat);
            cover.push(...parts);
        }
        this.retreats = next;
        if (!next.size) return rendered;
        this.mapView.update();
        return cover;
    }
    planTileRequests(
        desired: TileKeyEntry[],
        state: (key: TileKey, offset: number) => "ready" | "pending" | undefined,
        previous: Iterable<Tile>
    ) {
        const provider = this.terrainProvider;
        const limited = provider.world
            ? provider.globalBase && provider.world.endpoint.paused
            : provider.endpoint.paused;
        const cut = limited && !provider.pack ? regionalFallbackCut(desired, state, 13) : desired;
        // Even an under-budget cut needs hysteresis on the next traversal.
        this.previousSplits.clear();
        for (const entry of cut) {
            if (entry.tileKey.level < 13) continue;
            let id = entry.tileKey.mortonCode();
            while (id > 1) {
                id = Math.floor(id / 4);
                if (this.previousSplits.has(id)) break;
                this.previousSplits.add(id);
            }
        }
        const last = Array.from(previous);
        const plan = this.stream.update(this.mapView, cut, state, last, undefined, !limited && !this.diagnostic?.prefetchOff, limited ? undefined : this.openingTiles);
        const debug = this.diagnostic;
        if (debug) {
            if (debug.frame !== this.mapView.frameNumber) debug.candidates = desired;
            debug.desired = cut;
            debug.requests = plan.requests;
            if (debug.holdTerrain) {
                plan.requests = plan.requests.filter((e: TileKeyEntry) => !!state(e.tileKey, e.offset));
            }
        }
        const cover = this.smoothRetreat(plan.rendered, last, performance.now());
        if (cover !== plan.rendered) {
            plan.complete = false;
            plan.rendered = cover;
        }
        if (!plan.complete) {
            plan.rendered = plan.rendered.flatMap(
                (entry: Tile | (TileKeyEntry & { cropFrom?: TileKey })) => {
                    if ("cropFrom" in entry && entry.cropFrom) return this.cropTile(entry.tileKey, entry.cropFrom) ?? [];
                    if (entry instanceof Tile)
                        entry.frameNumLastRequested = this.mapView.frameNumber;
                    return entry;
                }
            );
        }
        for (const [code, patch] of this.cropped) {
            if (patch.tile.frameNumLastRequested === this.mapView.frameNumber) continue;
            patch.tile.dispose();
            this.cropped.delete(code);
        }
        return plan;
    }
    dispose() {
        this.terrainProvider.dispose();
        this.selection = undefined;
        this.stream.dispose();
        this.retreats.clear();
        for (const mesh of this.retiringMeshes) setTerrainRetreat(mesh);
        this.retiringMeshes.clear();
        this.terrainProvider.pack?.dispose();
        this.terrainProvider.world?.dispose();
        for (const patch of this.cropped.values()) patch.tile.dispose();
        this.cropped.clear();
        super.dispose();
    }
    async connect() {
        await super.connect();
        this.terrainProvider.pack?.connect();
        this.decoder.configure(
            {},
            {
                demEncoding: "terrainRgb",
                fillColor: "#182a36",
                elevationExaggeration: 1,
                widthSegments: 64,
                heightSegments: 64,
                continuousGrid: true,
                adaptiveDetail: true
            }
        );
    }
    shouldPreloadTiles() {
        return true;
    }
}
