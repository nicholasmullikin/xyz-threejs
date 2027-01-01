import type { VectorTileLayer } from "@mapbox/vector-tile";
import type { PageAddress } from "./math";
import { airfieldLight, detailKind } from "./facility-kind.ts";
import { segment, SIZE as size } from "./road-segment.ts";
import { lampNoise } from "./lamp-color.ts";
import { scanPolygon } from "./regional-landuse.ts";

type Place = [string, number, number, number, number, number[]?];
const isList: (value: unknown) => value is unknown[] = Array.isArray;
function validPlace(row:unknown):row is Place {
    if(!isList(row) || typeof row[0]!=="string" ||
        !row.slice(1,5).every(v=>typeof v==="number" && Number.isFinite(v) && Math.abs(v)<68000))return false;
    if(row.length===5)return true;
    const ring:unknown=row[5];
    return row.length===6 && row[0]==="greenhouse" && isList(ring) &&
        ring.length>=8 && ring.length<=1024 && ring.length%2===0 &&
        ring.every(v=>typeof v==="number" && Number.isSafeInteger(v) && Math.abs(v)<68000) &&
        ring[0]===ring.at(-2) && ring[1]===ring.at(-1);
}
const pages = new Map<string,Promise<Place[]>>();
let index: Promise<Set<string>> | undefined;
let indexRetryAfter = 0;
async function json(file: string): Promise<unknown[]> {
    const response = await fetch("resources/earth/facilities/"+file+".json",{signal:AbortSignal.timeout(4500)});
    if (!response.ok) throw Error("Facility page unavailable");
    const data:unknown = await response.json();
    if (!isList(data)) throw Error("Invalid facility page");
    return data;
}
// Optional OSM details are paged independently of the road tile cache.
export async function facilityPage(tile: PageAddress, radiance?: boolean) {
    if(tile.z<10 || performance.now()<indexRetryAfter)return {points:[]};
    const key=(tile.x>>(tile.z-8))+"-"+(tile.y>>(tile.z-8));
    try {
        index ??= json("index").then(list=>new Set(list.filter((k):k is string=>typeof k==="string")))
            .catch(error=>{
                indexRetryAfter=performance.now()+60000;
                index=undefined;
                throw error;
            });
        const available=await index;
        const cell=(tile.x>>(tile.z-9))+"-"+(tile.y>>(tile.z-9));
        const field=radiance && available.has("activity-"+cell) ? activityPage(cell) : undefined;
        if(!available.has(key))return {points:[], field:await field};
        let pending=pages.get(key);
        if(!pending){
            pending=json(key).then(list=>list.filter(validPlace));
            pages.set(key,pending);
            if(pages.size>8)pages.delete(pages.keys().next().value!);
        }
        return {points:await pending,field:await field};
    } catch {
        pages.delete(key);
        return {points:[]};
    }
}


// A z9 page includes a one-sample border from its neighbors for continuous filtering.
const side=512, stride=side+2;
const fields=new Map<string,Promise<Uint8Array | undefined>>();
function activityPage(key:string){
    const cached=fields.get(key);
    if(cached)return cached;
    const pending=(async()=>{
        const response=await fetch("resources/earth/facilities/activity-"+key+".png",{signal:AbortSignal.timeout(3000)});
        if(!response.ok)throw Error("Missing activity field");
        const image=await createImageBitmap(await response.blob(),{colorSpaceConversion:"none"});
        try {
            if(image.width!==stride || image.height!==stride)throw Error("Invalid activity field");
            const ctx=new OffscreenCanvas(stride,stride).getContext("2d")!;
            ctx.drawImage(image,0,0);
            const rgba=ctx.getImageData(0,0,stride,stride).data;
            const pixels=new Uint8Array(stride*stride);
            for(let i=0;i<pixels.length;i++)pixels[i]=rgba[i*4];
            return pixels;
        } finally { image.close(); }
    })().catch(()=>undefined);
    fields.set(key,pending);
    if(fields.size>8)fields.delete(fields.keys().next().value!);
    return pending;
}

export function activitySampler(tile:PageAddress,field:Uint8Array){
    const tiles=2**(tile.z-9), span=side/tiles;
    const x0=(tile.x%tiles)*span+.5, y0=(tile.y%tiles)*span+.5;
    return (x:number,y:number)=>{
        const u=x0+x*span,v=y0+y*span,i=Math.floor(u),j=Math.floor(v);
        const a=u-i,b=v-j,k=j*stride+i;
        const upper=field[k]*(1-a)+field[k+1]*a;
        const lower=field[k+stride]*(1-a)+field[k+stride+1]*a;
        return (upper*(1-b)+lower*b-128)/128;
    };
}

