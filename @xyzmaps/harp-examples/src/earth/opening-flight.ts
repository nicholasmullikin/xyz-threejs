import { openingPose } from "./opening-pose.ts";
import { EarthConstants, GeoCoordinates } from "@xyzmaps/harp-geoutils";
import { ephemeris, referenceLongitude, solarUtc } from "@xyzmaps/harp-earth/orbit";

const center = new GeoCoordinates(38.5, -98.5);
const radians = Math.PI / 180;

interface FlightView {
    camera: { fov: number; aspect: number };
    lookAt(pose: { target: GeoCoordinates; distance: number; heading: number; tilt: number }): void;
}

export function openingFlight(map: FlightView, fixedSun: boolean) {
    const today = new Date();
    const midnight = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    const noon = 12 + (referenceLongitude - center.longitude) / 15;
    const { dec } = ephemeris(solarUtc(midnight, noon)).sun;
    const sunrise = noon - Math.acos(-Math.tan(center.latitude * radians) * Math.tan(dec)) / (15 * radians);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const preview = document.querySelector<HTMLCanvasElement>("#earth-start canvas");
    let elapsed = Number(preview?.dataset.flightMs) || 0;
    if (preview) {
        preview.dataset.flightDone = "true";
        preview.dispatchEvent(new Event("flightend"));
    }
    let frame = 0, cancelled = false;
    function position() {
        const { distance, tilt, eased } = openingPose(reduced.matches ? Infinity : elapsed,
            map.camera.aspect, map.camera.fov);
        map.lookAt({ target: center, distance: distance * EarthConstants.EQUATORIAL_RADIUS,
            heading: 0, tilt: tilt / radians });
        return eased;
    }
    const sunHour = (t: number) => sunrise + (noon - sunrise) * t;
    const inputs = ["pointerdown", "wheel", "keydown", "touchstart"];
    function stop() {
        cancelled = true;
        cancelAnimationFrame(frame);
        for (const type of inputs) window.removeEventListener(type, stop, true);
    }
    function advance(delta: number, setSunHour: (hour: number) => void) {
        if (cancelled) return false;
        elapsed += Math.max(0, Math.min(100, delta));
        const eased = position();
        if (!fixedSun) setSunHour(sunHour(eased));
        if (eased === 1) stop();
        return !cancelled;
    }
    const initialHour = sunHour(position());
    function enableInput() {
        if (cancelled) return;
        for (const type of inputs) window.addEventListener(type, stop, { capture: true, passive: true });
    }
    return {
        stop,
        enableInput,
        advance,
        initialHour,
        get playing() { return !cancelled; },
        play(setSunHour: (hour: number) => void) {
            if (cancelled) return;
            let last = performance.now();
            function tick(now: number) {
                const delta = document.hidden ? 0 : now - last;
                last = now;
                if (advance(delta, setSunHour)) frame = requestAnimationFrame(tick);
            }
            frame = requestAnimationFrame(tick);
        }
    };
}
