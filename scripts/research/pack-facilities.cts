// Optional, location-indexed OSM detail for views where the road tiles omit businesses.
// No image pixels, camera metadata or manually matched sites are read here.
const fs:typeof import("node:fs")=require("node:fs")
const {VectorTile}:typeof import("@mapbox/vector-tile")=require("@mapbox/vector-tile")
const {default:Pbf}:typeof import("pbf")=require("pbf")
const {detailKind}:typeof import("../../@xyzmaps/harp-earth/src/facility-kind")=require("../../@xyzmaps/harp-earth/src/facility-kind.ts")
const [cache,out]=process.argv.slice(2)
const groups=new Map<string,Set<string>>()
function add(kind:string,x:number,y:number,w=0,h=0,outline?:number[]){
    // A Zoom 8 page spans about 120 km. Quantize to ~2 metres, with a halo at page boundaries.
    const u=Math.round(x*16777216),v=Math.round(y*16777216)
    for(let i=(u-240-w)>>16;i<=(u+240+w)>>16;i++)for(let j=(v-240-h)>>16;j<=(v+240+h)>>16;j++){
        const k=i+"-"+j
        if(!groups.has(k))groups.set(k,new Set())
        groups.get(k)!.add(JSON.stringify([kind,u-i*65536,v-j*65536,w,h,...(outline?[outline]:[])]))
    }
}
for(const file of fs.readdirSync(cache).sort()){
    const m=/^(\d+)-(\d+)\.pbf$/.exec(file)
    if(!m)continue
    const layer=new VectorTile(new Pbf(fs.readFileSync(cache+"/"+file))).layers.poi
    for(let i=0;layer && i<layer.length;i++){
        const f=layer.feature(i),kind=detailKind("poi",f.properties,f.type)
        if(!kind)continue
        const point=f.loadGeometry()[0][0]
        if(point.x<0||point.y<0||point.x>=f.extent||point.y>=f.extent)continue
        add(kind,(+m[1]+point.x/f.extent)/16384,(+m[2]+point.y/f.extent)/16384)
    }
}
const {features}:{features:[string,number,number[][]][]}=JSON.parse(fs.readFileSync(cache+"/extra.json","utf8"))
for(const [kind,,ring] of features){
    if(kind==="nursery")continue
    const xs=ring.map(([lon])=>.5+lon/360),ys=ring.map(([,lat])=>.5-Math.asinh(Math.tan(lat*Math.PI/180))/(2*Math.PI))
    const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys)
    if(kind==="greenhouse"){
        const x=(l+r)/2,y=(t+b)/2
        const outline=xs.flatMap((lon,i)=>[Math.round((lon-x)*16777216),Math.round((ys[i]-y)*16777216)])
        if(outline.length<8 || outline[0]!==outline.at(-2) || outline[1]!==outline.at(-1))continue
        add(kind,x,y,Math.ceil((r-l)*8388608),Math.ceil((b-t)*8388608),outline)
    }else add(kind,(l+r)/2,(t+b)/2,Math.min(512,Math.round((r-l)*8388608)),Math.min(512,Math.round((b-t)*8388608)))
}
if(!groups.size)throw Error("No facility inputs")
fs.mkdirSync(out,{recursive:true})
for(const [key,rows] of groups)fs.writeFileSync(out+"/"+key+".json","["+[...rows].join(",")+"]")
fs.writeFileSync(out+"/index.json",JSON.stringify([...groups.keys()]))
console.log(groups.size,"pages",Array.from(groups.values()).reduce((n,s)=>n+s.size,0),"samples")
