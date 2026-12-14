import * as THREE from "three";
import { earthWorkerUrl } from "./src/worker-url";
import { sphereProjection } from "@xyzmaps/harp-geoutils";
import { MapView, MapViewEventNames } from "@xyzmaps/harp-mapview";
import { deviceBudgets } from "./src/device-budgets";
import { EarthTerrainDataSource } from "./src/terrain-data-source";
import { create, clipPlanes, EarthRuntime } from "./src/runtime";
import { createTerrainGeomorph } from "@xyzmaps/harp-terrain-datasource/geomorph/index.js";

export { EarthTerrainDataSource, loadWorldTerrain, supportsWorldTerrain } from "./src/terrain-data-source";
export { cameraPose, terrainPackUrl } from "./src/share-view";
export { sources as imagerySources } from "./src/open-imagery";
export { softwareRasterizer, softwarePixelRatio } from "./src/device-budgets";
export { ephemeris, referenceLongitude, solarUtc } from "./src/ephemeris";
export { providers, providerOf } from "./src/terrain-providers";
export { sourceLevel as imageLevel } from "./src/imagery-provider";
export type { EarthRuntime };

export type EarthMap = MapView & { earth: EarthRuntime };
export function createEarthMap(canvas: HTMLCanvasElement, backdrop = false): MapView {
    const budget = deviceBudgets(navigator);
    return new MapView({
        canvas,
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

export function attachEarth(map: MapView, terrain: EarthTerrainDataSource, token: string,
    createControls?: Parameters<typeof create>[4], reference?: Parameters<typeof create>[5]): EarthMap {
    const earth = create(THREE, map, terrain, token, createControls, reference);
    const earthMap = map as EarthMap;
    earthMap.earth = earth;
    const reconcile = createTerrainGeomorph(THREE, map, terrain, map.maxVisibleDataSourceTiles <= 65 ? 80000 : 140000, {
        canStart: () => !terrain.openingTiles,
        onBudgetExceeded(mesh) {
            if (terrain.diagnostic) mesh.userData.debugBudgetFrame = map.frameNumber;
        }
    });
    map.prepareRenderTiles = entries => {
        reconcile(entries);
        earth.update(entries);
    };
    map.setElevationProvider(earth.elevationProvider);
    map.addEventListener(MapViewEventNames.Dispose, () => {
        map.prepareRenderTiles = undefined;
        reconcile([]);
        earth.dispose();
    });
    return earthMap;
}
