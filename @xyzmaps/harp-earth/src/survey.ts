export interface SurveyStats {
    source: string; credit: string; url: string; visible: number; bytes: number; pending: number;
    triangles?: number; originalTriangles?: number; points?: number; dataset?: string;
    transferred?: number; lastError?: string; fallbackMeshes?: number;
    photoSourceBytes?: number; photoExtraBytes?: number; photoBackupBytes?: number; photoPromotions?: number;
}
type SurveyLayer = Partial<Omit<ReturnType<typeof import("./lidar-surface").createLidarSurface>, "update">> &
    Pick<ReturnType<typeof import("./survey-mesh").createSurveyMesh>, "update" | "dispose"> & {
        masksTerrain?(point: import("three").Vector3): boolean;
    };
import type { Material } from "three";
import type { Sky, SurfacePages, TerrainHeight, Environment } from "./render-types";
import { surveyBudget, lidarEnterDistance, lidarExitDistance } from "./survey-budget.ts";
function createSurvey(
    THREE: typeof import("../three"),
    map: import("@xyzmaps/harp-mapview").MapView,
    sky: Sky,
    small: boolean,
    surfacePages: SurfacePages,
    getHeight: TerrainHeight,
    getTerrainState: ReturnType<typeof import("./imagery").createImagery>["getTerrainState"],
    environment: Environment
) {
    const masked = new Set<import("three").Material>(),
        budget = surveyBudget(small || !!navigator.connection?.saveData);
    const lidarBudget = surveyBudget(true);
    let sourceAt: typeof import("./survey-region").sourceAt | undefined, regionsPending: Promise<void> | undefined;
    let lidarEnabled = !navigator.connection?.saveData,
        enabled = false,
        disposed = false,
        current: { id: string; title: string; credit: string; } | undefined,
        mesh: SurveyLayer | undefined,
        generation = 0;
    const stats: SurveyStats = { source: "", credit: "", url: "", visible: 0, bytes: 0, pending: 0 };
    const lidar = {
        id: "usgs-lidar",
        title: "USGS 3DEP lidar",
        credit: "https://www.usgs.gov/3d-elevation-program"
    };
    type Seen = { count: number; first: import("three").Object3D; last: import("three").Object3D };
    let seenTiles = new WeakMap<import("@xyzmaps/harp-mapview").Tile, Seen>();
    function forget(event: { target: Material; }) {
        masked.delete(event.target);
    }
    function deactivate() {
        generation++;
        for (const material of masked) {
            material.stencilWrite = false;
            material.removeEventListener("dispose", forget);
        }
        seenTiles = new WeakMap<import("@xyzmaps/harp-mapview").Tile, Seen>();
        masked.clear();
        mesh?.dispose();
        mesh = undefined;
        current = undefined;
        Object.assign(stats, {
            source: "",
            credit: "",
            url: "",
            visible: 0,
            bytes: 0,
            pending: 0,
            transferred: 0,
            points: 0,
            dataset: "",
            lastError: "",
            photoPromotions: 0,
            photoSourceBytes: 0,
            photoExtraBytes: 0,
            photoBackupBytes: 0,
            fallbackMeshes: 0
        });
    }
    const up = new THREE.Vector3();
    return {
        stats,
        get groundRevision() {
            return mesh?.groundRevision;
        },
        regionRevision(x: number, y: number, level: number) {
            return mesh?.regionRevision?.(x, y, level);
        },
        lidarWeightAt(x: number, y: number) {
            return mesh?.lidarWeightAt?.(x, y);
        },
        groundAt(x: number, y: number) {
            return mesh?.groundAt?.(x, y);
        },
        masksTerrain(point: import("three").Vector3) {
            return mesh?.masksTerrain?.(point);
        },
        pickFinished(ray: import("three").Ray, x: number, y: number, onHit?: (record: import("./elevation").Hit) => void) {
            return mesh?.pickFinished?.(ray, x, y, onHit);
        },
        pick(ray: import("three").Ray, onHit?: (record: import("./elevation").Hit) => void) {
            return mesh?.pick?.(ray, onHit);
        },
        roofSamples(tileKey: import("@xyzmaps/harp-geoutils").TileKey) {
            return mesh?.roofSamples?.(tileKey);
        },
        setEnabled(value: boolean) {
            enabled = value;
            if (value && !sourceAt && !regionsPending) {
                regionsPending = import(
                    /* webpackChunkName:"earth-survey-regions" */ "./survey-region.ts"
                )
                    .then(module => {
                        if (disposed) return;
                        sourceAt = module.sourceAt;
                        map.update();
                    })
                    .catch(error => { stats.lastError = String(error); })
                    .finally(() => {
                        regionsPending = undefined;
                    });
            }
            if (!value && current !== lidar) deactivate();
            map.update();
        },
        setLidarEnabled(value: boolean) {
            lidarEnabled = value;
            if (!value && current === lidar) deactivate();
            map.update();
        },
        update(mode: string, entries: readonly import("@xyzmaps/harp-mapview").DataSourceTileList[]) {
            if ((!enabled && !lidarEnabled) || disposed) return;
            const { latitude, longitude } = map.target;
            const day = up
                .copy(map.camera.position)
                .normalize()
                .dot(sky.uniforms.sunDirection.value);
            let source;
            if (enabled && mode === "a" && map.zoomLevel > 12.4) {
                source = sourceAt?.(latitude, longitude);
                if (source?.continuous && day <= -0.075) source = undefined;
            }
            if (
                !source && lidarEnabled &&
                map.targetDistance < (current === lidar ? lidarExitDistance : lidarEnterDistance) &&
                latitude > 17 &&
                latitude < 73 &&
                longitude < -64 &&
                longitude > -173
            )
                source = lidar;
            if (source !== current) {
                deactivate();
                if (source) {
                    current = source;
                    const request = generation;
                    const module =
                        source === lidar
                            ? import(/* webpackChunkName:"earth-lidar-surface" */ "./lidar-surface.ts")
                            : import(/* webpackChunkName:"earth-survey" */ "./survey-mesh.ts");
                    module
                        .then(api => {
                            if (request !== generation || disposed) return;
                            mesh =
                                source === lidar
                                    ? (api as typeof import("./lidar-surface")).createLidarSurface(
                                          THREE,
                                          map,
                                          source,
                                          small,
                                          stats,
                                          getTerrainState,
                                          getHeight,
                                          lidarBudget
                                      )
                                    : (api as typeof import("./survey-mesh")).createSurveyMesh(
                                          THREE,
                                          map,
                                          source,
                                          small,
                                          stats,
                                          surfacePages,
                                          sky,
                                          environment,
                                          budget
                                      );
                            Object.assign(stats, {
                                source: source.id,
                                credit: source.title,
                                url: source.credit
                            });
                            map.update();
                        })
                        .catch(error => {
                            if (request !== generation || disposed) return;
                            stats.lastError = String(error);
                            stats.pending = 0;
                        });
                }
            }
            mesh?.update(day);
            if (mesh && stats.visible) {
                for (const entry of entries) {
                    const terrain = entry.dataSource.name === "terrain";
                    if (!terrain && entry.dataSource.name !== "buildings") continue;
                    for (const tile of entry.renderedTiles.values()) {
                        // Harp appends objects when geometry is created. The
                        // common stationary frame can skip all material work.
                        const old = seenTiles.get(tile),
                            objects = tile.objects;
                        if (
                            old &&
                            old.count === objects.length &&
                            old.last === objects[objects.length - 1] &&
                            old.first === objects[0]
                        )
                            continue;
                        seenTiles.set(tile, {
                            count: objects.length,
                            last: objects[objects.length - 1],
                            first: objects[0]
                        });
                        for (const object of objects) {
                            const material = (object as import("three").Mesh<import("three").BufferGeometry, Material>).material;
                            if (!material?.isMaterial || masked.has(material)) continue;
                            material.stencilWrite = true;
                            material.stencilRef = 0;
                            material.stencilFuncMask = terrain ? 96 : 64;
                            material.stencilWriteMask = 0;
                            material.stencilFunc = THREE.EqualStencilFunc;
                            material.addEventListener("dispose", forget);
                            masked.add(material);
                        }
                    }
                }
            }
        },
        dispose() {
            disposed = true;
            deactivate();
        }
    };
}
export { createSurvey };
