import type { DataSource, DataSourceTileList, MapView } from "@xyzmaps/harp-mapview";
import { create } from "./continuity.ts";
import { createTerrainTransitions, setTerrainRetreat } from "./terrain-transition.ts";

export function createTerrainGeomorph(
    three: Pick<typeof import("three"),
        "Box3" | "BufferAttribute" | "BufferGeometry" | "Matrix3" | "Matrix4" | "Sphere" | "Vector3">,
    map: MapView,
    source: DataSource,
    vertexBudget: number,
    options?: { canStart?: () => boolean; onBudgetExceeded?: (mesh: import("three").Mesh) => void }
): (entries: ReadonlyArray<DataSourceTileList>) => void {
    const transition = createTerrainTransitions(three, map, vertexBudget, options);
    const reconcile = create(three, source, transition, () => map.update());
    // ProjectionType.Spherical. The radial skirts and wrap seam require a globe.
    return entries => reconcile(map.projection.type === 1 ? entries : []);
}
import { getNativeTerrainSurface, samplePosition } from "./terrain-sample.ts";

export { setTerrainRetreat };
export function sampleNativeTerrain(
    geometry: import("three").BufferGeometry,
    u: number,
    v: number,
    out: import("three").Vector3
): import("three").Vector3 {
    return samplePosition(getNativeTerrainSurface(geometry), u, v, out);
}
