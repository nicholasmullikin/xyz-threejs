// OpenMapTiles transportation lines -> a compact, antialiased 256² mask.
// A mask is an illustrative road highlight, not a map of actual lamps.
import { VectorTile } from "@mapbox/vector-tile";
import { regionalLights } from "./regional-light-points.ts";
import { facilityMask } from "./facility-lighting.ts";
import Pbf from "pbf";
import { segment, SIZE } from "./road-segment.ts";
const strengths: Record<string, number> = { motorway: 255, trunk: 245, primary: 225, secondary: 205, tertiary: 180 };
export function roadStrength(properties: Record<string, string | number | boolean>) {
    const strength = strengths[String(properties.class)] || 0;
    if (!strength || properties.brunnel === "tunnel" || properties.brunnel === "bridge" ||
        properties.surface === "unpaved" || properties.indoor || properties.lit === "no" ||
        properties.lit === false) return 0;
    return properties.lit === "yes" || properties.lit === true ? strength : Math.round(strength * .85);
}
export function rasterRoads(buffer: ArrayBuffer | Uint8Array, tile?: import("./math").PageAddress,
    facilities?: {radiance?: boolean; address:import("./math").PageAddress; points:Parameters<typeof facilityMask>[2]}) {
    const mask = new Uint8Array(SIZE*SIZE);
    if (!buffer.byteLength) return { mask, features: 0, points: undefined, appearance: undefined, counts: undefined, activity: undefined, emission: undefined, facilities: undefined };
    const layers = new VectorTile(new Pbf(buffer)).layers;
    const local = facilities?.radiance ? new Uint8Array(SIZE*SIZE) : undefined;
    const layer = layers.transportation;
    let features = 0;
    for (let i=0;layer && i<layer.length;i++) {
        const feature=layer.feature(i), value=roadStrength(feature.properties);
        const p=feature.properties;
        if (feature.type !== 2) continue;
        const minor = local && p.class==="minor" && p.lit!=="no" && p.lit!==false &&
            p.brunnel!=="tunnel" && p.surface!=="unpaved" && !p.indoor;
        if (!value && !minor) continue;
        if (value) features++;
        const scale=SIZE/layer.extent;
        for (const line of feature.loadGeometry())
            for (let j=1;j<line.length;j++)
                segment(minor ? local : mask,line[j-1].x*scale,line[j-1].y*scale,line[j].x*scale,line[j].y*scale,minor ? 45 : value);
    }
    return { mask, features,
        ...(tile ? regionalLights(layers, tile) : {}),
        ...(facilities ? facilityMask(layers,facilities.address,facilities.points,new Date(),local,mask) : {})
    };
}
