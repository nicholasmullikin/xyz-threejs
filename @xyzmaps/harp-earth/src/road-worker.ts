import { facilityPage } from "./facility-lighting.ts";
import { rasterRoads } from "./road-raster.ts";
export interface RoadRequest { id: number; buffer: ArrayBuffer; radiance?: boolean; facilityTile?: import("./math").PageAddress; tile?: import("./math").PageAddress }
export type RoadResult = ReturnType<typeof rasterRoads>;
export type RoadResponse = ({ id: number; error?: never } & RoadResult) | { id: number; error: string };
self.onmessage = async (event: MessageEvent<RoadRequest>) => {
    const { id, buffer, tile, facilityTile } = event.data;
    try {
        const result = rasterRoads(buffer, tile, facilityTile ?
            {address:facilityTile,...await facilityPage(facilityTile,event.data.radiance),radiance:event.data.radiance} : undefined);
        const transfer = [result.mask.buffer];
        if(result.activity) transfer.push(result.activity.buffer);
        if(result.emission) transfer.push(result.emission.buffer);
        if ("points" in result && result.points) transfer.push(result.points.buffer, result.appearance!.buffer);
        postMessage({ id, ...result } satisfies RoadResponse, transfer);
    } catch (error) {
        postMessage({ id, error: String(error instanceof Error ? error.message : error) } satisfies RoadResponse);
    }
};
