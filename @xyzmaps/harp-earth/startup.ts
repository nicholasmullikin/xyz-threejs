import * as THREE from "./three";
import { sphereProjection } from "@xyzmaps/harp-geoutils";
import { MapView, MapViewEventNames } from "@xyzmaps/harp-mapview";
import { deviceBudgets } from "./src/device-budgets";
import { earthWorkerUrl } from "./src/worker-url";
import { clipPlanes } from "./src/math";
import { createGlobalSurface } from "./src/global-surface";
import { createTextureLoader } from "./src/textures";
import { createPlanet } from "./src/planet";

export { createQualityController } from "./src/performance";
export { softwareRasterizer, softwarePixelRatio } from "./src/device-budgets";
export { ephemeris, referenceLongitude, solarUtc } from "./src/ephemeris";
export { cameraPose } from "./src/share-view";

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

/** Start the global surface before detailed sources are available. attachEarth
 * takes over the same camera, lighting, textures and profiler on this MapView. */
export function beginOrbit(map: MapView, token: string, backdrop = false) {
    const planet = createPlanet(THREE, map, { orbitalCoverage: true, autonomousAnimation: !backdrop });
    const { sky, environment, profiler } = planet;
    const loader = createTextureLoader(THREE);
    const surface = createGlobalSurface(
        THREE, loader, map, token, {}, () => map.update()
    );
    const update = () => {
        sky.update();
        environment.update("a");
        const compact = backdrop && Math.min(map.canvas.width, map.canvas.height) < 700;
        surface.update(map.zoomLevel, false, compact ? 2048 : 4096);
        surface.bind(sky, environment);
    };
    const dispose = () => {
        map.prepareRenderTiles = undefined;
        surface.dispose();
        loader.dispose();
        profiler.dispose();
        environment.dispose();
        sky.dispose();
    };
    map.prepareRenderTiles = update;
    map.addEventListener(MapViewEventNames.Dispose, dispose);
    map.update();
    return {
        performance: profiler,
        environment,
        setSunHour: planet.setSunHour,
        takeOver(target: MapView) {
            if (target !== map || map.disposed || map.prepareRenderTiles !== update)
                throw new Error("Expected an active orbit on this map");
            map.removeEventListener(MapViewEventNames.Dispose, dispose);
            map.prepareRenderTiles = undefined;
            return { ...planet, loader, surface };
        }
    };
}
