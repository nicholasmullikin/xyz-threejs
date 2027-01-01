import * as deviceBudgetsModule from "./device-budgets.ts";
import * as performanceModule from "./performance.ts";
import * as environmentModule from "./environment.ts";
import * as atmosphereModule from "./atmosphere.ts";
const { create: createAtmosphere } = atmosphereModule;
const { create: createEnvironment } = environmentModule;
import { solarUtc } from "./ephemeris.ts";

function createPlanet(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView | import("@xyzmaps/harp-mapview/orbit").OrbitView, { orbitalCoverage = false, backdrop = false } = {}) {
    const profiler = performanceModule.createProfiler(map);
    const params = new URLSearchParams(location.search);
    const ground = deviceBudgetsModule.groundDefaults(globalThis.navigator, map.renderer);
    const requestedWater = params.get("reflection");
    const waterDebug = requestedWater === "mask";
    const waterModel = waterDebug ? "coastal" : requestedWater === "auto" ? ground.reflection : requestedWater;
    const orbitWater = ["waves","clouds","planar","coastal"].includes(waterModel ?? "") && map.renderer.capabilities.maxTextures >= 16;
    const sky = createAtmosphere(THREE, map, { surfaceFallback: true, orbitWater, backdrop, allowWebGPU: !backdrop }),
        environment = createEnvironment(THREE, map, sky, { forecast: true, orbitalCoverage, autonomousAnimation: !backdrop, deferCloudNoise: backdrop });
    const today = new Date();
    const midnight = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    let sunHour = 14;
    function setSunHour(hour: number) {
        sunHour = hour;
        sky.setTime(solarUtc(midnight, hour));
        map.update();
    }
    return { sky, environment, profiler, ground, waterModel, waterDebug, orbitWater, setSunHour,
        getSunHour: () => sunHour };
}
export { createPlanet };
