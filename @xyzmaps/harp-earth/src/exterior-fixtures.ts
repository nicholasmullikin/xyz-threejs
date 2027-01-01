import type Point from "@mapbox/point-geometry";
import type { VectorTileLayer } from "@mapbox/vector-tile";
import { airfieldLight } from "./facility-kind.ts";

function random(key: number) {
    let t = Math.imul(key ^ (key >>> 16), 0x7feb352d);
    t = Math.imul(t ^ (t >>> 15), 0x846ca68b);
    return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
}

// A single vector feature can contain thousands of separate houses. Use a
// quantized world position for occupancy, including across buffered tile edges.
export function propertyKey(x: number, y: number) {
    return Math.imul(Math.round(x * 32768), 2654435761) ^ Math.imul(Math.round(y * 32768), 1597334677);
}

// Building tiles retain aisles and small businesses missing in the regional layer.
// Each record holds local x, y and a fixture code. 0/1/2 mark an aisle,
// junction or forecourt, 3..363 vehicle headings. Curb lamps use 364 + 4*heading
// with the low two bits for primary, local, tertiary and secondary roads.
// Signals use 1804 + heading. Airfields use 2164..2166 and dense parking uses 2167.
export function siteLights(roads: VectorTileLayer | undefined, row: number, forecourts: [number, number][] = [],
    landuse?: (x:number, y:number) => number, column = 0, aeroway?: VectorTileLayer) {
    if (!roads?.length && !forecourts.length && !aeroway?.length) return;
    const width = 40075016.7 / 16384 / Math.cosh(Math.PI * (1 - (row + .5) / 8192));
    const side = Math.max(1, Math.round(width / 36));
    const block = Math.max(1, Math.round(width / 18));
    const seen = new Map<number, number>(), points: number[] = [];
    type Segment = { a: Point; b: Point; sign: number; major: boolean; left: number };
    const segments: Segment[] = [], curbs: number[] = [];
    const junctions = new Map<number, { degree: number; dx: number; dy: number; arms: number; major: boolean }>();
    const extent = roads?.extent ?? 4096;
    function approach({a,b,sign,major}: Segment, x: number, y: number, crossing = false) {
        if (x < 0 || y < 0 || x >= extent || y >= extent) return;
        const key = y * extent + x;
        const node = junctions.get(key) ?? { degree: 0, dx: 0, dy: 0, arms: 0, major: false };
        node.major ||= major;
        node.degree += crossing ? 3 : 1;
        junctions.set(key, node);
        // Select the longest incoming approach, breaking ties independently of feature order.
        for (let step = -1; step <= 1; step += 2) {
            const p = step < 0 ? a : b, dx = p.x - x, dy = p.y - y;
            if (Math.abs(dx)+Math.abs(dy)>1)
                node.arms |= 1 << (Math.round(Math.atan2(dy,dx)*4/Math.PI)&7);
            if (step === sign) continue;
            const delta = dx*dx + dy*dy - node.dx*node.dx - node.dy*node.dy;
            if (delta > 0 || (delta === 0 && (dx > node.dx || (dx === node.dx && dy > node.dy)))) {
                node.dx = dx;
                node.dy = dy;
            }
        }
    }
    function light(x: number, y: number, code: number) {
        if (x >= 0 && y >= 0 && x < 1 && y < 1)
            points.push(Math.floor(x * 65536), Math.floor(y * 65536), code);
    }
    function pole(x: number, y: number, code: number) {
        if (x < 0 || y < 0 || x >= 1 || y >= 1) return;
        const key = code>=364 ? side*side + Math.floor(x*block) + block*Math.floor(y*block) : Math.floor(x * side) + side * Math.floor(y * side);
        if (seen.has(key)) return;
        seen.set(key, code);
        light(x, y, code);
    }
    // Anchor slots to the major axis of the road, independent of how the tile split the line.
    function curb(a: Point, b: Point, code: number, lit: boolean) {
        if (!landuse) return;
        const minor = code === 365;
        const dx = b.x-a.x, dy = b.y-a.y;
        const useX = Math.abs(dx) >= Math.abs(dy);
        const start = useX ? a.x : a.y, delta = useX ? dx : dy;
        const step = extent / Math.max(1, Math.round(width / (minor ? 32 : 18)));
        const scale = 1 / (width*Math.hypot(dx,dy));
        const heading = Math.round(Math.atan2(-dy,dx) * 180 / Math.PI);
        const lo = Math.floor(Math.min(start,start+delta)/step), hi = Math.max(start,start+delta)/step;
        for (let k = lo; k < hi; k++) {
            const mid = ((k+.5)*step-start)/delta;
            const key = propertyKey(column+(a.x+mid*dx)/extent,row+(a.y+mid*dy)/extent);
            const t = ((k+.28+.44*random(key))*step-start)/delta;
            if (delta > 0 ? t<0 || t>=1 : t<=0 || t>1) continue;
            const sign = (random(key+7)>.5 ? 1 : -1)*Math.sign(delta);
            const u = (a.x+t*dx)/extent, v = (a.y+t*dy)/extent;
            const offset = sign*(minor ? 4 : 6.3)*scale;
            const x = u-dy*offset, y = v+dx*offset;
            if (!lit) {
                const zone = landuse(x,y);
                if (zone === 4 || random(key+29) < (minor ? .17 : .06)) continue;
                // Urban land-use polygons often end on either side of a wide arterial.
                if (!zone) {
                    if (minor) continue;
                    const built = (z: number) => z > 0 && z !== 4;
                    const across = 42*scale;
                    if (!built(landuse(u-dy*across,v+dx*across)) && !built(landuse(u+dy*across,v-dx*across))) continue;
                }
            }
            const angle = (heading + (sign > 0 ? 360 : 180)) % 360;
            curbs.push(x, y, code + 4*angle);
        }
    }
    for (const [x, y] of forecourts) pole(x, y, 2);
    for (let i = 0; roads && i < roads.length; i++) {
        const road = roads.feature(i), p = road.properties;
        if (road.type !== 2 || p.brunnel === "tunnel" || p.brunnel === "bridge" ||
            (p.indoor && p.indoor !== "no") || p.lit === "no" || p.lit === false || Number(p.layer) < 0 || p.access === "no") continue;
        if (p.service !== "parking_aisle") {
            const minor = p.class === "minor";
            if (!minor && p.class !== "primary" && p.class !== "secondary" && p.class !== "tertiary") continue;
            if (Number(p.layer) > 0 || p.surface === "unpaved") continue;
            const sign = p.oneway === "yes" ? 1 : Number(p.oneway);
            for (const line of road.loadGeometry()) for (let j = 1; j < line.length; j++) {
                const a = line[j-1], b = line[j];
                if (a.x === b.x && a.y === b.y) continue;
                curb(a, b, minor ? 365 : p.class === "tertiary" ? 366 : p.class === "secondary" ? 367 : 364, p.lit === "yes" || p.lit === true);
                if (minor) continue;
                const segment = { a, b, sign, major: p.class !== "tertiary", left: Math.min(a.x,b.x) };
                segments.push(segment);
                approach(segment, a.x, a.y);
                approach(segment, b.x, b.y);
            }
            continue;
        }
        if (p.parking === "underground" || p.parking === "multi-storey") continue;
        for (const line of road.loadGeometry()) for (let j = 1; j < line.length; j++) {
            const a = line[j-1], b = line[j];
            const steps = Math.ceil(Math.hypot(b.x-a.x, b.y-a.y) * side / road.extent);
            for (let k = 0; k < steps; k++) {
                const t = (k+.5) / steps;
                pole((a.x + t * (b.x-a.x)) / road.extent, (a.y + t * (b.y-a.y)) / road.extent, 0);
            }
        }
    }
    // Recognize banks of parking aisles before adding junctions and roadside poles.
    for (let i = 0; i < points.length; i += 3) {
        if (points[i + 2] !== 0) continue;
        const x = Math.floor((points[i] + .5) * side / 65536);
        const y = Math.floor((points[i + 1] + .5) * side / 65536);
        let occupied = 0;
        for (let u = Math.max(0, x-1); u <= Math.min(side-1, x+1); ++u)
            for (let v = y-1; v <= y+1; ++v)
                if (seen.get(v*side+u) === 0) occupied++;
        if (occupied >= 6) points[i + 2] = 2167;
    }
    // Vector tile simplification can remove a shared vertex on a straight road.
    // Sweep the segment bounds, testing only overlapping, at-grade approaches.
    segments.sort((a,b) => a.left - b.left);
    for (let i = 0; i < segments.length; i++) {
        const {a,b} = segments[i], dx = b.x - a.x, dy = b.y - a.y;
        const right = Math.max(a.x,b.x), top = Math.min(a.y,b.y), bottom = Math.max(a.y,b.y);
        for (let j = i+1; j < segments.length && segments[j].left <= right; j++) {
            const {a:c,b:d} = segments[j];
            if (Math.max(c.y,d.y) < top || Math.min(c.y,d.y) > bottom) continue;
            const ex = d.x - c.x, ey = d.y - c.y, det = dx*ey - dy*ex;
            if (!det) continue;
            const t = ((c.x-a.x)*ey - (c.y-a.y)*ex)/det;
            const u = ((c.x-a.x)*dy - (c.y-a.y)*dx)/det;
            if (t < 0 || t > 1 || u < 0 || u > 1 || ((t === 0 || t === 1) && (u === 0 || u === 1))) continue;
            const x = Math.round(a.x + t*dx), y = Math.round(a.y + t*dy);
            approach(segments[i], x, y, true);
            approach(segments[j], x, y, true);
        }
    }
    // A divided road can contribute four nodes to one crossing. Start only one queue.
    const crossings = [...junctions].filter(([,node]) => node.degree >= 3).sort(([a],[b]) => a-b);
    const occupied: number[] = [];
    const gap = 23 * extent / width;
    next: for (const [key, node] of crossings) {
        const u = key % extent, v = Math.floor(key / extent);
        for (let i = occupied.length - 1; i >= 0; i--) {
            const a = u - occupied[i] % extent, b = v - Math.floor(occupied[i] / extent);
            if (b >= gap) break;
            if (a*a+b*b < gap*gap) {
                const saved = junctions.get(occupied[i])!;
                saved.arms |= node.arms;
                saved.major ||= node.major;
                continue next;
            }
        }
        occupied.push(key);
    }
    for (const key of occupied) {
        const {dx,dy,arms,major} = junctions.get(key)!;
        const x = (key % extent)/extent, y = Math.floor(key/extent)/extent;
        pole(x, y, 1);
        const span = Math.hypot(dx, dy), length = span * width / extent;
        const cars = Math.round(6 * random(key + row) ** 1.55);
        const heading = 183 + Math.round(Math.atan2(dy, -dx) * 180 / Math.PI);
        // Two nearly perpendicular through streets with at least one arterial.
        const through = arms & (arms >> 4);
        if (major && (through & (through >> 2)) && length > 0) {
            for (const side of [-1,1]) {
                const k = side / (span*width);
                light(x-k*(10*dx+6*dy), y+k*(6*dx-10*dy), 1804+(heading-183+(side>0?360:180))%360);
            }
        }
        let metres = 9 + 3*random(key + 8);
        for (let j = 0; j < cars; j++) {
            if (j) metres += 5.6 + 3.8*random(key + j);
            if (metres >= length) break;
            light(x + dx * metres / (width * span), y + dy * metres / (width * span), heading);
        }
    }
    // Anchor pairs to a world grid so clipping or reversing a line cannot shift them.
    if (aeroway) {
        const markers = new Set<number>();
        const steps = Math.max(1, Math.round(width / 43));
        const marker = (x: number, y: number, code: number) => {
            const key = code * 65536 + Math.floor(x * 256) + 256 * Math.floor(y * 256);
            if (x < 0 || y < 0 || x >= 1 || y >= 1 || markers.has(key)) return;
            markers.add(key);
            light(x, y, code);
        };
        for (let i = 0; i < aeroway.length; i++) {
            const f = aeroway.feature(i), p = f.properties, kind = p.class;
            if (!airfieldLight(p, aeroway.length)) continue;
            const runway = kind === "runway";
            if (kind === "gate" && f.type === 1) {
                const q = f.loadGeometry()[0]?.[0];
                if (q) marker(q.x / f.extent, q.y / f.extent, 2166);
                continue;
            }
            if (f.type !== 2 || (!runway && kind !== "taxiway")) continue;
            for (const line of f.loadGeometry()) for (let j = 1; j < line.length; j++) {
                const a = line[j-1], b = line[j], dx = b.x-a.x, dy = b.y-a.y;
                const horizontal = Math.abs(dx) >= Math.abs(dy);
                const delta = horizontal ? dx : dy;
                if (!delta) continue;
                const start = horizontal ? a.x : a.y, step = f.extent / steps;
                const offset = 23 / (width * Math.hypot(dx, dy));
                const lo = Math.max(-1, Math.min(start, start+delta) / step);
                const hi = Math.min(steps+1, Math.max(start, start+delta) / step);
                for (let k = Math.ceil(lo-.5); k+.5 < hi; k++) {
                    const t = ((k+.5)*step-start) / delta;
                    const u = (a.x+t*dx) / f.extent, v = (a.y+t*dy) / f.extent;
                    if (!runway) marker(u, v, 2165);
                    else {
                        marker(u+dy*offset, v-dx*offset, 2164);
                        marker(u-dy*offset, v+dx*offset, 2164);
                    }
                }
            }
        }
    }
    // Preserve higher-confidence sites and queues when a tile reaches its draw limit.
    const slots = 1536 - points.length/3;
    if (slots > 0) {
        const stride = Math.max(1, curbs.length / (3*slots));
        for (let j=0; j<slots && (j+.5)*stride<curbs.length/3; j++) {
            const i = 3*Math.floor((j+.5)*stride);
            pole(curbs[i],curbs[i+1],curbs[i+2]);
        }
    }
    if (points.length) return new Uint16Array(points);
}

