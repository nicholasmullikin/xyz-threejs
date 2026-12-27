type Lights = Iterable<{mx: number; my: number; weight?: number}>;
type StreetMask = (x: number, y: number) => ArrayLike<number> | undefined;
import type { Vector3 } from "three";
import type { GeoCoordinates } from "@xyzmaps/harp-geoutils";
// Four channels store incident light from east, west, north and south.
const SIDE = 256;
function raster(data: number[] | Uint8ClampedArray<ArrayBufferLike>, points: Lights, x: number, y: number, scale: number, metres: number, streetMask?: StreetMask) {
    data.fill(0);
    function light(u: number, v: number, gain: number, range: number) {
        const radius = range / metres;
        if (u < -radius || u >= SIDE + radius || v < -radius || v >= SIDE + radius) return;
        for (let j = Math.max(0, Math.ceil(v - radius)); j <= Math.min(SIDE - 1, v + radius); j++)
            for (let i = Math.max(0, Math.ceil(u - radius)); i <= Math.min(SIDE - 1, u + radius); i++) {
                const east = (u - i) * metres, north = (j - v) * metres;
                const d2 = east * east + north * north;
                if (d2 >= range ** 2) continue;
                const weight = gain * (1 - d2 / range ** 2) ** 2 / ((1 + d2 / 64) * Math.sqrt(9 + d2));
                const k = (j * SIDE + i) * 4;
                data[k + (east < 0 ? 1 : 0)] += weight * Math.abs(east);
                data[k + (north < 0 ? 3 : 2)] += weight * Math.abs(north);
            }
    }
    const center = SIDE / 2 - .5;
    for (const point of points) {
        const dx = point.mx - x;
        light((dx - Math.round(dx)) * scale + center, (point.my - y) * scale + center, 255 * (point.weight ?? 1), 22);
    }
    if (!streetMask) return;
    // The z13 cache also covers close streets when a tilted view needs a coarser atlas.
    const step = scale / (8192 * 256);
    // Aggregate to a fixed footprint before splatting. Mercator texels shrink near the poles.
    const stride = Math.max(1, 8 / step);
    const half = (SIDE / 2 + 34 / metres) / step;
    const cx = x * 8192 * 256, cy = y * 8192 * 256;
    for (let ty = Math.floor((cy - half) / 256); ty <= (cy + half) / 256; ty++)
        for (let tx = Math.floor((cx - half) / 256); tx <= (cx + half) / 256; tx++) {
            const mask = streetMask(tx, ty);
            if (!mask) continue;
            const ox = cx - tx * 256, oy = cy - ty * 256;
            const left = Math.max(0, Math.floor((ox - half) / stride) * stride);
            const top = Math.max(0, Math.floor((oy - half) / stride) * stride);
            for (let j = top; j < Math.min(256, oy + half); j += stride)
                for (let i = left; i < Math.min(256, ox + half); i += stride) {
                    let road = 0, east = 0, south = 0;
                    for (let row = j; row < j + stride; row++)
                        for (let col = i; col < i + stride; col++) {
                            const value = mask[row * 256 + col];
                            road += value;
                            east += value * col;
                            south += value * row;
                        }
                    if (road < 32 * stride) continue;
                    const u = (east / road + .5 - ox) * step + center;
                    const v = (south / road + .5 - oy) * step + center;
                    light(u, v, Math.min(210, road / stride * 1.2), 34);
                }
        }
}

function facadeSpill(THREE: typeof import("../three")) {
    const field = { value: null as import("three").DataTexture | null }, east = new THREE.Vector3(), north = new THREE.Vector3();
    const uv = new THREE.Vector4();
    let x: number, y: number, scale: number;
    return {
        uniforms: { lampField: field, lampUv: { value: uv }, lampEast: { value: east }, lampNorth: { value: north } },
        fill(points: Lights, target: GeoCoordinates, meters: number, streetMask?: StreetMask) {
            if (!field.value) {
                const tex = new THREE.DataTexture(new Uint8Array(SIDE * SIDE * 4), SIDE, SIDE);
                tex.magFilter = tex.minFilter = THREE.LinearFilter;
                field.value = tex;
            }
            // Snap the grid to Mercator texels so a camera pan preserves the filter phase.
            scale = 2 ** Math.round(Math.log2(meters / 3));
            const lat = target.latitude * Math.PI / 180;
            x = Math.round((target.longitude + 180) / 360 * scale) / scale;
            y = Math.round((1 - Math.asinh(Math.tan(lat)) / Math.PI) * .5 * scale) / scale;
            raster(new Uint8ClampedArray(field.value.image.data!.buffer), points, x, y, scale, meters / scale, streetMask);
            field.value.needsUpdate = true;
        },
        update(mx: number, my: number, meters: number, up: Vector3, fade: number) {
            if (!field.value) return;
            east.set(-up.y, up.x, 0).normalize();
            north.crossVectors(up, east);
            uv.set(.5 + (mx - x - Math.round(mx - x)) * scale / SIDE,
                .5 + (my - y) * scale / SIDE, scale / (SIDE * meters), fade);
        },
        clear() {
            uv.w = 0;
            field.value?.dispose();
            field.value = null;
        }
    };
}
export { facadeSpill };
