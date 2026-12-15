import { MapView } from "@xyzmaps/harp-mapview";
import { EarthConstants, GeoCoordinates } from "@xyzmaps/harp-geoutils";
import { ephemeris, referenceLongitude, solarUtc } from "@xyzmaps/harp-earth/startup";

const center = new GeoCoordinates(38.5, -98.5);
const radians = Math.PI / 180;

export function openingFlight(map: MapView, fixedSun: boolean) {
    const today = new Date();
    const midnight = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    const noon = 12 + (referenceLongitude - center.longitude) / 15;
    const { dec } = ephemeris(solarUtc(midnight, noon)).sun;
    const sunrise = noon - Math.acos(-Math.tan(center.latitude * radians) * Math.tan(dec)) / (15 * radians);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, elapsed = 0, cancelled = false;
    function position(t: number) {
        const vertical = Math.tan(map.camera.fov * radians / 2);
        const horizontal = vertical * map.camera.aspect;
        // Fit the spherical silhouette at departure and both coasts at arrival.
        const angle = Math.atan(0.55 * Math.min(vertical, horizontal));
        const orbit = EarthConstants.EQUATORIAL_RADIUS * (1 / Math.sin(angle) - 1);
        const arrival = Math.max(1700000 / vertical, 2850000 / horizontal);
        // Aim the upper-center ray tangent to Earth, leaving a band of sky above it.
        // Portrait views already show more sky because the coasts set their distance.
        const horizonAngle = Math.atan(0.72 * vertical);
        const tangent = 1 - (arrival / EarthConstants.EQUATORIAL_RADIUS) * Math.sin(horizonAngle);
        const arrivalTilt = Math.max(0, Math.asin(Math.max(-1, tangent)) - horizonAngle) / radians;
        map.lookAt({
            target: center,
            distance: orbit * Math.pow(arrival / orbit, t),
            heading: 0,
            tilt: arrivalTilt * t
        });
    }
    const inputs = ["pointerdown", "wheel", "keydown", "touchstart"];
    function stop() {
        cancelled = true;
        cancelAnimationFrame(frame);
        for (const type of inputs) window.removeEventListener(type, stop, true);
    }
    function advance(delta: number, setSunHour: (hour: number) => void) {
        if (cancelled) return false;
        elapsed += Math.max(0, Math.min(100, delta));
        const progress = reduced.matches ? 1 : Math.min(1, Math.max(0, (elapsed - 550) / 5000));
        const eased = progress * progress * (3 - 2 * progress);
        if (progress > 0) {
            position(eased);
            if (!fixedSun) setSunHour(sunrise + (noon - sunrise) * eased);
        }
        if (progress >= 1) stop();
        return !cancelled;
    }
    position(reduced.matches ? 1 : 0);
    for (const type of inputs) window.addEventListener(type, stop, { capture: true, passive: true });
    return {
        stop,
        advance,
        initialHour: reduced.matches ? noon : sunrise,
        play(setSunHour: (hour: number) => void) {
            if (cancelled) return;
            let last = performance.now();
            function tick(now: number) {
                // Let the opening globe register even if the first shader compile stalls.
                const delta = document.hidden ? 0 : now - last;
                last = now;
                if (advance(delta, setSunHour)) frame = requestAnimationFrame(tick);
            }
            frame = requestAnimationFrame(tick);
        }
    };
}
