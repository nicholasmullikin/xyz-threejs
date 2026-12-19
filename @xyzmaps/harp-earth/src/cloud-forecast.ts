import type { ForecastRequest, ForecastResponse } from "./forecast-worker";
import type { DataTexture } from "three";
import * as workerUrlModule from "./worker-url.ts";
// Own the forecast texture separately from the historical coverage texture.
// Worker termination cancels downloads and bounds state across rapid changes.
function createForecast(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView | import("@xyzmaps/harp-mapview/orbit").OrbitView, uniforms: Record<string, import("three").IUniform>, status: import("./environment").EnvironmentStatus, cloudSystem: { setPreset: (arg0: string | number) => void; }, historical: () => import("three").Texture | undefined, placeholder: DataTexture) {
    let worker: Worker | undefined, cached: DataTexture, requested = false, valid = 0;
    function stop() {
        worker?.terminate();
        worker = undefined;
    }
    function setPreset(id: string | number) {
        requested = id === "forecast";
        stop();
        uniforms.cloudMap.value = historical() || placeholder;
        status.cloudReady = !!historical();
        status.forecast = "";
        if (!requested) {
            cloudSystem.setPreset(id);
            return;
        }
        function apply() {
            uniforms.cloudMap.value = cached;
            status.cloudReady = true;
            status.forecast = "NOAA GFS · " + new Date(valid).toISOString().slice(0,16).replace("T"," ") + " UTC";
            cloudSystem.setPreset(-1);
        }
        if (cached && Math.abs(Date.now() - valid) <= 90 * 60000) {
            apply();
            return;
        }
        cloudSystem.setPreset(0);
        status.forecast = "Loading global forecast…";
        function unavailable() {
            stop();
            status.forecast = "NOAA unavailable. Historical coverage selected.";
            map.update();
        }
        try {worker = new Worker(workerUrlModule.earthWorkerUrl("earth-weather"));} catch {unavailable();return;}
        worker.onerror = unavailable;
        worker.onmessage = ({data}: MessageEvent<ForecastResponse>) => {
            stop();
            if (data.error !== undefined) {unavailable();return;}
            cached?.dispose();
            cached = new THREE.DataTexture(data.rgba, data.width, data.height, THREE.RGBAFormat);
            cached.wrapS = THREE.RepeatWrapping;
            cached.magFilter = THREE.LinearFilter;
            cached.minFilter = THREE.LinearMipmapLinearFilter;
            cached.generateMipmaps = true;
            cached.needsUpdate = true;
            valid = data.valid;
            apply();
        };
        worker.postMessage(null satisfies ForecastRequest);
    }
    return {
        setPreset,
        get active() {return requested && uniforms.cloudPreset.value < 0;},
        dispose() {
            stop();
            uniforms.cloudMap.value = historical() || placeholder;
            cached?.dispose();
        }
    };
}
export { createForecast };
