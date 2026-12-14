import { rasterRoads } from "./road-raster.mjs";
self.onmessage = event => {
    const { id, buffer, tile } = event.data;
    try {
        const result = rasterRoads(buffer, tile);
        const transfer = [result.mask.buffer];
        if (result.points) transfer.push(result.points.buffer, result.appearance.buffer);
        self.postMessage({ id, ...result }, transfer);
    } catch (error) {
        self.postMessage({ id, error: String(error?.message || error) });
    }
};
