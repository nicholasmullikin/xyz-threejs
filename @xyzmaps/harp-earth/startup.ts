import { sphereProjection } from "@xyzmaps/harp-geoutils";
import { MapView } from "@xyzmaps/harp-mapview";
import { deviceBudgets } from "./src/device-budgets";
import { earthWorkerUrl } from "./src/worker-url";
import { clipPlanes } from "./src/math";
import type { OrbitView } from "@xyzmaps/harp-mapview/orbit";
export * from "./orbit";

export function createEarthMap(canvas: HTMLCanvasElement, backdrop = false, orbit?: OrbitView): MapView {
    const budget = deviceBudgets(navigator);
    return new MapView({
        canvas,
        orbit,
        pixelRatio: orbit?.pixelRatio,
        synchronousRendering: backdrop,
        projection: sphereProjection,
        theme: "resources/earth-theme.json",
        decoderUrl: earthWorkerUrl("earth-decoder"),
        clipPlanesEvaluator: clipPlanes(),
        logarithmicDepthBuffer: true,
        preferWebGL2: true,
        sharpenDynamicRendering: true,
        useTerrainFootprintLod: true,
        addBackgroundDatasource: false,
        enablePolarDataSource: false,
        tileCacheSize: budget.terrainMiB,
        maxVisibleDataSourceTiles: budget.visibleTiles
    });
}
