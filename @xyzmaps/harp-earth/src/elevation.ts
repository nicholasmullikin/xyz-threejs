import type { Tile } from "@xyzmaps/harp-mapview";
import type { Mesh, BufferAttribute } from "three";
interface Survey {
    groundAt(x: number, y: number): number | undefined;
    regionRevision(x: number, y: number, level: number): number | undefined;
    readonly groundRevision?: number;
    pick(ray: import("three").Ray, hit?: (value: Hit) => void): Vector3 | undefined;
    pickFinished(ray: import("three").Ray, x: number, y: number, hit?: (value: Hit) => void): Vector3 | undefined;
    masksTerrain(point: Vector3): boolean | undefined;
}
export type Hit = { tile: { tileKey: { level: number } }; mesh: Mesh };
type Candidate = { tile: Tile; mesh: Mesh } & { identity: ReturnType<typeof elevationSource>; priority: number; u: number; v: number };
type GroundRecord = { tile: Tile; mesh: Mesh } & import("@xyzmaps/harp-terrain-datasource/geomorph/terrain-sample").TerrainSurface & {
    lastVisible?: number;
    version: number;
    morphFactor?: number;
    offsetVersion?: number;
    scale: number;
    matrix: Matrix4;
    position: BufferAttribute;
    left: number; right: number; top: number; bottom: number;
};
import type { DataSourceTileList } from "@xyzmaps/harp-mapview";
import type { Matrix4, Vector3 } from "three";
import { getTerrainMorph, terrainTopology, samplePosition } from "@xyzmaps/harp-terrain-datasource/geomorph/terrain-sample.ts";
import { sampleNativeTerrain } from "@xyzmaps/harp-terrain-datasource/geomorph/index.ts";
import { elevationSource, providerOf, sourcePriority } from "./terrain-providers.ts";
import { createTerrainPicker } from "./terrain-picking.ts";
import { gridWidth, terrainPositionMetadata } from "@xyzmaps/harp-terrain-datasource/geomorph/terrain-grid.ts";
import { R } from "./math.ts";
function createElevation(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, source: import("./terrain-data-source").EarthTerrainDataSource) {
    const groundCache = new Map<number, GroundRecord>(),
        watchedRegions = new Map<number, { left: number; right: number; top: number; bottom: number; version: number; previous?: number; dirty?: number; measured?: number }>();
    const vector = new THREE.Vector3();
    let survey: Survey | undefined, collision: { requested: number; applied: Vector3; time: number } | undefined,
        lastGroundSample: {latitude: number; longitude: number; height: number} | null = null,
        epoch = 0,
        maxScale = 0, minScale = Infinity;
    // Each level occupies a disjoint integer range in the bounded DEM pyramid.
    const key = (n: number, x: number, y: number) => n * n + y * n + x;
    let geometryRevision = 0;
    function invalidate(record: { left: number; right: number; top: number; bottom: number; }) {
        geometryRevision++;
        for (const region of watchedRegions.values()) {
            if (region.version === epoch && region.dirty === 0xffff) continue;
            if (
                ((record.left <= region.right && record.right >= region.left) ||
                    (record.left === 0 && region.right === 1) ||
                    (record.right === 1 && region.left === 0)) &&
                record.top <= region.bottom &&
                record.bottom >= region.top
            ) {
                if (region.version !== epoch) {
                    region.previous = region.version;
                    region.version = epoch;
                    region.dirty = 0;
                }
                const step = 4 / (region.right - region.left);
                const x0 = Math.max(0, Math.floor((record.left - region.left) * step));
                const x1 = Math.min(3, Math.floor((record.right - region.left) * step));
                const y0 = Math.max(0, Math.floor((record.top - region.top) * step));
                const y1 = Math.min(3, Math.floor((record.bottom - region.top) * step));
                if (x0 <= x1) {
                    const row = (2 << x1) - (1 << x0);
                    for (let y = y0; y <= y1; y++) region.dirty = (region.dirty ?? 0) | (row << (4 * y));
                }
            }
        }
    }
    const visibleRecords: GroundRecord[] = [];
    let renderFrame = 0;
    function sampledHeight(record: GroundRecord, u: number, v: number, normal?: Vector3) {
        samplePosition(record, u, v, vector, undefined, normal);
        normal?.transformDirection(record.matrix);
        return vector.applyMatrix4(record.matrix).length() - R;
    }
    let lastRecord: GroundRecord | undefined;
    function heightAtMercator(mx: number, my: number, normal?: Vector3) {
        mx -= Math.floor(mx);
        if (
            lastRecord?.lastVisible === renderFrame &&
            !lastRecord.tile.disposed &&
            mx >= lastRecord.left &&
            mx < lastRecord.right &&
            my >= lastRecord.top &&
            my < lastRecord.bottom
        ) {
            const n = lastRecord.scale;
            return sampledHeight(lastRecord, (mx - lastRecord.left) * n, (my - lastRecord.top) * n, normal);
        }
        let sample, fallback, u, v, fallbackU, fallbackV;
        for (let n = maxScale; n >= minScale && !sample; n /= 2) {
            const x = mx * n,
                y = my * n,
                col = Math.floor(x),
                row = Math.floor(y);
            for (let ty = row; ty >= row - Number(y === row) && !sample; ty--) {
                if (ty < 0 || ty >= n) continue;
                for (let tx = col; tx >= col - Number(x === col); tx--) {
                    const record = groundCache.get(key(n, tx < 0 ? n - 1 : tx, ty));
                    if (!record || record.tile.disposed) continue;
                    if (record.lastVisible === renderFrame) {
                        sample = record;
                        u = x - tx;
                        v = y - ty;
                        break;
                    }
                    if (!fallback) {
                        fallback = record;
                        fallbackU = x - tx;
                        fallbackV = y - ty;
                    }
                }
            }
        }
        // A cached finer tile outside the current draw cut is still useful
        // offscreen. Onscreen foundations and input follow the displayed mesh.
        if (sample) {
            lastRecord = sample;
            return sampledHeight(sample, u!, v!, normal);
        }
        return fallback ? sampledHeight(fallback, fallbackU!, fallbackV!, normal) : undefined;
    }
    function bestSurfaceAt(mx: number, my: number, ray?: import("three").Ray) {
        if (!source) return;
        let best: Candidate | undefined;
        const alternatives: Candidate[] | undefined = ray && [];
        for (let level = source.maxDataLevel; level >= 0; level--) {
            const n = 2 ** level, x = mx * n, y = my * n;
            const col = Math.floor(x), row = Math.floor(y);
            for (let ty = row; ty >= row - Number(y === row); ty--) {
                if (ty < 0 || ty >= n) continue;
                for (let tx = col; tx >= col - Number(x === col); tx--) {
                    const tile = source.getCachedElevationTile(ty, (tx + n) % n, level);
                    if (!tile || tile.disposed) continue;
                    const mesh = tile.objects.find((object): object is typeof object & Mesh => "isMesh" in object && !!object.isMesh);
                    if (!mesh?.geometry.index) continue;
                    const identity = elevationSource(mesh, level);
                    const priority = sourcePriority(providerOf(mesh), identity.sourceLevel, source.usesOpenBase);
                    // A cropped child represents its parent's resolution. Prefer
                    // the parent itself when both are resident.
                    const candidate = { tile, mesh, identity, priority, u: x - tx, v: y - ty };
                    if (alternatives) alternatives.push(candidate);
                    else if (!best || compareSurfaces(candidate, best) < 0) best = candidate;
                }
            }
        }
        if (ray && alternatives) {
            alternatives.sort(compareSurfaces);
            for (const { tile, mesh, identity } of alternatives) {
                const matrix = tile.boundingBox.getRotationMatrix().setPosition(tile.center);
                const point = pickNative(ray, [{ tile, mesh, matrix }]);
                if (point && point.dot(ray.direction) < 0)
                    return { ...identity, height: point.length() - R };
            }
        } else if (best) {
            const { mesh, tile, identity, u, v } = best;
            sampleNativeTerrain(mesh.geometry, u, v, vector);
            return { ...identity, height: vector.applyMatrix4(tile.boundingBox.getRotationMatrix().setPosition(tile.center)).length() - R };
        }
    }
    function compareSurfaces(a: Candidate, b: Candidate) {
        return b.identity.sourceLevel - a.identity.sourceLevel || b.priority - a.priority ||
            Number(b.tile.tileKey.level === b.identity.sourceLevel) -
            Number(a.tile.tileKey.level === a.identity.sourceLevel);
    }
    function terrainHeight(geo: {longitude: number; latitude: number}, cameraFallback = false) {
        if (!Number.isFinite(geo.latitude) || !Number.isFinite(geo.longitude)) return 0;
        const sampled = surfaceHeightAt(
            (geo.longitude + 180) / 360,
            (1 - Math.asinh(Math.tan((geo.latitude * Math.PI) / 180)) / Math.PI) / 2
        );
        let surface = sampled ?? 0;
        if (sampled !== undefined && cameraFallback === true)
            lastGroundSample = {
                latitude: geo.latitude,
                longitude: geo.longitude,
                height: surface
            };
        else if (sampled === undefined && cameraFallback === true && lastGroundSample) {
            const distance =
                Math.hypot(
                    geo.latitude - lastGroundSample.latitude,
                    (((geo.longitude - lastGroundSample.longitude + 540) % 360) - 180) *
                        Math.cos((geo.latitude * Math.PI) / 180)
                ) * 111320;
            if (distance < 5000) surface = lastGroundSample.height;
        }
        return surface;
    }
    function surfaceHeightAt(x: number, y: number, normal?: Vector3) {
        normal?.set(0, 0, 0);
        return survey?.groundAt(x, y) ?? heightAtMercator(x, y, normal);
    }
    terrainHeight.atMercator=(x: number,y: number,normal?: Vector3)=>surfaceHeightAt(x,y,normal)??0;
    terrainHeight.nativeAtMercator=(x: number,y: number)=>heightAtMercator(x,y)??0;
    terrainHeight.sourceAtMercator=(x: number,y: number)=>bestSurfaceAt(x - Math.floor(x), y)?.height ?? heightAtMercator(x,y) ?? 0;
    terrainHeight.revisionForTile = (x: number, y: number, level: number) => {
        const n = 2 ** level,
            id = key(n, x, y);
        let region = watchedRegions.get(id);
        if (!region) {
            region = {
                left: x / n,
                right: (x + 1) / n,
                top: y / n,
                bottom: (y + 1) / n,
                version: ++epoch
            };
            if (watchedRegions.size >= 256)
                watchedRegions.delete(watchedRegions.keys().next().value!);
        } else watchedRegions.delete(id);
        watchedRegions.set(id, region);
        const measured=survey?.regionRevision(x,y,level);
        if(region.measured!==measured){
            region.previous = undefined;
            region.measured=measured;
            region.version=++epoch;
        }
        return region.version;
    };
    // A tile contains 4 × 4 dirty cells. Missed revisions need a full refresh.
    terrainHeight.dirtyCells = ({ level, column, row }: import("@xyzmaps/harp-geoutils").TileKey, previous: number) => {
        const region = watchedRegions.get(key(2 ** level, column, row));
        return region && region.previous === previous ? region.dirty : 0xffff;
    };
    function clearCache() {
        groundCache.clear();
        lastRecord = undefined;
        visibleRecords.length = 0;
        watchedRegions.clear();
        lastGroundSample = null;
        collision = undefined;
        maxScale = 0;
        minScale = Infinity;
    }
    const terrainPicker = new THREE.Raycaster();
    const pickVisible = createTerrainPicker(THREE);
    const pickNative = createTerrainPicker(THREE, true);
    const centerRay = new THREE.Ray(), lastOrigin = new THREE.Vector3(), lastDirection = new THREE.Vector3();
    let centerRevision=-1, surveyRevision: number | undefined, lastTarget: Vector3 | undefined;
    function pickRendered(ray: import("three").Ray, onHit?: (value: Hit) => void, finished = false){
        let record: Hit | undefined, measuredRecord: Hit | undefined;
        const native=pickVisible(ray,visibleRecords, onHit && ((r) => { record = r; }), finished);
        const measured=survey?.pick(ray, onHit && ((r) => { measuredRecord = r; }));
        function result(point: Vector3 | undefined, selected: Hit | undefined) {
            if (selected) onHit?.(selected);
            return point;
        }
        if(!measured)return result(native, record);
        if(!native||measured.distanceToSquared(ray.origin)<native.distanceToSquared(ray.origin))return result(measured, measuredRecord);
        const geo=map.projection.unprojectPoint(native);
        const x=(geo.longitude+180)/360,y=(1-Math.asinh(Math.tan(geo.latitude*Math.PI/180))/Math.PI)/2;
        return survey?.groundAt(x,y)===undefined ? result(native, record) : result(measured, measuredRecord);
    }
    const elevationRay = new THREE.Ray();
    const elevationProvider = {
        queryElevation(geoPoint: {latitude: number; longitude: number}, mode: string) {
            const { latitude, longitude } = geoPoint;
            if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90)
                return;
            const x = ((longitude + 180) / 360 % 1 + 1) % 1;
            const y = (1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2;
            if (y < -1e-12 || y > 1 + 1e-12) return;
            const angle = latitude * Math.PI / 180, azimuth = (x - 0.5) * Math.PI * 2;
            elevationRay.direction.set(Math.cos(angle) * Math.cos(azimuth), Math.cos(angle) * Math.sin(azimuth), Math.sin(angle));
            elevationRay.origin.copy(elevationRay.direction).multiplyScalar(R + 100000);
            elevationRay.direction.negate();
            let record: Hit | undefined;
            const setHit = (value: Hit | undefined) => { record = value; };
            const point = mode === "source" ? survey?.pickFinished?.(elevationRay, x, y, setHit) :
                mode === "displayed" ? pickRendered(elevationRay, setHit) : undefined;
            if (point && record && point.dot(elevationRay.direction) < 0) {
                if (mode === "displayed" && survey?.masksTerrain?.(point)) return;
                return { ...elevationSource(record.mesh, record.tile.tileKey.level), height: point.length() - R };
            }
            if (mode === "source") return bestSurfaceAt(x, Math.max(0, Math.min(1, y)), elevationRay);
        },
        getCameraTarget(camera: import("three").PerspectiveCamera) {
            if (!visibleRecords.length || camera.position.length() - R > 100000) return;
            centerRay.origin.copy(camera.position);
            camera.getWorldDirection(centerRay.direction);
            if (centerRevision !== geometryRevision || surveyRevision!==survey?.groundRevision || !lastOrigin.equals(centerRay.origin) || !lastDirection.equals(centerRay.direction)) {
                lastOrigin.copy(centerRay.origin);
                lastDirection.copy(centerRay.direction);
                centerRevision=geometryRevision;
                surveyRevision=survey?.groundRevision;
                // Camera distance drives LOD. Sampling its own transition can reverse it every frame.
                lastTarget=pickRendered(centerRay, undefined, true);
            }
            return lastTarget?.clone();
        },
        getTilingScheme: () => source.getTilingScheme(),
        clearCache,
        // Earth samples its terrain meshes directly and never publishes displacement maps.
        getHeight: (geo: import("@xyzmaps/harp-geoutils").GeoCoordinates) => terrainHeight(geo),
        sampleHeight: (geo: import("@xyzmaps/harp-geoutils").GeoCoordinates) => terrainHeight(geo),
        getDisplacementMap: () => undefined,
        rayCast(x: number, y: number) {
            const rect = map.canvas.getBoundingClientRect();
            terrainPicker.setFromCamera(
                new THREE.Vector2((x / rect.width) * 2 - 1, 1 - (y / rect.height) * 2),
                map.camera
            );
            return pickRendered(terrainPicker.ray);
        }
    };
    function protectCamera(now = performance.now()) {
        const cam = map.camera,
            altitude = cam.position.length() - R;
        // A navigation input owns the new pose. Only undo a displacement that
        // this guard itself made on an otherwise stationary camera.
        if (collision && cam.position.distanceToSquared(collision.applied) > 1e-8)
            collision = undefined;
        if (altitude > 15000) return;
        const surface = terrainHeight(map.projection.unprojectPoint(cam.position), true);
        const requested = collision?.requested ?? altitude;
        const safe = Math.max(requested, surface + 40);
        if (!collision && safe <= altitude) return;
        if (collision && Math.abs(safe - altitude) < 1e-6) {
            collision.time = now;
            if (safe === requested) collision = undefined;
            return;
        }
        if (!collision) collision = { requested, applied: cam.position.clone(), time: now };
        const easing = 1 - Math.exp(-Math.min(100, Math.max(1, now - collision.time)) / 110);
        const height = safe < altitude - 0.03 ? altitude + (safe - altitude) * easing : safe;
        cam.position.setLength(R + height);
        cam.updateMatrixWorld(true);
        collision.applied.copy(cam.position);
        collision.time = now;
        if (height === requested) collision = undefined;
        else if (height !== safe) map.update();
    }

    return {
        setSurvey(value: Survey){survey=value;},
        terrainHeight,
        protectCamera,
        elevationProvider,
        update(entry: DataSourceTileList) {
            epoch++;
            renderFrame++;
            if (visibleRecords.length !== entry.renderedTiles.size) geometryRevision++;
            visibleRecords.length = 0;
            for (const tile of entry.renderedTiles.values()) {
                const { level, column, row } = tile.tileKey,
                    n = 2 ** level,
                    id = key(n, column, row);
                const mesh = tile.objects.find((o): o is typeof o & Mesh => "isMesh" in o && !!o.isMesh);
                const position = mesh?.geometry.attributes.position as BufferAttribute | undefined;
                let record = groundCache.get(id);
                if (record) groundCache.delete(id);
                if (!mesh || !position || tile.disposed) {
                    if (record) invalidate(record);
                    continue;
                }
                if (
                    !record ||
                    record.tile !== tile ||
                    record.mesh !== mesh ||
                    record.position !== position
                ) {
                    const width = gridWidth(mesh.geometry);
                    if (!Number.isInteger(width) || width < 2) {
                        if (record) invalidate(record);
                        continue;
                    }
                    record = {
                        tile,
                        mesh,
                        position,
                        width,
                        version: position.version,
                        topology: terrainTopology(mesh.geometry),
                        diagonal: terrainPositionMetadata(mesh.geometry)?.terrainDiagonal,
                        positions: position.array,
                        matrix: tile.boundingBox.getRotationMatrix().setPosition(tile.center),
                        scale: n,
                        left: column / n,
                        right: (column + 1) / n,
                        top: row / n,
                        bottom: (row + 1) / n
                    };
                    invalidate(record);
                } else if (record.version !== position.version) {
                    record.version = position.version;
                    invalidate(record);
                }
                const morph = getTerrainMorph(mesh.geometry);
                const morphFactor = morph?.factor ?? 0;
                const offsetVersion = morph && (mesh.geometry.attributes.terrainSourceOffset as BufferAttribute | undefined)?.version;
                if (record.morph !== morph || record.morphFactor !== morphFactor || record.offsetVersion !== offsetVersion) {
                    record.offsetVersion = offsetVersion;
                    record.morph = morph;
                    record.morphFactor = morphFactor;
                    invalidate(record);
                }
                if (record.lastVisible !== renderFrame - 1) invalidate(record);
                record.lastVisible = renderFrame;
                visibleRecords.push(record);
                groundCache.set(id, record);
            }
            // Bound foundation lookups by the live cache, including offscreen fallbacks.
            maxScale = 0;
            minScale = Infinity;
            for (const [id, record] of groundCache) {
                if (record.tile.disposed || groundCache.size > 256) {
                    invalidate(record);
                    groundCache.delete(id);
                    continue;
                }
                maxScale = Math.max(maxScale, record.scale);
                minScale = Math.min(minScale, record.scale);
                if (record.lastVisible === renderFrame - 1) {
                    // Leaving the draw cut can expose a finer cached fallback.
                    invalidate(record);
                }
            }
            return geometryRevision;
        },
        dispose: clearCache
    };
}
export { createElevation };
