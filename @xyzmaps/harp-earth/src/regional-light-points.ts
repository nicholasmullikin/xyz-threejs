import type { VectorTileLayer } from "@mapbox/vector-tile";
import { regionalLanduse } from "./regional-landuse.ts";
// Use the same world lattice on both sides of a clipped road. Spacing is
// coarser than actual fixtures: one point can represent a group of lamps.
// Integer hashes keep decisions independent of feature order and line direction.
function noise(a: number, b: number) {
    let h = Math.imul(a, 1597334677) ^ Math.imul(b, 3812015801);
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
export function regionalLights(layers: Record<string, VectorTileLayer>, tile: import("./math").PageAddress) {
    const landuse = regionalLanduse(layers);
    const groups: number[][][] = [[], [], []];
    const n = 2 ** tile.z;
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - (2 * (tile.y + 0.5)) / n)));
    const tileMetres = (40075016.7 * Math.cos(latitude)) / n;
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
        const stepMetres = bridge ? 85 : minor ? 145 : 115;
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
                const lo = Math.floor(Math.min(start, start + delta) / spacing);
                const hi = Math.ceil(Math.max(start, start + delta) / spacing);
                for (let k = lo; k <= hi; k++) {
                    const nominal = (k * spacing - start) / delta;
                    const cross = useX
                        ? tile.y + a.y / f.extent + dy * nominal
                        : tile.x + a.x / f.extent + dx * nominal;
                    const band = Math.floor(cross / spacing);
                    const seed = noise(k, band);
                    // Nearby fixtures share a busier or quieter stretch. Keep bridges
                    // nearly periodic so the crossing still reads from altitude.
                    const street = noise(Math.floor(k / 5), Math.floor(band / 3));
                    if (
                        !bridge &&
                        p.lit !== "yes" &&
                        p.lit !== true &&
                        noise(k + 173, band) < (minor ? 0.18 : 0.06) + street * 0.17
                    )
                        continue;
                    const shifted = (k + (seed - 0.5) * (bridge ? 0.09 : 0.66)) * spacing;
                    const t = (shifted - start) / delta;
                    if (t >= 0 && t < 1)
                        add(
                            bridge ? 0 : 2,
                            a.x / f.extent + dx * t,
                            a.y / f.extent + dy * t,
                            bridge ? 15 : 7
                        );
                }
            }
        }
    }
    const buildings = layers.building;
    for (let i = 0; buildings && i < buildings.length; i++) {
        const f = buildings.feature(i);
        if (f.type !== 3 || f.properties.hide_3d || Number(f.properties.render_min_height) > 0) continue;
        // Pick ends of a long exterior wall. Bright industrial frontage and
        // larger buildings remain legible against the more regular road rows.
        for (const ring of f.loadGeometry()) {
            let best = 0,
                area = 0,
                a,
                b;
            for (let j = 1; j < ring.length; j++) {
                const u = ring[j - 1],
                    v = ring[j],
                    length = Math.hypot(v.x - u.x, v.y - u.y);
                area += u.x * v.y - v.x * u.y;
                if (length > best) {
                    best = length;
                    a = u;
                    b = v;
                }
            }
            // Outer rings wind clockwise in the tile's downward-y coordinates.
            if (!a || !b || area <= 0 || (best * tileMetres) / f.extent < 50) continue;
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
        counts = [],
        appearance: number[] = [];
    let remaining = groups.reduce((total, group) => total + group.length, 0);
    let slots = Math.min(1536, remaining);
    let classes = groups.filter(group => group.length).length;
    for (const group of groups) {
        if (!group.length) {
            counts.push(0);
            continue;
        }
        classes--;
        const count = Math.min(slots - classes, Math.max(1, Math.round(slots * group.length / remaining)));
        const weight = group.length / count;
        slots -= count;
        remaining -= group.length;
        for (let i = 0; i < count; i++) {
            const [x, y, h, kind, facing, zone] = group[Math.floor((i + 0.5) * weight)];
            points.push(x, y, h, kind);
            appearance.push(facing, zone, weight);
        }
        counts.push(count);
    }
    return { points: new Float32Array(points), appearance: new Float32Array(appearance), counts };
}
