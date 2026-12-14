// The parent owns visibility. Keep the same map and camera through route changes.
import { MapView, MapViewEventNames } from "@xyzmaps/harp-mapview";
import { MapControls } from "@xyzmaps/harp-map-controls";

export function attachBackdrop(map: MapView, controls: MapControls, reset: () => void,
    advance: (delta: number) => boolean | undefined) {
    let cached = false, active = false, interactive = false, ready = false, timer = 0;
    let rotating = true;
    let orbit: {latitude: number; longitude: number; altitude: number; distance: number; tilt: number; heading: number} | undefined;
    let previousFrame: number | undefined;
    const notify = (type: string) => parent.postMessage({ type }, location.origin);
    const tick = () => {
        timer = 0;
        if (!active || cached || document.hidden || map.disposed) return;
        const start = performance.now();
        const delta = previousFrame === undefined ? 0 : Math.min(100, start - previousFrame);
        if (advance(delta) || interactive || !rotating) {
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
        timer = window.setTimeout(tick, Math.max(0, 1000 / (interactive ? 30 : 15) - (performance.now() - start)));
    };
    const schedule = () => {
        previousFrame = undefined;
        clearTimeout(timer);
        if (active && !cached && !document.hidden) timer = window.setTimeout(tick, 0);
    };
    const message = (e: MessageEvent) => {
        if (e.source !== parent || e.origin !== location.origin) return;
        if (e.data?.type === "earth-background-active") {
            const changed = active !== !!e.data.active || interactive !== !!e.data.interactive;
            rotating = e.data.rotating !== false;
            active = !!e.data.active;
            interactive = !!e.data.interactive;
            controls.enabled = interactive;
            if (changed) schedule();
        } else if (interactive && e.data?.type === "earth-background-command") {
            if (e.data.command === "reset") reset();
            if (e.data.command === "zoom-in") controls.setZoomLevel(map.zoomLevel + 1);
            if (e.data.command === "zoom-out") controls.setZoomLevel(map.zoomLevel - 1);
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
    controls.enabled = false;
    addEventListener("pagehide", hide);
    addEventListener("pageshow", show);
    addEventListener("message", message);
    addEventListener("keydown", key);
    document.addEventListener("visibilitychange", schedule);
    map.addEventListener(MapViewEventNames.Dispose, () => {
        clearTimeout(timer);
        removeEventListener("pagehide", hide);
        removeEventListener("pageshow", show);
        removeEventListener("message", message);
        removeEventListener("keydown", key);
        document.removeEventListener("visibilitychange", schedule);
    });
    notify("earth-background-loaded");
}
