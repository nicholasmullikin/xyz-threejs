import type { DataSource, DataSourceTileList, MapView, Tile } from "@xyzmaps/harp-mapview";

/** Call before rendering each visible tile set. Pass an empty set on teardown. */
export function createTerrainGeomorph(
    three: Pick<typeof import("three"),
        "Box3" | "BufferAttribute" | "BufferGeometry" | "Matrix3" | "Matrix4" | "Sphere" | "Vector3">,
    map: MapView,
    source: DataSource,
    vertexBudget: number,
    options?: { canStart?: () => boolean; onBudgetExceeded?: (mesh: import("three").Mesh) => void }
): (entries: ReadonlyArray<DataSourceTileList>) => void;

/** Keep the same target object until a retreat is redirected. Omit it to cancel. */
export function setTerrainRetreat(mesh: import("three").Mesh, target?: { parent: Tile; start: number }): void;

/** Sample the native mesh in local coordinates, omitting morphs and stitched edges. */
export function sampleNativeTerrain(
    geometry: import("three").BufferGeometry,
    u: number,
    v: number,
    out: import("three").Vector3
): import("three").Vector3;
