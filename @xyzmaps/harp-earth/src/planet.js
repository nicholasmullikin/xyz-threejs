const { create: createAtmosphere } = require("./atmosphere");
const { create: createEnvironment } = require("./environment");
const { solarUtc } = require("./ephemeris");

function createPlanet(THREE, map, { orbitalCoverage = false, backdrop = false } = {}) {
    const profiler = require("./performance").createProfiler(map);
    const params = new URLSearchParams(location.search);
    const budget = require("./device-budgets").deviceBudgets(globalThis.navigator);
    const requestedWater = params.get("reflection");
    const waterDebug = requestedWater === "mask";
    let waterModel = waterDebug ? "coastal" : requestedWater;
    if (requestedWater === "auto") {
        const caps = map.renderer.capabilities;
        const conserve = globalThis.navigator?.connection?.saveData ||
            require("./device-budgets").softwareRasterizer(map.renderer.getContext());
        waterModel = conserve || caps.maxTextures < 16 ? "shared" :
            !caps.isWebGL2 || budget.rasterMiB <= 48 || globalThis.matchMedia?.("(pointer: coarse)").matches ? "waves" : "coastal";
    }
    const orbitWater = ["waves","clouds","planar","coastal"].includes(waterModel) && map.renderer.capabilities.maxTextures >= 16;
    const sky = createAtmosphere(THREE, map, { surfaceFallback: true, orbitWater, backdrop, allowWebGPU: !backdrop }),
        environment = createEnvironment(THREE, map, sky, { forecast: true, orbitalCoverage, autonomousAnimation: !backdrop, deferCloudNoise: backdrop });
    const today = new Date();
    const midnight = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    let sunHour = 14;
    function setSunHour(hour) {
        sunHour = hour;
        sky.setTime(solarUtc(midnight, hour));
        map.update();
    }
    return { sky, environment, profiler, waterModel, waterDebug, orbitWater, setSunHour,
        getSunHour: () => sunHour };
}
module.exports = { createPlanet };
