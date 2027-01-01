import type { VectorTileLayer } from "@mapbox/vector-tile";
import { regionalLanduse } from "./regional-landuse.ts";

const circumference = 40075016.7;
const bridgeStrips = 2 ** 12;

// Use the same world lattice on both sides of a clipped road. Spacing is
// coarser than actual fixtures: one point can represent a group of lamps.
// Integer hashes keep decisions independent of feature order and line direction.
function noise(a: number, b: number) {
    let h = Math.imul(a, 1597334677) ^ Math.imul(b, 3812015801);
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
export function regionalLights(layers: Record<string, VectorTileLayer>, tile: import("./math").PageAddress, sample?: (x:number,y:number)=>number, traffic = false) {
    const landuse = regionalLanduse(layers);
    const groups: number[][][] = [[], [], [], []];
    const n = 2 ** tile.z;
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - (2 * (tile.y + 0.5)) / n)));
    const tileMetres = (circumference * Math.cos(latitude)) / n;
    function add(kind: number, x: number, y: number, height: number, facing = 0) {
        if (x >= 0 && y >= 0 && x < 1 && y < 1)
            groups[kind].push([x, y, height, kind, facing, landuse(x, y)]);
    }
    const roads = layers.transportation;
    for (let i = 0; roads && i < roads.length; i++) {
        const f = roads.feature(i),
            p = f.properties;
        if (
            f.type !== 2 ||
            !["motorway", "trunk", "primary", "secondary", "tertiary"].includes(String(p.class)) ||
            p.brunnel === "tunnel" ||
            p.lit === "no" ||
            p.lit === false ||
            p.surface === "unpaved" ||
            p.indoor
        )
            continue;
        const bridge = p.brunnel === "bridge";
        const minor = p.class === "secondary" || p.class === "tertiary";
        const stepMetres = minor ? 145 : 115;
        const spacing = 1 / Math.max(1, Math.round(tileMetres / stepMetres));
        for (const line of f.loadGeometry()) {
            for (let j = 1; j < line.length; j++) {
                const a = line[j - 1],
                    b = line[j];
                const dx = (b.x - a.x) / f.extent,
                    dy = (b.y - a.y) / f.extent;
                const useX = Math.abs(dx) >= Math.abs(dy);
                const origin = useX ? tile.x : tile.y;
                const start = origin + (useX ? a.x : a.y) / f.extent;
                const delta = useX ? dx : dy;
                if (!delta) continue;
                if (bridge) {
                    // Anchor lamp groups to fixed Mercator strips, independent of tile zoom.
                    // Sample scale at the strip midpoint even for clipped segments so both
                    // sides of a row boundary use the same number of slots.
                    const width = n / bridgeStrips;
                    const lo = Math.min(start, start + delta) / width;
                    const hi = Math.max(start, start + delta) / width;
                    for (let strip = Math.floor(lo); strip < hi; strip++) {
                        const mid = (strip + 0.5) * width;
                        const y = useX ? tile.y + a.y / f.extent + dy * ((mid - start) / delta) : mid;
                        const metres = circumference / (bridgeStrips * Math.cosh(Math.PI * (1 - 2 * y / n)));
                        const slots = Math.max(1, Math.round(metres / 85));
                        const first = Math.max(0, Math.floor((lo - strip) * slots));
                        const end = Math.min(slots, (hi - strip) * slots);
                        for (let k = first; k < end; k++) {
                            const jitter = (noise(k, strip & (bridgeStrips - 1)) - 0.5) * 0.09;
                            const at = strip + (k + 0.5 + jitter) / slots;
                            if (at < lo || at >= hi) continue;
                            const t = (at * width - start) / delta;
                            add(0, a.x / f.extent + dx * t, a.y / f.extent + dy * t, 15);
                        }
                    }
                    continue;
                }
                const lo = Math.floor(Math.min(start, start + delta) / spacing);
                const hi = Math.ceil(Math.max(start, start + delta) / spacing);
                for (let k = lo; k <= hi; k++) {
                    const nominal = (k * spacing - start) / delta;
                    const cross = useX
                        ? tile.y + a.y / f.extent + dy * nominal
                        : tile.x + a.x / f.extent + dx * nominal;
                    const band = Math.floor(cross / spacing);
                    const seed = noise(k, band);
                    // Nearby fixtures share a busier or quieter stretch.
                    const street = noise(Math.floor(k / 5), Math.floor(band / 3));
                    // Fixed samples of traffic along the road tangent. Canonicalize
                    // two-way streets so feature order and reversed lines agree.
                    if (traffic) {
                        // Leave quiet stretches between groups. Junction queues use the finer building tiles.
                        const slots = minor ? 2 : 3;
                        const quiet = noise(k + 813, band);
                        const flow = .12 + .76 * noise(Math.floor(k / 3) + 91, band);
                        for (let j = 0; j < slots; j++) {
                            const key = k * slots + j;
                            if (noise(key + 381, band) < (minor ? .36 : .09) + .91 * quiet) continue;
                            const at = k + (j + .1 + .8 * noise(key + 62, band)) / slots;
                            const u = (at * spacing - start) / delta;
                            if (u < 0 || u >= 1) continue;
                            const oneWay = p.oneway === "yes" ? 1 : Number(p.oneway);
                            const sign = oneWay === 1 || oneWay === -1 ? oneWay :
                                Math.sign(delta) * (noise(key + 154, band) < flow ? -1 : 1);
                            add(3, a.x / f.extent + dx * u, a.y / f.extent + dy * u,
                                1.2, Math.atan2(-dy * sign, dx * sign));
                        }
                    }
                    if (
                        p.lit !== "yes" &&
                        p.lit !== true &&
                        noise(k + 173, band) < (minor ? 0.18 : 0.06) + street * 0.17
                    )
                        continue;
                    const shifted = (k + (seed - 0.5) * 0.66) * spacing;
                    const t = (shifted - start) / delta;
                    if (t >= 0 && t < 1)
                        add(2, a.x / f.extent + dx * t, a.y / f.extent + dy * t, 7);
                }
            }
        }
    }
    const buildings = layers.building;
    for (let i = 0; buildings && i < buildings.length; i++) {
        const f = buildings.feature(i);
        if (f.type !== 3 || f.properties.hide_3d || Number(f.properties.render_min_height) > 0) continue;
        // Ignore holes and raised parts when placing lamps on the street frontage.
        for (const ring of f.loadGeometry()) {
            let best = 0,
                area = 0,
                perimeter = 0,
                a,
                b;
            for (let j = 1; j < ring.length; j++) {
                const u = ring[j - 1],
                    v = ring[j],
                    length = Math.hypot(v.x - u.x, v.y - u.y);
                area += u.x * v.y - v.x * u.y;
                perimeter += length;
                if (length > best) {
                    best = length;
                    a = u;
                    b = v;
                }
            }
            // Outer rings wind clockwise in the tile's downward-y coordinates.
            if (!a || !b || area <= 0) continue;
            if (traffic && tile.z === 13) {
                // City tiles merge neighboring buildings into blocks. Trace their
                // exterior, including the short frontages left between long walls.
                const count = Math.min(96, Math.round(perimeter * tileMetres / f.extent / 72));
                if (!count) continue;
                const stride = perimeter / count;
                const h = Math.min(25, Math.max(3, (Number(f.properties.render_height) || 7) * .62));
                let left = 0, k = 0;
                const seed = Math.round(ring[0].x + ring[0].y * f.extent);
                for (let j = 1; j < ring.length && k < count; j++) {
                    const u = ring[j-1], v = ring[j];
                    const dx = v.x - u.x, dy = v.y - u.y;
                    const length = Math.hypot(dx, dy);
                    if (!length) continue;
                    while (k < count) {
                        const d = (k + .12 + .76 * noise(seed,k)) * stride - left;
                        if (d >= length) break;
                        const t = d / length;
                        add(1, (u.x+dx*t)/f.extent, (u.y+dy*t)/f.extent, h, Math.atan2(dx,dy));
                        k++;
                    }
                    left += length;
                }
                continue;
            }
            if ((best * tileMetres) / f.extent < 50) continue;
            const metres = (best * tileMetres) / f.extent;
            const district = landuse((a.x + b.x) / (2 * f.extent), (a.y + b.y) / (2 * f.extent));
            const count =
                district === 3
                    ? Math.min(6, Math.max(2, Math.round(metres / 50)))
                    : district === 2
                      ? Math.min(4, Math.max(2, Math.round(metres / 38)))
                      : 2;
            const h = Math.min(50, Math.max(6, Number(f.properties.render_height) || 9));
            const facing = Math.atan2(b.x - a.x, b.y - a.y);
            for (let index = 0; index < count; index++) {
                const t = (index + 0.5) / count;
                add(
                    1,
                    (a.x + (b.x - a.x) * t) / f.extent,
                    (a.y + (b.y - a.y) * t) / f.extent,
                    district === 3 ? Math.min(9, h * 0.75) : h * 0.72,
                    facing
                );
            }
        }
    }
    // Reserve a share for every populated class. One representative carries
    // the mean number of candidates in its stratum, including discarded lights.
    const points: number[] = [],
        counts = [0, 0, 0],
        appearance: number[] = [];
    // Keep the majority of the budget available for permanent lights at any view angle.
    const trafficSlots = Math.min(512, groups[3].length);
    const wallSlots = traffic ? Math.min(1536, groups[1].length) : groups[1].length;
    let remaining = groups[0].length + wallSlots + groups[2].length + trafficSlots;
    let slots = Math.min(1536 + (traffic ? Math.max(0, wallSlots - 512) : 0), remaining);
    let classes = groups.filter(group => group.length).length;
    for (const [category, group] of groups.entries()) {
        if (!group.length) continue;
        classes--;
        const demand = category === 3 ? trafficSlots : category === 1 ? wallSlots : group.length;
        const count = Math.min(slots - classes, Math.max(1, Math.round(slots * demand / remaining)));
        const weight = group.length / count;
        slots -= count;
        remaining -= demand;
        for (let i = 0; i < count; i++) {
            const [x, y, h, kind, facing, zone] = group[Math.floor((i + 0.5) * weight)];
            points.push(x, y, h, kind);
            appearance.push(facing, zone, sample ? weight * (1 + .55 * sample(x, y)) : weight);
        }
        // Fixed road lights and traffic share the existing road count.
        counts[Math.min(category, 2)] += count;
    }
    return { points: new Float32Array(points), appearance: new Float32Array(appearance), counts };
}
