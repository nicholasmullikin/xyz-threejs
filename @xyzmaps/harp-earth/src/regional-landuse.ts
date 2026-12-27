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
export function regionalLanduse(layers: Record<string, import("@mapbox/vector-tile").VectorTileLayer>) {
    const grid = new Uint8Array(SIZE * SIZE);
    for (const layer of [layers.landcover, layers.landuse]) {
        for (let i = 0; layer && i < layer.length; i++) {
            const feature = layer.feature(i);
            const value = classes[String(feature.properties.class)];
            if (!value || feature.type !== 3) continue;
            scanPolygon(feature, SIZE, index => { grid[index] = Math.max(value, grid[index]); });
        }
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
