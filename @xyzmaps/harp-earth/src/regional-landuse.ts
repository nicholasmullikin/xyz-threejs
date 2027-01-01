// A small classification grid shared by all point candidates in the worker.
// Scan all rings together so interior courtyards and holes keep their prior class.
const SIZE = 96;
const classes: Record<string, number> = {
    residential: 1,
    commercial: 2,
    retail: 2,
    industrial: 3,
    park: 4,
    forest: 4,
    wood: 4
};
const active = new Set(["restaurant", "fast_food", "cafe", "bar", "pub", "bank", "convenience", "pharmacy", "grocery", "shop", "car_parts", "food_court", "bakery", "ice_cream"]);
export type Venue = { x: number; y: number; hotel: boolean };
export function regionalLanduse(layers: Record<string, import("@mapbox/vector-tile").VectorTileLayer>, forecourts?: [number, number][], venues?: Venue[], shops?: [number,number][][]) {
    const grid = new Uint8Array(SIZE * SIZE);
    for (const layer of [layers.landcover, layers.landuse]) {
        for (let i = 0; layer && i < layer.length; i++) {
            const feature = layer.feature(i);
            const kind = String(feature.properties.class);
            const value = forecourts && (kind === "school" || kind === "university" || kind === "college")
                ? 5 : classes[kind];
            if (!value || feature.type !== 3) continue;
            scanPolygon(feature, SIZE, index => { grid[index] = Math.max(value, grid[index]); });
        }
    }
    // Small forecourts are often classified as residential with the rest of the block.
    const poi = layers.poi;
    if (forecourts && poi) for (let i = 0; i < poi.length; i++) {
        const f = poi.feature(i), p = f.properties;
        if (f.type !== 1 || (p.indoor && p.indoor !== "no") || p.lit === "no" || p.lit === false ||
            Number(p.layer) < 0 || p.parking === "underground" || p.access === "no") continue;
        const hotel=p.subclass==="hotel";
        if (venues && (hotel || p.class==="theatre" || p.class==="cinema" ||
            p.subclass==="nightclub" || p.subclass==="casino" || p.subclass==="attraction")) {
            const at=f.loadGeometry()[0]?.[0];
            if (at) venues.push({x:at.x/f.extent,y:at.y/f.extent,hotel});
            continue;
        }
        // OpenMapTiles groups individual EV chargers with filling stations.
        const pole = (p.class === "fuel" && p.subclass !== "charging_station") || p.class === "parking";
        const shop = shops && ((pole && p.class === "fuel") || active.has(String(p.class)) || active.has(String(p.subclass)));
        const pad = p.class === "fast_food" || p.subclass === "convenience" || p.subclass === "supermarket";
        if (!pole && !pad && !shop) continue;
        const at = f.loadGeometry()[0]?.[0];
        if (!at) continue;
        if (shop) {
            const u = at.x / f.extent, v = at.y / f.extent;
            if (u >= 0 && v >= 0 && u < 1 && v < 1) (shops[Math.floor(v * shops.length)] ??= []).push([u,v]);
        }
        if (pole) forecourts.push([at.x / f.extent, at.y / f.extent]);
        if ((!pad && !pole) || p.class === "parking") continue;
        const u = Math.floor(at.x * SIZE / f.extent), v = Math.floor(at.y * SIZE / f.extent);
        for (let y = Math.max(0, v - 1); y <= Math.min(SIZE - 1, v + 1); y++)
            for (let x = Math.max(0, u - 1); x <= Math.min(SIZE - 1, u + 1); x++)
                grid[y * SIZE + x] = 6;
    }
    return (x: number, y: number) =>
        grid[
            Math.min(SIZE - 1, Math.max(0, Math.floor(y * SIZE))) * SIZE +
                Math.min(SIZE - 1, Math.max(0, Math.floor(x * SIZE)))
        ];
}

export function scanPolygon(feature: { extent: number; loadGeometry(): { x: number; y: number }[][] }, size: number, visit: (index: number) => void) {
    const rows: number[][] = [];
    for (const ring of feature.loadGeometry()) {
        for (let k = 1; k < ring.length; k++) {
            const x = (ring[k - 1].x * size) / feature.extent,
                y = (ring[k - 1].y * size) / feature.extent;
            const dx = (ring[k].x * size) / feature.extent - x,
                dy = (ring[k].y * size) / feature.extent - y;
            const start = Math.max(0, Math.ceil(Math.min(y, y + dy) - 0.5));
            const end = Math.min(size, Math.ceil(Math.max(y, y + dy) - 0.5));
            for (let j = start; j < end; j++)
                (rows[j] ??= []).push(x + ((j + 0.5 - y) * dx) / dy);
        }
    }
    rows.forEach((xs, j) => {
        xs.sort((a: number, b: number) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const left = Math.max(0, Math.ceil(xs[k] - 0.5)),
                right = Math.min(size, Math.ceil(xs[k + 1] - 0.5));
            for (let x = left; x < right; x++)
                visit(j * size + x);
        }
    });
}
