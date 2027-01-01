// OpenMapTiles transportation lines -> a compact, antialiased 256² mask.
// A mask is an illustrative road highlight, not a map of actual lamps.
import { VectorTile } from "@mapbox/vector-tile";
import { regionalLights } from "./regional-light-points.ts";
import { activitySampler, facilityMask } from "./facility-lighting.ts";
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
    facilities?: {field?: Uint8Array; radiance?: boolean; address:import("./math").PageAddress; points:Parameters<typeof facilityMask>[2]}) {
    const mask = new Uint8Array(SIZE*SIZE);
    if (!buffer.byteLength) return { mask, features: 0, points: undefined, appearance: undefined, counts: undefined, activity: undefined, emission: undefined, facilities: undefined };
    const layers = new VectorTile(new Pbf(buffer)).layers;
    const local = facilities?.radiance ? new Uint8Array(SIZE*SIZE) : undefined;
    const sample = local && facilities?.field ? activitySampler(facilities.address,facilities.field) : undefined;
    const layer = layers.transportation;
    const junctions = local && facilities && facilities.address.z>=12 ? new Map<number,number>() : undefined;
    let features = 0;
    for (let i=0;layer && i<layer.length;i++) {
        const feature=layer.feature(i), value=roadStrength(feature.properties);
        const p=feature.properties;
        if (feature.type !== 2) continue;
        // Service roads are evidence of frontage, not additional arterial lights.
        const side = local && (p.class==="minor" || p.class==="service") &&
            p.lit!=="no" && p.lit!==false && p.brunnel!=="tunnel" && p.brunnel!=="bridge" &&
            p.surface!=="unpaved" && (!p.indoor || p.indoor==="no") && !(Number(p.layer)<0) && p.access!=="no";
        if (!value && !side) continue;
        const level=side ? (p.class==="service" ? 73 : 54) : value;
        if (value) features++;
        const scale=SIZE/layer.extent;
        for (const line of feature.loadGeometry()) {
            for (let j=1;j<line.length;j++)
                segment(side ? local : mask,line[j-1].x*scale,line[j-1].y*scale,line[j].x*scale,line[j].y*scale,level);
            // Only shared road nodes count. An overpass can cross a road without meeting it.
            if (!junctions || !local || Number(p.layer) || line.length<2) continue;
            for (let j=0;j<line.length;j++) {
                const {x,y}=line[j];
                if(x<0 || y<0 || x>layer.extent || y>layer.extent)continue;
                const key=x+y*(layer.extent+1);
                const degree=(junctions.get(key)||0)+(j===0 || j===line.length-1 ? 1 : 2);
                junctions.set(key,degree);
                if(degree>=3)segment(local,x*scale,y*scale,x*scale,y*scale,degree>=4?245:167);
            }
        }
    }
    return { mask, features,
        ...(tile ? regionalLights(layers, tile, sample, !!local && tile.z === 13) : {}),
        ...(facilities ? facilityMask(layers,facilities.address,facilities.points,new Date(),local,mask,sample) : {})
    };
}
