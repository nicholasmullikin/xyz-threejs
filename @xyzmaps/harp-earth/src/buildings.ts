import type { BuildingMesh, BuildingState } from "./building-material";
import type { Vector3 } from "three";
import * as buildingCoordinatesModule from "./building-coordinates.ts";
import { arrival } from "./building-material.ts";
import { cityView } from "./night-view.ts";
function coords(lat: number, lon: number) {
    const n = 2 ** 14;
    return [
        (((((lon + 180) / 360) * n) % n) + n) % n,
        ((1 -
            Math.log(
                Math.tan(Math.PI / 4 + (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 360)
            ) /
                Math.PI) /
            2) *
            n
    ];
}
export function buildingWindow(map: import("@xyzmaps/harp-mapview").MapView) {
    const city = cityView(map);
    const center = city?.center ?? map.target;
    const [x, y] = coords(center.latitude, center.longitude);
    const half = city?.halfTiles ?? 2;
    return { x, left: x - half, right: x + half, top: y - half, bottom: y + half };
}
function create(
    THREE: typeof import("../three"),
    map: import("@xyzmaps/harp-mapview").MapView,
    getHeight: { revisionForTile?(x: number, y: number, level: number): number },
    style: ReturnType<typeof import("./building-material").createStyle>,
    source: import("./building-data-source").BuildingsDataSource
) {
    let visibleTiles: Map<number, import("@xyzmaps/harp-mapview").Tile> | undefined, approachCenter: ReturnType<typeof coords> | undefined, previousZoom: number,
        lastApproach = -Infinity,
        enabled = true,
        disposed = false,
        lastCacheSample = -Infinity;
    const returning = new Map<import("@xyzmaps/harp-mapview").Tile, number>();
    const arrivals = new Map<number, number>();
    map.addDataSource(source)
        .then(() => {
            if (!disposed && !map.isDataSourceConnected(source)) source.stats.failures++;
        })
        .catch(() => {
            if (!disposed) source.stats.failures++;
        });
    return {
        source,
        stats: source.stats,
        getPanAltitude(x: number, y: number) {
            if (!visibleTiles?.size || !source.enabled) return;
            const rect = map.canvas.getBoundingClientRect();
            const caster = new THREE.Raycaster();
            caster.setFromCamera(
                new THREE.Vector2((x / rect.width) * 2 - 1, 1 - (y / rect.height) * 2),
                map.camera
            );
            const hit = pickBuilding(THREE, caster.ray, visibleTiles.values());
            if (!hit) return;
            const ground = map.elevationProvider?.rayCast(x, y);
            if (hit.length() >= caster.ray.origin.length() - 1) return;
            if (
                ground &&
                ground.distanceToSquared(caster.ray.origin) <=
                    hit.distanceToSquared(caster.ray.origin)
            )
                return;
            return map.projection.unprojectAltitude(hit);
        },
        update(entries: readonly import("@xyzmaps/harp-mapview").DataSourceTileList[], mode: string, approaching: boolean, constrained: boolean) {
            const wasEnabled = source.enabled;
            const active = enabled && mode === "a" && map.camera.position.length() - 6378137 < 35000;
            const city = active ? cityView(map) : undefined;
            const target = city?.center ?? map.target, zoomLevel = city?.zoom ?? map.zoomLevel;
            source.enabled = active && zoomLevel > 12.4;
            if (wasEnabled !== source.enabled) map.update();
            source.stats.active = source.enabled;
            const entry = entries.find((e) => e.dataSource === source);
            visibleTiles = entry?.renderedTiles;
            const now = performance.now();
            const withdrawing = zoomLevel < previousZoom && entry?.visibleTiles.length;
            previousZoom = zoomLevel;
            // A single dense central block can be hundreds of kB. Let it finish
            // before nearby requests divide a slow connection on arrival.
            if (!source.enabled || !constrained) lastApproach = -Infinity;
            else if (approaching && map.cameraIsMoving) lastApproach = now;
            const elapsed = now - lastApproach;
            const focus = map.cameraIsMoving ? elapsed < 900 :
                elapsed < 6500 && !!source.approachFilter && !!entry?.visibleTiles.some((tile) =>
                    "loadingFootprint" in tile && tile.loadingFootprint && source.approachFilter?.(tile.tileKey));
            if (!focus) lastApproach = -Infinity;
            if (focus !== !!source.approachFilter) {
                source.stationaryTileSelectionRevision++;
                map.update();
            }
            source.approachFilter = undefined;
            // Keep the two closest in-flight footprints across a short zoom reversal.
            if (focus || (enabled && mode === "a" && !globalThis.navigator?.connection?.saveData &&
                (withdrawing || returning.size))) {
                const [x, y] = coords(target.latitude, target.longitude);
                const column = Math.floor(x), row = Math.floor(y);
                const across = Math.abs(x - column - .5) >= Math.abs(y - row - .5);
                const near = (key: import("@xyzmaps/harp-geoutils").TileKey) => {
                    const dx = Math.abs(key.column + .5 - x);
                    return across
                        ? key.row === row && Math.min(dx, 16384 - dx) < 1
                        : key.column === column && Math.abs(key.row + .5 - y) < 1;
                };
                if (focus) source.approachFilter = key => key.column === column && key.row === row;
                if (withdrawing)
                    for (const tile of entry.visibleTiles)
                        if ("loadingFootprint" in tile && tile.loadingFootprint && near(tile.tileKey)) returning.set(tile, now + 4000);
                for (const [tile, until] of returning) {
                    if (tile.disposed || tile.hasGeometry || now >= until || !near(tile.tileKey) ||
                        map.visibleTileSet.getCachedTile(source, tile.tileKey, 0, map.frameNumber) !== tile)
                        returning.delete(tile);
                }
            } else returning.clear();
            // The near edge reaches level 14 first. Prioritize the center only
            // once the normal selection is already requesting building data.
            if (entry?.visibleTiles.length && source.enabled && !focus && approaching && zoomLevel < 14.5) {
                approachCenter ??= coords(target.latitude, target.longitude);
                source.warmCenter(Math.floor(approachCenter[0] - 0.5), Math.floor(approachCenter[1] - 0.5));
            } else {
                approachCenter = undefined;
            }
            // Older elevation providers can still use the broad terrain signature.
            const terrain = getHeight.revisionForTile
                ? undefined
                : entries.find((e) => e.dataSource.name === "terrain");
            const version = terrain
                ? [...terrain.renderedTiles.values()].map(t => t.tileKey.mortonCode()).join(",")
                : "";
            source.stats.tiles = 0;
            source.stats.shapedRoofs = 0;
            source.stats.measuredBuildings = 0;
            source.stats.buildings = 0;
            // Cache statistics are diagnostic; avoid walking all cached terrain and
            // building tiles on every rendered frame.
            if (now - lastCacheSample >= 1000) {
                lastCacheSample = now;
                source.stats.cache = 0;
                source.stats.cacheBytes = 0;
                source.stats.visibleBytes = 0;
                map.forEachCachedTile(t => {
                    source.stats.cache++;
                    source.stats.cacheBytes += t.memoryUsage;
                    if (t.isVisible) source.stats.visibleBytes += t.memoryUsage;
                }, source);
            }
            arrivals.clear();
            if (entry && source.enabled)
                for (const tile of entry.visibleTiles) {
                    const { column, row } = tile.tileKey;
                    const state: BuildingState | undefined = (tile.objects as BuildingMesh[]).find((o) => o.isMesh)?.material.userData?.earthBuilding;
                    const progress = state ? arrival(state, now, approaching) : Number(tile.allGeometryLoaded);
                    if (progress < 1) arrivals.set(row * 16384 + column, progress);
                }
            if (entry)
                for (const tile of entry.renderedTiles.values())
                    for (const mesh of tile.objects as BuildingMesh[]) mesh.visible = source.enabled;
            if (entry && source.enabled)
                for (const tile of entry.renderedTiles.values()) {
                    source.stats.tiles++;
                    for (const mesh of tile.objects as BuildingMesh[])
                        if (mesh.isMesh) {
                            if (!mesh.geometry.boundingSphere)
                                mesh.geometry.computeBoundingSphere();
                            style.update(
                                tile,
                                mesh.material,
                                getHeight.revisionForTile
                                    ? getHeight.revisionForTile(
                                          tile.tileKey.column,
                                          tile.tileKey.row,
                                          tile.tileKey.level
                                      )
                                    : version,
                                mesh,
                                approaching,
                                arrivals,
                                now,
                                zoomLevel
                            );
                            source.stats.measuredBuildings +=
                                mesh.geometry.userData?.measuredBuildings || 0;
                            const data = mesh.userData as { feature?: { objInfos?: { shapedRoofs?: number; count?: number }[] } };
                            const info = data.feature?.objInfos?.[0];
                            source.stats.shapedRoofs += info?.shapedRoofs || 0;
                            source.stats.buildings += info?.count || 0;
                        }
                }
        },
        setRoofShapes: (value: boolean) => source.setRoofShapes(value),
        setEnabled(value: boolean) {
            enabled = value;
            map.update();
        },
        dispose() {
            returning.clear();
            visibleTiles = undefined;
            disposed = true;
            source.enabled = false;
            map.removeDataSource(source);
            source.dispose();
        }
    };
}
// Only on drag start. Mesh.raycast misses the shader's foundation and roof offsets.
function pickBuilding(THREE: typeof import("../three"), ray: import("three").Ray, tiles: Iterable<import("@xyzmaps/harp-mapview").Tile>) {
    const local = ray.clone(),
        triangle = new THREE.Triangle(),
        point = new THREE.Vector3();
    const weights = new THREE.Vector3(),
        limit = buildingCoordinatesModule.SCALE / 2;
    // Radial foundation offsets preserve the side of the plane through the
    // pointer ray and the center of Earth. Reject whole faces before displacement.
    const side = new THREE.Vector3().crossVectors(ray.origin, ray.direction).normalize();
    // A straight down ray has no unique plane.
    if (!side.lengthSq() || Math.abs(ray.origin.dot(side)) > 0.001) {
        if (Math.abs(ray.direction.x) < 0.9) side.set(1, 0, 0);
        else side.set(0, 1, 0);
        side.cross(ray.direction).normalize();
    }
    let best = 8000,
        hit;
    for (const tile of tiles) {
        local.origin.copy(ray.origin).sub(tile.center);
        const base = -side.dot(local.origin);
        for (const mesh of tile.objects as BuildingMesh[]) {
            if (!mesh.visible || !mesh.isMesh || mesh.material.uniforms.tileFade.value < 0.5)
                continue;
            const { index, boundingSphere } = mesh.geometry;
            const attributes = mesh.geometry.attributes as Record<string, import("three").BufferAttribute>;
            if (
                !index ||
                !boundingSphere ||
                !local.intersectsSphere(boundingSphere) ||
                boundingSphere.distanceToPoint(local.origin) > best
            )
                continue;
            const { position, foundationHeight, tileUv } = attributes;
            const positions = position.array;
            function lateral(i: number) {
                const n = i * 3;
                return (
                    base +
                    side.x * positions[n] +
                    side.y * positions[n + 1] +
                    side.z * positions[n + 2]
                );
            }
            function vertex(p: Vector3, i: number) {
                p.fromBufferAttribute(position, i).add(tile.center);
                p.setLength(p.length() + foundationHeight.array[i] * (10000 / 65535) - 999.5).sub(
                    tile.center
                );
            }
            const { a, b, c } = triangle;
            for (let n = 0; n < index.count; n += 3) {
                const i = index.array[n],
                    j = index.array[n + 1],
                    k = index.array[n + 2];
                const u = lateral(i),
                    v = lateral(j),
                    w = lateral(k);
                if (Math.min(u, v, w) > 0.001 || Math.max(u, v, w) < -0.001) continue;
                vertex(a, i);
                vertex(b, j);
                vertex(c, k);
                if (!local.intersectTriangle(a, b, c, true, point)) continue;
                const distance = point.distanceTo(local.origin);
                if (distance >= best) continue;
                // A buffered footprint can extend beyond the tile's fragment clip.
                triangle.getBarycoord(point, weights);
                const { x, y, z } = weights;
                if (
                    Math.abs(tileUv.getX(i) * x + tileUv.getX(j) * y + tileUv.getX(k) * z) >
                        limit ||
                    Math.abs(tileUv.getY(i) * x + tileUv.getY(j) * y + tileUv.getY(k) * z) > limit
                )
                    continue;
                // Follow the shader's footprint fade when picking a drag anchor.
                const edge: import("three").Vector4 | undefined = mesh.material.uniforms.edgeGap?.value;
                if (edge?.lengthSq() && distance > 500) {
                    const { smoothstep } = THREE.MathUtils;
                    const u = attributes.baseUv.getX(i) / (2 * limit) + .5;
                    const v = attributes.baseUv.getY(i) / (2 * limit) + .5;
                    const missing = Math.max(
                        edge.x * (1 - smoothstep(u, 0, .18)),
                        edge.y * (1 - smoothstep(v, 0, .18)),
                        edge.z * (1 - smoothstep(1 - u, 0, .18)),
                        edge.w * (1 - smoothstep(1 - v, 0, .18))
                    );
                    const seed = attributes.facadeData.array[2 * i] / 65535;
                    const start = .64 * ((seed * 127) % 1);
                    const hidden = smoothstep(missing, start, start + .36) * smoothstep(distance, 500, 1500);
                    if ((1 - hidden) * mesh.material.uniforms.tileFade.value < .5) continue;
                }
                best = distance;
                hit = point.clone().add(tile.center);
            }
        }
    }
    return hit;
}
export { create, coords, pickBuilding };
