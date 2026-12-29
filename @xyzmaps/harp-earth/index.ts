import * as THREE from "./three";
import { MapView, MapViewEventNames } from "@xyzmaps/harp-mapview";
export { createEarthMap, beginOrbit } from "./startup";
import { EarthTerrainDataSource } from "./src/terrain-data-source";
import { create, EarthRuntime } from "./src/runtime";
import { createTerrainGeomorph } from "@xyzmaps/harp-terrain-datasource/geomorph/index.ts";

export { EarthTerrainDataSource, loadWorldTerrain, supportsWorldTerrain } from "./src/terrain-data-source";
export { cameraPose, terrainPackUrl } from "./src/share-view";
export { sensorHeight, lensProjection, parseLens, lensParam, type EarthLens } from "./src/lens";
export { calibrateCamera, detectGlobe, frameGlobe, type PhotoPose, type Landmark } from "./src/calibration";
export { sources as imagerySources } from "./src/open-imagery";
export { earthPixelRatio, softwareRasterizer, softwarePixelRatio } from "./src/device-budgets";
export { ephemeris, referenceLongitude, solarUtc } from "./src/ephemeris";
export { providers, providerOf } from "./src/terrain-providers";
export { sourceLevel as imageLevel } from "./src/imagery-provider";
export type { EarthRuntime, EarthMode, EarthControlsContext } from "./src/runtime";

export type EarthMap = MapView & { earth: EarthRuntime };
export function attachEarth(map: MapView, terrain: EarthTerrainDataSource, token: string,
    createControls?: Parameters<typeof create>[4], reference?: Parameters<typeof create>[5],
    orbit?: Parameters<typeof create>[6]): EarthMap {
    const earth = create(THREE, map, terrain, token, createControls, reference, orbit);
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
