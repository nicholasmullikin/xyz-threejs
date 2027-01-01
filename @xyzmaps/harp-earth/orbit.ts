import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";
import * as THREE from "./three";
import { LinearSRGBColorSpace, WebGLRenderer } from "three";
import type { MapView } from "@xyzmaps/harp-mapview";
import { OrbitView } from "@xyzmaps/harp-mapview/orbit";
import { clipPlanes } from "./src/math";
import { createGlobalSurface } from "./src/global-surface.ts";
import { createTextureLoader } from "./src/textures";
import { createPlanet } from "./src/planet.ts";

export { createQualityController } from "./src/performance.ts";
export { earthPixelRatio, softwareRasterizer, softwarePixelRatio } from "./src/device-budgets";
export { ephemeris, referenceLongitude, solarUtc } from "./src/ephemeris";
export { cameraPose } from "./src/share-view";

export function createOrbitView(canvas: HTMLCanvasElement) {
    const renderer = new WebGLRenderer({
        canvas, stencil: true, logarithmicDepthBuffer: true, antialias: window.devicePixelRatio < 2
    });
    // Earth shaders encode display RGB themselves. Match the intermediate target
    // so entering dynamic resolution reuses the same programs.
    renderer.outputColorSpace = LinearSRGBColorSpace;
    return new OrbitView(renderer, clipPlanes());
}

/** Start the global surface before detailed sources are available. attachEarth
 * takes over the same camera, lighting, textures and profiler on this MapView. */
export function beginOrbit(map: MapView | OrbitView, token: string, backdrop = false) {
    const planet = createPlanet(THREE, map, { orbitalCoverage: true, backdrop });
    const { sky, environment, profiler } = planet;
    const loader = createTextureLoader(THREE);
    const surface = createGlobalSurface(
        THREE, loader, map, token, { stageSurface: !backdrop }, () => map.update()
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
        get textured() { return surface.atTarget; },
        environment,
        setSunHour: planet.setSunHour,
        takeOver(target: MapView) {
            if (target !== (map instanceof OrbitView ? map.mapView : map) || target.disposed || target.prepareRenderTiles !== update)
                throw new Error("Expected an active orbit on this map");
            map.removeEventListener(MapViewEventNames.Dispose, dispose);
            target.prepareRenderTiles = undefined;
            environment.loadCloudNoise();
            return { ...planet, loader, surface };
        }
    };
}
