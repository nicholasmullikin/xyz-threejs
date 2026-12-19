import { textureData } from "./render-types.ts";
import type { CanvasTexture, Texture } from "three";
// The default covers Los Angeles. The regional experiment follows the viewer. Red is
// display brightness. Transparent pixels represent unlit ground.
import { drawRaster } from "./textures.ts";
const root = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Night_Lights/default/2016-01-01/GoogleMapsCompatible_Level8";

function regionalWindow({ latitude, longitude }: {latitude: number; longitude: number}, current: { x: number; y: number; } | undefined) {
    let x = ((longitude + 180) % 360 + 360) % 360 / 360 * 128;
    if (current) x -= 128 * Math.round((x - current.x - 2) / 128);
    const row = 64 * (1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI);
    const y = Math.max(2, Math.min(126, row));
    if (current && Math.abs(x - current.x - 2) < 1.35 && Math.abs(y - current.y - 2) < 1.35)
        return current;
    return { x: (Math.round(x) + 128) % 128 - 2, y: Math.round(y) - 2 };
}

function canvas(width: number, height: number) {
    return Object.assign(document.createElement("canvas"), { width, height });
}
function createNightPilot(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView | import("@xyzmaps/harp-mapview/orbit").OrbitView, loader: ReturnType<typeof import("./textures").createTextureLoader>, uniforms: import("./environment").EnvironmentUniforms, status: import("./environment").EnvironmentStatus, scalarFormat: typeof import("./night-detail").scalarFormat) {
    const mode = new URLSearchParams(globalThis.location?.search).get("nightImagery");
    const regional = mode === "regional";
    const side = regional ? 4 : 2;
    const tiles = new Map<string, Texture>();
    let region = regional ? undefined : { x: 43, y: 101 };
    let keys: string[] = [], displayed: { x: number; y: number; } | undefined;
    let cancel: (() => void) | undefined, wake: string | number | NodeJS.Timeout | undefined, eligibleAt: number | undefined, retryAt = 0, packed: CanvasTexture | undefined, source: Texture | undefined, last: number;

    const stats = status.nightPilot = { requests: 0, bytes: 0, failures: 0, ready: 0, blend: 0 };
    function pack(page: Texture, previous?: { image: CanvasImageSource; } | undefined) {
        const sheet = canvas(1024, 2048);
        const ctx = sheet.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");
        ctx.fillStyle = "black";
        ctx.fillRect(0, 0, sheet.width, sheet.height);
        drawRaster(ctx, page, 0, 0, 1024, 1024, 0, 1024, 1024, 1024);
        if (previous) ctx.drawImage(previous.image, 0, 0, 1024, 1024, 0, 0, 1024, 1024);
        else keys.forEach((key, i) =>
            drawRaster(ctx, tiles.get(key)!, 0, 0, 256, 256, (i % side) * 256, Math.floor(i / side) * 256, 256, 256)
        );
        // Preserve the regional exposure. Sample this low-pass copy alongside
        // the native image to isolate detail finer than the bundled lights.
        if (!regional) {
            const low = canvas(64, 64);
            const small = low.getContext("2d");
            if (!small) throw new Error("Canvas unavailable");
            small.imageSmoothingQuality = "high";
            small.drawImage(sheet, 0, 0, 512, 512, 0, 0, 64, 64);
            ctx.drawImage(low, 512, 0);
        }
        const texture = new THREE.CanvasTexture(sheet);
        scalarFormat(THREE, map.renderer, texture);
        return texture;
    }
    function schedule(ms: number) {
        clearTimeout(wake);
        wake = setTimeout(() => map.update(), ms + 1);
    }
    function update(page: Texture | undefined, target: import("@xyzmaps/harp-geoutils").GeoCoordinates | undefined, now: number) {
        const wanted = mode !== "local" && page && target && !document.hidden &&
            !globalThis.navigator?.connection?.saveData &&
            (regional ? Math.abs(target.latitude) < 85 : target.latitude > 32.8 && target.latitude < 36.5 &&
            target.longitude > -120.2 && target.longitude < -116.4);
        const desired = wanted && regional ? regionalWindow(target, region) : region;
        if (wanted && desired && (!keys.length || desired !== region)) {
            cancel?.();
            cancel = eligibleAt = undefined;
            retryAt = 0;
            region = desired;
            const n = regional ? 128 : 256;
            keys = Array.from({ length: side * side }, (_, i) =>
                (regional ? "7/" : "8/") + (desired.y + Math.floor(i / side)) + "/" + ((desired.x + i % side + n) % n));
            for (const [key, tile] of tiles) if (!keys.includes(key)) {
                tile.dispose();
                tiles.delete(key);
            }
            stats.ready = tiles.size;
        }
        if (wanted) {
            if (eligibleAt === undefined) {
                eligibleAt = now + 200;
                schedule(200);
            }
            const key = keys.find(k => !tiles.has(k));
            if (key && !cancel && now >= Math.max(eligibleAt, retryAt)) {
                stats.requests++;
                cancel = loader.load(root + "/" + key + ".png", (t) => {
                    cancel = undefined;
                    tiles.set(key, t);
                    stats.bytes += textureData(t).encodedBytes || 0;
                    stats.ready = tiles.size;
                    map.update();
                }, undefined, () => {
                    cancel = undefined;
                    stats.failures++;
                    retryAt = performance.now() + 30000;
                    schedule(30000);
                }, { bitmap: true });
            } else if (!cancel && key && now < retryAt) schedule(retryAt - now);
        } else {
            cancel?.();
            cancel = eligibleAt = undefined;
            clearTimeout(wake);
        }
        const step = Math.min(64, Math.max(0, now - (last ?? now))) / 550;
        last = now;
        const overlap = uniforms.nightRegionOverlap.value;
        const ready = wanted && tiles.size === side * side;
        const change = region && ready && displayed !== region;
        // Fade only the part absent from the next atlas. Keep drawing the old
        // sheet until all replacement tiles are available.
        if (regional) {
            if (change && region && displayed && (overlap.z === 0 || overlap.x === region.x && overlap.y === region.y))
                overlap.set(region.x, region.y, Math.min(1, overlap.z + step * 2));
            else overlap.z = Math.max(0, overlap.z - step * 2);
        }
        if (change && (!displayed || stats.blend === 0 || overlap.z === 1)) {
            if (regional) {
                if (displayed) overlap.set(displayed.x, displayed.y, stats.blend > 0 ? 1 : 0);
                if (region) uniforms.nightRegion.value.set(region.x, region.y);
            }
            displayed = region;
            packed?.dispose();
            packed = pack(page);
            source = page;
        } else if (packed && source !== page) {
            const old = packed;
            packed = wanted ? pack(page, regional ? old : undefined) : undefined;
            source = page;
            old.dispose();
            if (!packed) {
                displayed = undefined;
                stats.blend = 0;
            }
        }
        const goal = wanted && packed ? 1 : 0;
        stats.blend += Math.sign(goal - stats.blend) * Math.min(step, Math.abs(goal - stats.blend));
        if (change || overlap.z > 0 || stats.blend !== goal) map.update();
        uniforms.nightPilotBlend.value = stats.blend;
        uniforms.nightDetailMap.value = (stats.blend > 0 ? packed : page) ?? null;
    }
    return { update, dispose() {
        clearTimeout(wake);
        cancel?.();
        packed?.dispose();
        tiles.forEach(t => t.dispose());
    } };
}
export { createNightPilot, regionalWindow };
