import { rasterRoads } from "./road-raster.ts";
self.onmessage = event => {
    const { id, buffer, tile } = event.data;
    try {
        const result = rasterRoads(buffer, tile);
        const transfer = [result.mask.buffer];
        if ("points" in result && result.points) transfer.push(result.points.buffer, result.appearance!.buffer);
        postMessage({ id, ...result }, transfer);
    } catch (error) {
        postMessage({ id, error: String(error instanceof Error ? error.message : error) });
    }
};