// Four words per fixture. Index an existing wall so the light inherits its
// foundation, including later DEM refinements, with no extra elevation queries.
export function wallFixtures(
    out: number[], first: number, a: Pick<Point, "x" | "y">, b: Pick<Point, "x" | "y">,
    extent: number, property: number, zone: number, along: number, width: number, height: number, doors?: number[]
) {
    if (width < 4 || height < 2.4) return;
    const site = zone === 2 || zone === 3 || zone === 5 || zone === 6;
    const large = width > 22 || height > 9;
    const count = Math.min(16, Math.max(1, Math.round(width / (site ? 10 : 15))));
    const occupancy = random(property + 73);
    const frequency = (site ? .81 : large ? .39 : .32) * Math.min(1, width / 8) * (.065 + 2.83 * occupancy ** 2);
    const key = Math.imul(property, 1597334677) ^ (Math.round(along * 10) * 7381) ^ (Math.round(width * 10) * 943);
    if (doors) {
        const slots = Math.max(1,Math.round(width / 3));
        const occupied = new Set<number>();
        for (const door of doors) {
            const slot = Math.floor(door * slots);
            const key2 = key ^ Math.imul(slot + 12, 0x85ebca6b);
            if (random(key2 + 5) < .22) continue;
            const color = Math.round((.18+.81*random(key2+3))*255) * 256;
            for (let k = Math.max(0, slot-1); k <= Math.min(slots-1, slot+1); k++) {
                if (occupied.has(k)) continue;
                occupied.add(k);
                const t = (k+.5)/slots;
                const x = a.x+t*(b.x-a.x), y = a.y+t*(b.y-a.y);
                if (x < 0 || y < 0 || x >= extent || y >= extent) continue;
                const mount = Math.min(height*.89, 3.1+random(key2+9));
                out.push(first, Math.round(t * 65535), Math.round(mount * 10) * 256 + 255,
                    color + Math.round(random(key2+k+23)*255));
            }
        }
    }
    for (let j = 0; j < count; j++) {
        const seed = key ^ Math.imul(j + 23, 0x85ebca6b);
        const intensity = random(seed + 7);
        if (intensity >= frequency) continue;
        const t = (j + .5 + (site ? .21 : .64) * (random(seed + 3) - .5)) / count;
        const x = a.x + t * (b.x - a.x), y = a.y + t * (b.y - a.y);
        if (x < 0 || x >= extent || y < 0 || y >= extent) continue;
        const mount = Math.min(height * .85, large ? 3.2 + 1.8 * random(seed + 5) : 2 + 1.1 * random(seed + 5));
        const power = zone === 6 ? 1.2 + 2.76 * random(seed + 43) :
            (.26 + 2.24 * random(seed + 43) ** 2.5) * (site ? 1.55 : large ? 1.18 : 1);
        const tint = zone === 6 ? .48 + .47 * random(seed + 13) :
            site ? .12 + .59 * random(property) + .24 * random(seed + 13) : random(seed + 13);
        out.push(first, Math.round(t * 65535), Math.round(mount * 10) * 256 + Math.round(power * 64),
            Math.round(tint * 255) * 256 + Math.round(random(seed + 29) * 255));
    }
}