// Radius in metres, then warm, cool and evening-only emission.
const profiles: Record<string,number[]> = {
    dealer:[115,45,195,0], mall:[190,115,70,0], store:[94,56,32,0], casino:[196,180,84,32],
    cinema:[90,12,6,75], stadium:[154,9,9,214], university:[97,44,52,0], toll:[102,174,82,0],
    hotel:[85,98,14,0], landmark:[108,135,14,0], worship:[65,10,29,0], greenhouse:[70,178,0,0],
    venue:[120,2,0,176], fairground:[175,4,0,170], airGate:[96,63,122,0]
};

function noise(u:number,v:number){
    return Math.max(0,Math.min(1,1.5*lampNoise(u,v)-.25));
}

export function facilityMask(layers:Record<string,VectorTileLayer>, tile:PageAddress, points:Place[], date:Date,
    activity?: Uint8Array<ArrayBuffer>, roads?: Uint8Array, sample?:ReturnType<typeof activitySampler>) {
    const {x,y,z}=tile, n=2**z;
    const metres=40075016.7/n/size/Math.cosh(Math.PI*(1-2*(y+.5)/n));
    const out=new Uint8Array(size*size*3), lot=new Uint8Array(size*size);
    const roof=new Uint8Array(size*size);
    const zone=activity && new Uint8Array(size*size);
    const buildings=layers.building;
    for(let j=0;buildings && j<buildings.length;j++){
        const f=buildings.feature(j);
        if(f.type===3)scanPolygon(f,size,i=>{roof[i]=1;});
    }
    const month=date.getUTCMonth(), holiday=month===11 || (month===0 && date.getUTCDate()<7);
    let count=0;
    function add(i:number,r:number,b:number,a:number){
        out[3*i]=Math.min(255,out[3*i]+r);
        out[3*i+1]=Math.min(255,out[3*i+1]+b);
        out[3*i+2]=Math.min(255,out[3*i+2]+a);
    }
    for(const name of ["landuse","aeroway","landcover","transportation_name"]){
        // On detailed tiles the road mask and individual lights already cover named roads.
        if (activity && z === 13 && name === "transportation_name") continue;
        const layer=layers[name];
        for(let j=0;layer && j<layer.length;j++){
            const f=layer.feature(j), c=f.properties.class;
            const kind=detailKind(name,f.properties,f.type);
            if(f.properties.lit==="no" || f.properties.lit===false)continue;
            const runway=activity && name==="aeroway" && c==="runway" && f.type===2 &&
                airfieldLight(f.properties, layer.length);
            if(runway || kind==="whiteRoute" || kind==="amberRoute"){
                const scale=size/f.extent, white=runway || kind==="whiteRoute";
                const gain=runway?17:activity?(white?24:13):(white?63:34);
                for(const line of f.loadGeometry())for(let k=1;k<line.length;k++){
                    const p=line[k-1],q=line[k];
                    segment(out,p.x*scale,p.y*scale,q.x*scale,q.y*scale,gain,3,white?1:0);
                }
            }else if(f.type===3){
                // Resolve floodlights into gate fixtures as the terminal comes into view.
                const rgb=c==="apron"?(!activity || z<12?[55,140,0]:z===12?[18,39,0]:[2,4,0]):
                    c==="stadium"?[3,6,155]:
                    c==="retail"?[13,6,0]:kind==="university"?[7,9,0]:
                    kind==="sanctuary"?[35,70,0]:kind==="fairground"?[5,0,holiday?157:51]:
                    kind==="parkland" && holiday && z>=12?[0,0,105]:undefined;
                if(zone){
                    const base=c==="residential"?5:c==="retail"?56:c==="commercial"?39:
                        c==="industrial" || c==="railway"?25:c==="hospital"?47:
                        c==="school" || c==="college" || c==="university"?18:
                        c==="park" || c==="wood" || c==="forest" || c==="aerodrome"?255:0;
                    if(base)scanPolygon(f,size,i=>{zone[i]=Math.max(base,zone[i]);});
                }
                if(!rgb)continue;
                scanPolygon(f,size,i=>{
                    if(kind==="parkland"){
                        // A few temporary installations near urban park buildings.
                        if(!roof[i] || ((Math.imul((x*size+i%size)>>3,73856093)^Math.imul((y*size+Math.floor(i/size))>>3,19349663))&31)!==0)return;
                    }
                    const weight=(c==="retail" || kind==="university") && !roof[i] ? .08:1;
                    add(i,rgb[0]*weight,rgb[1]*weight,rgb[2]*weight);
                });
            }else continue;
            count++;
        }
    }

    // Tile-independent positions include the page halo, so pools cross cell boundaries.
    const span=2**(24-z), scale=size/span;
    for(const parking of [true,false])for(const [kind,u,v,w,h,ring] of points){
        if((kind==="lot")!==parking)continue;
        const cx=(u-x*span%65536)*scale, cy=(v-y*span%65536)*scale;
        if(!parking && !Object.hasOwn(profiles,kind))continue;
        const [radius,r,b,a]=parking?[77,0,0,0]:kind==="airGate" && activity && z===13?[47,8,15,0]:profiles[kind];
        const glass=kind==="greenhouse";
        const rx=Math.max(.85,glass?w*scale:radius/metres);
        const ry=Math.max(.85,glass?h*scale:radius/metres);
        if(cx+rx<0 || cx-rx>=size || cy+ry<0 || cy-ry>=size)continue;
        if(glass && ((Math.imul(u & 65535,1597334677)^Math.imul(v & 65535,3812015801)^Math.imul(month+1,2246822507))>>>0)/4294967296>.14)continue;
        if(!parking)count++;
        if(glass && ring){
            const path:{x:number;y:number}[]=[];
            for(let j=0;j<ring.length;j+=2)path.push({x:cx+ring[j]*scale,y:cy+ring[j+1]*scale});
            // Four coverage samples per texel preserve the roof outline at oblique angles.
            scanPolygon({extent:size,loadGeometry:()=>[path]},2*size,i=>{
                const row=Math.floor(i/(4*size)),col=Math.floor(i%(2*size)/2);
                add(row*size+col,r*.25,0,0);
            });
            continue;
        }
        const seasonal=kind==="venue" || kind==="fairground" ? holiday?1:.28 : 1;
        for(let j=Math.max(0,Math.floor(cy-ry));j<Math.min(size,cy+ry);j++)
            for(let k=Math.max(0,Math.floor(cx-rx));k<Math.min(size,cx+rx);k++){
                const i=j*size+k,dx=(k+.5-cx)/rx,dy=(j+.5-cy)/ry;
                const weight=Math.max(0,1-dx*dx-dy*dy)**2;
                if(parking){if(weight>.1)lot[i]=1;continue;}
                // Parking, entrances and roofs break up the pools at close range.
                const gain=weight*(glass?1:.32+.72*lot[i]+.57*roof[i]);
                add(i,r*gain,b*gain,a*gain*seasonal);
            }
    }
    const water=layers.water;
    for(let j=0;water && j<water.length;j++){
        const f=water.feature(j);
        if(f.type===3)scanPolygon(f,size,i=>{
            out.fill(0,i*3,i*3+3);
            if(zone)zone[i]=255;
        });
    }
    const step=2**(13-z);
    for(let i=0;i<size*size;i++){
        const lit=out[3*i] || out[3*i+1] || out[3*i+2];
        if(!activity && !lit)continue;
        // Rotate two world-space fields independently so lamp groups never share square cells.
        const u=(x*size+i%size+.5)*step,v=(y*size+Math.floor(i/size)+.5)*step;
        const lamp=noise((3*u+4*v)/8,(4*u-3*v)/8);
        const gain=.68+Math.min(1,2/step)*(2.2*lamp**3-.50);
        if(activity && zone && roads){
            // Weight road frontage and built parcels separately from the lamp mask.
            const col=i%size;
            const frontage=Math.max(col?roads[i-1]:0,col<size-1?roads[i+1]:0,roads[i-size]??0,roads[i+size]??0)/255;
            const parcel=noise((5*u-3*v)/64,(3*u+5*v)/64);
            const block=(zone[i]+roof[i]*24+activity[i]+frontage*32+lot[i]*25)*
                (.18+2.15*parcel**2)*(.18+gain);
            let light=block+roads[i]*(.27+.61*gain);
            if(sample){
                const contrast=sample((col+.5)/size,(Math.floor(i/size)+.5)/size);
                // Shift light into active parcels. Let the nearer street and facade emitters take over.
                const fill=Math.min(1,step/4)*Math.max(0,contrast);
                light=light*(1+.90*Math.min(0,contrast)) + fill*83*(.2+gain);
            }
            activity[i]=zone[i]===255 ? 0 : Math.min(255,light);
        }
        if(lit)for(let k=3*i;k<3*i+3;k++)out[k]=Math.min(255,out[k]*gain);
    }
    return {emission:out,facilities:count,activity};
}
