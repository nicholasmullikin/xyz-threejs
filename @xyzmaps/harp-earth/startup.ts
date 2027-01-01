import { LinearSRGBColorSpace } from "three";
import { sphereProjection } from "@xyzmaps/harp-geoutils";
import { MapView } from "@xyzmaps/harp-mapview";
import { deviceBudgets, constrainedMobile, earthPixelRatio } from "./src/device-budgets";
import { earthWorkerUrl } from "./src/worker-url";
import { clipPlanes } from "./src/math";
import type { OrbitView } from "@xyzmaps/harp-mapview/orbit";
export * from "./orbit";

export function createEarthMap(canvas: HTMLCanvasElement, backdrop = false, orbit?: OrbitView): MapView {
    const budget = deviceBudgets(navigator);
    const compact = constrainedMobile();
    const map = new MapView({
        canvas,
        orbit,
        pixelRatio: orbit?.pixelRatio ?? (compact ? earthPixelRatio(window.devicePixelRatio, compact) : undefined),
        // Capping DPR must not implicitly enable multisampling on a dense display.
        enableNativeWebglAntialias: compact ? false : undefined,
        synchronousRendering: backdrop,
        limitQueuedFrames: !backdrop,
        projection: sphereProjection,
        // Earth shaders supply sunlight directly, including on survey meshes.
        theme: { clearColor: "#000000", styles: {}, fontCatalogs: [] },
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
    if (!orbit) map.renderer.outputColorSpace = LinearSRGBColorSpace;
    return map;
}
