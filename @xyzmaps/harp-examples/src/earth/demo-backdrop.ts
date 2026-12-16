// The parent owns visibility. Keep the same map and camera through route changes.
import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";
import type { MapView } from "@xyzmaps/harp-mapview";
import type { OrbitView } from "@xyzmaps/harp-mapview/orbit";
import type { MapControls } from "@xyzmaps/harp-map-controls";
import { createQualityController } from "@xyzmaps/harp-earth/orbit";
import type { EarthRuntime } from "@xyzmaps/harp-earth";

export function attachBackdrop(map: MapView | OrbitView, controls: MapControls | undefined,
    stopFlight: () => void, reset: () => void,
    advance: (delta: number) => boolean | undefined, profiler: EarthRuntime["performance"],
    resize: (pixels: number) => void, loadDetail?: () => Promise<void>) {
    let cached = false, active = false, interactive = false, ready = false, timer = 0;
    let rotating = true, pendingZoom = 0;
    let sleeping = false, requested = false;
    const quality = createQualityController();
    let orbit: {latitude: number; longitude: number; altitude: number; distance: number; tilt: number; heading: number} | undefined;
    // A shared ground view advances its terrain request queue once per draw.
    // Give it up to two seconds at flight cadence. The ordinary blog globe
    // starts in OrbitView and never needs this extra work.
    const terrain = "getDataSourceByName" in map && map.getDataSourceByName("terrain");
    let warmupFrames = terrain ? 30 : 0;
    let previousFrame: number | undefined;
    const notify = (type: string) => parent.postMessage({ type }, location.origin);
    const tick = () => {
        timer = 0;
        if (!active || cached || document.hidden || map.disposed) return;
        sleeping = requested = false;
        const start = performance.now();
        const delta = previousFrame === undefined ? 0 : Math.min(400, start - previousFrame);
        // Apply toolbar input during the engine download. Only deeper zoom needs terrain.
        if (pendingZoom && !controls) {
            const step = pendingZoom * (1 - Math.exp(-delta / 65));
            const distance = Math.max(2000000, map.targetDistance * 2 ** -step);
            pendingZoom -= Math.log2(map.targetDistance / distance);
            if (Math.abs(pendingZoom) < 0.001) pendingZoom = 0;
            map.lookAt({ target: map.target, distance, tilt: map.tilt, heading: map.heading });
        }
        const flying = advance(delta);
        if (flying || interactive || !rotating) {
            orbit = undefined;
        } else {
            orbit ??= { latitude: map.target.latitude, longitude: map.target.longitude,
                altitude: map.target.altitude ?? 0, distance: map.targetDistance,
                tilt: map.tilt, heading: map.heading };
            // One turn per 30 active minutes at continental scale. Slow down
            // proportionally if someone leaves Explore at street scale.
            const degrees = delta / 5000 * Math.min(1, orbit.distance / 4000000);
            orbit.longitude = (orbit.longitude + degrees + 540) % 360 - 180;
            map.lookAt({ target: { latitude: orbit.latitude, longitude: orbit.longitude,
                altitude: orbit.altitude }, distance: orbit.distance, tilt: orbit.tilt,
                heading: orbit.heading });
        }
        previousFrame = start;
        map.renderSync(start);
        if (!ready && map.canvas.style.opacity !== "0") {
            ready = true;
            notify("earth-background-ready");
        }
        if (!interactive && quality.observe({ now: start, cpuMs: performance.now() - start,
            gpuMs: profiler.gpuFrameMs(), gpuSample: profiler.gpuSample, ready, active: false })) resize(quality.current.pixels);
        if (warmupFrames && terrain && "getDataSourceTiles" in map) {
            if (map.getDataSourceTiles(terrain)?.allVisibleTileLoaded) warmupFrames = 0;
            else warmupFrames--;
        }
        // The bare globe has no streaming terrain. Once rotation stops, new
        // textures and camera changes wake it through the normal update event.
        if (!interactive && !rotating && !flying && !requested && ready &&
            "mapView" in map && !map.mapView) {
            sleeping = true;
            return;
        }
        const fps = interactive ? 30 : flying || warmupFrames ? 15 : rotating ? quality.current.idleFps : 3;
        timer = window.setTimeout(tick, Math.max(0, 1000 / fps - (performance.now() - start)));
    };
    const wake = () => {
        requested = true;
        if (sleeping && !timer && active && !cached && !document.hidden)
            timer = window.setTimeout(tick, 0);
    };
    const schedule = () => {
        quality.suspend();
        previousFrame = undefined;
        clearTimeout(timer);
        if (active && !cached && !document.hidden) timer = window.setTimeout(tick, 0);
    };
    const message = (e: MessageEvent) => {
        if (e.source !== parent || e.origin !== location.origin) return;
        if (e.data?.type === "earth-background-active") {
            const changed = active !== !!e.data.active || interactive !== !!e.data.interactive ||
                rotating !== (e.data.rotating !== false);
            rotating = e.data.rotating !== false;
            active = !!e.data.active;
            if (interactive !== !!e.data.interactive && quality.level)
                resize(e.data.interactive ? 1100000 : quality.current.pixels);
            interactive = !!e.data.interactive;
            if (!interactive) pendingZoom = 0;
            if (controls) controls.enabled = interactive;
            if (interactive && loadDetail) {
                const load = loadDetail;
                loadDetail = undefined;
                load().catch(error => {
                    if (!map.disposed) {
                        console.error("Earth detail failed", error);
                        notify("earth-background-failed");
                    }
                });
            }
            if (changed) schedule();
        } else if (interactive && e.data?.type === "earth-background-command") {
            if (e.data.command === "reset") {
                pendingZoom = 0;
                stopFlight();
                return reset();
            }
            const zoom = e.data.command === "zoom-in" ? 1 : e.data.command === "zoom-out" ? -1 : 0;
            if (!zoom) return;
            stopFlight();
            if (controls) controls.setZoomLevel(map.zoomLevel + zoom);
            else pendingZoom = Math.max(1 - map.zoomLevel, pendingZoom + zoom);
        }
    };
    const key = (e: KeyboardEvent) => {
        if (!interactive) return;
        if (e.key === "Escape" || e.key === "Tab") {
            e.preventDefault();
            notify(e.key === "Escape" ? "earth-background-exit" : "earth-background-focus-controls");
        }
    };
    const hide = () => { cached = true; schedule(); };
    const show = () => { cached = false; schedule(); };
    if (controls) controls.enabled = false;
    addEventListener("pagehide", hide);
    addEventListener("pageshow", show);
    addEventListener("message", message);
    addEventListener("keydown", key);
    document.addEventListener("visibilitychange", schedule);
    map.addEventListener(MapViewEventNames.Update, wake);
    map.addEventListener(MapViewEventNames.Dispose, () => {
        map.removeEventListener(MapViewEventNames.Update, wake);
        clearTimeout(timer);
        removeEventListener("pagehide", hide);
        removeEventListener("pageshow", show);
        removeEventListener("message", message);
        removeEventListener("keydown", key);
        document.removeEventListener("visibilitychange", schedule);
    });
    notify("earth-background-loaded");
    if (controls) notify("earth-navigation-ready");
    return (navigation: MapControls) => {
        controls = navigation;
        notify("earth-navigation-ready");
        controls.enabled = interactive;
        if (interactive && pendingZoom) controls.setZoomLevel(map.zoomLevel + pendingZoom);
    };
}
