// Estimate upwind open-water distance from the resident shoreline mask. West
// and south neighbours lie upwind of the simulated prevailing wind. Unknown
// cells remain exposed until a survey supplies a shoreline.
import { oceanAt } from "./water-mask.ts";
const SIDE = 128;
function fillFetch(mask: Uint8Array, stride: number, present: (Uint8Array | undefined)[], metres: number, out: Uint8Array | Uint8ClampedArray) {
    const distance = new Float32Array(SIDE);
    distance.fill(1800);
    for (let y = SIDE - 1; y >= 0; y--) {
        let west = 1800;
        for (let x = 0; x < SIDE; x++) {
            const tile = (y >> 5) * 4 + (x >> 5);
            const cell =
                Math.floor(((y + 0.5) * stride) / SIDE) * stride +
                Math.floor(((x + 0.5) * stride) / SIDE);
            const wet = mask[cell] !== 0;
            const sheltered = present[tile] && !wet;
            const fetch = sheltered
                ? 0
                : present[tile]
                  ? Math.min(1800, metres + 0.62 * west + 0.38 * distance[x])
                  : 1800;
            west = distance[x] = fetch;
            // Retain capillary ripples in small, sheltered pools.
            out[y * SIDE + x] = Math.round(255 * Math.min(1, fetch / 1400));
        }
    }
}
// Distance to the nearest non-ocean or unknown cell in two-metre units. Two
// sweeps of the coarse shoreline grid keep the work bounded as tiles arrive.
function fillOffshore(mask: Uint8Array, stride: number, present: (Uint8Array | undefined)[], metres: number, out: Uint8Array | Uint8ClampedArray) {
    const step = Math.max(1, Math.round(metres / 2));
    const scale = stride / SIDE;
    for (let y = 0; y < SIDE; y++) {
        const row = Math.floor((y + 0.5) * scale) * stride;
        for (let x = 0; x < SIDE; x++) {
            const i = y * SIDE + x;
            const wet = oceanAt(present[(y >> 5) * 4 + (x >> 5)], x, y) &&
                mask[row + Math.floor((x + 0.5) * scale)];
            out[i] = wet ? Math.min(255, step + Math.min(x ? out[i - 1] : 0, y ? out[i - SIDE] : 0)) : 0;
        }
    }
    for (let i = out.length - 1; i >= 0; i--) {
        const east = (i + 1) % SIDE ? out[i + 1] : 0;
        const south = i + SIDE < out.length ? out[i + SIDE] : 0;
        out[i] = Math.min(out[i], step + Math.min(east, south));
    }
}
export { SIDE, fillFetch, fillOffshore };
