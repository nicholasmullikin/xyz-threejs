import { rasterRoads } from "./road-raster.ts";
export interface RoadRequest { id: number; buffer: ArrayBuffer; tile?: import("./math").PageAddress }
export type RoadResult = ReturnType<typeof rasterRoads>;
export type RoadResponse = ({ id: number; error?: never } & RoadResult) | { id: number; error: string };
self.onmessage = (event: MessageEvent<RoadRequest>) => {
    const { id, buffer, tile } = event.data;
    try {
        const result = rasterRoads(buffer, tile);
        const transfer = [result.mask.buffer];
        if ("points" in result && result.points) transfer.push(result.points.buffer, result.appearance!.buffer);
        postMessage({ id, ...result } satisfies RoadResponse, transfer);
    } catch (error) {
        postMessage({ id, error: String(error instanceof Error ? error.message : error) } satisfies RoadResponse);
    }
};
