import type { HorizonRequest, HorizonResponse } from "./terrain-horizon-worker";
import type { Texture } from "three";
import { earthWorkerUrl } from "./worker-url.ts";
import { WIDTH, horizonRegion, wrappedDelta, covers, encodeHorizon } from "./terrain-horizon.ts";
function createRegionalShadows(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, stats: { enabled: boolean; active: boolean; renders: number; casters: number; receivers: number; regional: boolean; regionalUpdates: number; regionalBytes: number; }) {
    let worker: Worker | undefined,
        pending: boolean | undefined,
        field: ReturnType<typeof horizonRegion> & {pixels: Uint8Array; target?: {texture: Texture}} | undefined,
        lastUpload: typeof field,
        retryAt = 0,
        updatedAt = -Infinity,
        timer: ReturnType<typeof setTimeout> | undefined;
    let previousBytes = 0;
    const center = { value: new THREE.Vector3() },
        east = { value: new THREE.Vector3() },
        south = { value: new THREE.Vector3() };
    const position = new THREE.Vector2();
    const enabled = { value: 0 };
    const uniforms = {
        regionalSunOrigin: center,
        regionalSunEast: east,
        regionalSunSouth: south,
        regionalSunEnabled: enabled
    };
    function changed(a: { x: number; y: number; slope: number; azimuth: number; } | undefined, b: { x: number; y: number; span: number; dx: number; dy: number; slope: number; azimuth: number; }, scale: number) {
        return (
            !a ||
            Math.abs(wrappedDelta(a.x, b.x)) + Math.abs(a.y - b.y) > b.span * scale ||
            Math.abs(a.slope - b.slope) > 0.035 * scale ||
            Math.cos(a.azimuth - b.azimuth) < 1 - 0.004 * scale
        );
    }
    function wakeIn(ms: number | undefined) {
        if (timer !== undefined) return;
        timer = setTimeout(() => {
            timer = undefined;
            map.update();
        }, ms);
    }
    function retryLater() {
        retryAt = performance.now() + 30000;
        wakeIn(30001);
    }
    function reset() {
        worker?.terminate();
        worker = pending = field = lastUpload = undefined;
        enabled.value = previousBytes = 0;
        clearTimeout(timer);
        timer = undefined;
        retryAt = 0;
        updatedAt = -Infinity;
        stats.regional = false;
    }
    function update(geo: import("@xyzmaps/harp-geoutils").GeoCoordinates, sun: import("three").Vector3) {
        if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap !== "function")
            return;
        const region = horizonRegion(geo.latitude, geo.longitude, sun);
        if (!region) {
            if (worker || timer !== undefined) reset();
            return;
        }
        if (field && changed(field, region, 1)) field = undefined;
        stats.regional = !!field;
        const now = performance.now();
        if (pending || !changed(field, region, 0.27)) return;
        if (now < retryAt) {
            wakeIn(Math.ceil(retryAt - now));
            return;
        }
        if (now - updatedAt < 800) {
            wakeIn(810 - (now - updatedAt));
            return;
        }
        if (!worker) {
            try {
                worker = new Worker(earthWorkerUrl("earth-horizon"));
            } catch {
                retryLater();
                return;
            }
            worker.onmessage = ({ data }: MessageEvent<HorizonResponse>) => {
                pending = false;
                if (data.heights) {
                    field = { ...data.region, pixels: encodeHorizon(data.heights) };
                    const lon = (field!.x * 2 - 1) * Math.PI;
                    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * field!.y)));
                    const sl = Math.sin(lat),
                        cl = Math.cos(lat),
                        so = Math.sin(lon),
                        co = Math.cos(lon);
                    center.value.set(cl * co, cl * so, sl).multiplyScalar(6378.137);
                    east.value.set(-so, co, 0);
                    south.value.set(sl * co, sl * so, -cl);
                    stats.regionalUpdates++;
                    stats.regionalBytes += data.bytes - previousBytes;
                    previousBytes = data.bytes;
                } else retryLater();
                map.update();
            };
            worker.onerror = () => {
                reset();
                retryLater();
                map.update();
            };
        }
        pending = true;
        updatedAt = now;
        worker.postMessage(region satisfies HorizonRequest);
    }
    function upload(renderer: import("three").WebGLRenderer, target: { texture: Texture; }, resolution: number) {
        enabled.value = field ? 1 : 0;
        if (!field || (lastUpload === field && field.target === target)) return;
        // The depth atlas uses its square viewport. A 33-row strip outside that
        // viewport carries one continuous horizon field for every receiver.
        const pixels = new THREE.DataTexture(field.pixels, WIDTH, WIDTH, THREE.RGBAFormat);
        position.set(0, resolution);
        renderer.copyTextureToTexture(pixels, target.texture, null, position);
        pixels.dispose();
        lastUpload = field;
        field.target = target;
    }
    return { update, covers: (key: import("@xyzmaps/harp-geoutils").TileKey) => covers(field, key), uniforms, upload, reset };
}
export { createRegionalShadows };
