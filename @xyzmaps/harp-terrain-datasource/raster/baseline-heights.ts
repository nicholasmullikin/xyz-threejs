import { rasterError } from "./terrain-raster-error";

// NOAA ETOPO regional pages encode square-root height in gray and water/sign
// in alpha. Decode once per region per worker; adjacent tile requests share it.
interface ReliefPage {
    page: string;
    raster: Blob | ArrayBuffer;
    size: number;
    scale: number;
    x: number;
    y: number;
}

const pages = new Map<string, Promise<Int16Array>>();
const meters = Int16Array.from({ length: 256 }, (_, i) => Math.round(9000 * (i / 255) ** 2));

async function unpack(page: ReliefPage) {
    const blob = page.raster instanceof Blob ? page.raster : new Blob([page.raster], { type: "image/webp" });
    const bitmap = await createImageBitmap(blob, {
        colorSpaceConversion: "none",
        premultiplyAlpha: "none"
    }).catch(error => { throw rasterError(error); });
    const width = page.size + 2;
    const canvas = new OffscreenCanvas(width, width);
    try {
        if (bitmap.width !== width || bitmap.height !== width)
            throw rasterError("Invalid bundled elevation dimensions");
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw Error("Elevation canvas unavailable");
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(0, 0, width, width).data;
        const heights = new Int16Array(width * width);
        for (let i = 0, j = 0; i < heights.length; i++, j += 4) {
            const a = pixels[j + 3];
            heights[i] = a === 0 ? 0 : a === 255 ? meters[pixels[j]] : -meters[pixels[j]];
        }
        return heights;
    } finally {
        bitmap.close();
        canvas.width = canvas.height = 1;
    }
}

export function baselinePage(page: ReliefPage) {
    let loading = pages.get(page.page);
    if (!loading)
        loading = unpack(page).catch(error => {
            pages.delete(page.page);
            throw error;
        });
    pages.delete(page.page);
    pages.set(page.page, loading);
    if (pages.size > 3) pages.delete(pages.keys().next().value!);
    return loading;
}


// Monotone Hermite interpolation rounds coarse DEM ridges without inventing
// peaks or undershooting sea level. At page boundaries both pages have only
// the same two samples in common, so interpolate those intervals linearly.
function slope(a: number, b: number) {
    return a * b > 0 ? 2 * a * b / (a + b) : 0;
}

function sample(row: Int16Array | Float32Array, start: number, stride: number, position: number,
                limit: number, smooth: boolean) {
    const i = Math.floor(position), t = position - i;
    const k = start + i * stride;
    const a = row[k], b = row[k + stride];
    const d = b - a;
    if (!smooth || !d || !t || i === 0 || i === limit) return a + d * t;
    const left = slope(a - row[k - stride], d);
    const right = slope(d, row[k + 2 * stride] - b);
    return a + t * (left + t * (3 * d - 2 * left - right + t * (left + right - 2 * d)));
}

export async function baselineHeights(page: ReliefPage, vertexGrid = false) {
    return sampleRelief(await baselinePage(page), page, vertexGrid);
}

export function sampleRelief(source: Int16Array, page: Pick<ReliefPage, "size" | "scale" | "x" | "y">,
                             vertexGrid: boolean) {
    const span = page.size / page.scale;
    // Include shared edges for the adaptive mesh. Four intervals per source
    // cell retain the native pixel centres and sample the slopes on both sides.
    const intervals = Math.max(8, Math.min(128, Math.ceil(vertexGrid ? 4 * span : span)));
    const width = vertexGrid ? intervals + 1 : intervals;
    const offset = vertexGrid ? 0 : 0.5;
    const smooth = vertexGrid && span <= 64;
    const x0 = 0.5 + page.x * span, y0 = 0.5 + page.y * span;
    const stride = page.size + 2;
    // Only unpack the rows used by this tile and its slope samples.
    const first = Math.max(0, Math.floor(y0) - 1);
    const last = Math.min(stride - 1, Math.floor(y0 + span) + 2);
    const rows = new Float32Array((last - first + 1) * width);
    for (let y = first; y <= last; y++) {
        for (let x = 0; x < width; x++) {
            const sx = x0 + (x + offset) * span / intervals;
            rows[(y - first) * width + x] = sample(source, y * stride, 1, sx, page.size, smooth);
        }
    }
    const heights = new Float32Array(width ** 2);
    let minHeight = Infinity, maxHeight = -Infinity;
    for (let y = 0; y < width; y++) {
        const sy = y0 + (y + offset) * span / intervals;
        for (let x = 0; x < width; x++) {
            const h = sample(rows, x - first * width, width, sy, page.size, smooth);
            heights[y * width + x] = h;
            minHeight = Math.min(minHeight, h);
            maxHeight = Math.max(maxHeight, h);
        }
    }
    return { width, heights, minHeight, maxHeight };
}
