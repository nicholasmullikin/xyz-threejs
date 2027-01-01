import type { RoadRequest, RoadResponse, RoadResult } from "./road-worker";
import type { GeoCoordinates } from "@xyzmaps/harp-geoutils";
import type { Sky, Environment } from "./render-types";
import * as workerUrlModule from "./worker-url.ts";
import * as nightViewModule from "./night-view.ts";
import * as regionalLightMeshModule from "./regional-light-mesh.ts";
// Optional, illustrative night-road masks. No work or fetch occurs while off,
// in daylight, outside the close regional view, or in a hidden document.
const SIZE = 256, GRID = 3, CACHE_LIMIT = 20, META_URL = "https://tiles.openfreemap.org/planet";
function mercator(latitude: number, longitude: number, z: number) {
    const n = 2 ** z, lat = Math.max(-85.05112878, Math.min(85.05112878, latitude)) * Math.PI / 180;
    return { x: Math.floor((((longitude + 180) / 360) % 1 + 1) % 1 * n),
        y: Math.max(0, Math.min(n-1, Math.floor((1-Math.asinh(Math.tan(lat))/Math.PI)*.5*n))) };
}
function targetIsDark(target: GeoCoordinates, sun: import("three").Vector3) {
    const lat=target.latitude*Math.PI/180, lon=target.longitude*Math.PI/180, c=Math.cos(lat);
    return c*Math.cos(lon)*sun.x+c*Math.sin(lon)*sun.y+Math.sin(lat)*sun.z < .025;
}
function createRoads(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, sky: Sky, environment: Environment, prototypeHeight?: import("./render-types").TerrainHeight, facilityMode=false, fixtures?: import("./lamp-coverage").FixtureUniforms,
    surface?: import("./render-types").SurfacePages) {
    const radiance = facilityMode && environment.uniforms.nightRadiance?.value === 1;
    const supported = map.renderer.capabilities.maxTextures >= 9 && typeof Worker !== "undefined";
    const detail = prototypeHeight && regionalLightMeshModule.default.regionalLightMesh(THREE,map,environment,prototypeHeight,fixtures,surface);
    const view=detail && nightViewModule.default.nightView(THREE,map);
    const cache = new Map<string, RoadResult>(), pendingWorker = new Map<number, { resolve: (value: RoadResult) => void; reject: (reason: unknown) => void }>(), boundMaterials = new Map<import("three").ShaderMaterial, { listener: () => void; key: import("@xyzmaps/harp-geoutils").TileKey; roadSlots?: number }>(), stats = { facilityMode, facilityLights:0, facilitiesEnabled:facilityMode, bridgeLights:0, buildingLights:0, roadLights:0, regionalTilesReady:0, lightView: undefined as Record<string, number> | undefined, prototype: !!detail, enabled:false, active:false, supported, requests:0, uploads:0, failures:0, features:0, cache:0 };
    let disposed=false, worker: Worker | undefined, controller: AbortController | undefined, metadata: string, metadataPromise: Promise<string> | undefined, generation=0, atlas: {texture: import("three").DataTexture; z: number; x: number; y: number; cols: number; rows: number; fine: boolean} | undefined, desired: string | undefined, serial=0, timer: ReturnType<typeof setTimeout> | 0=0, retryAfter=0;
    const closeKeys = new Set<string>();
    const roadFade = { value: 0 };
    const roadGain = { value: new THREE.Vector2(1,1) };
    const roadScale = { value: new THREE.Vector4(1,1,0,0) };
    const previousRoadUv = { value: new THREE.Vector4() };
    const nearRoadUv = { value: new THREE.Vector4() };
    const nearRoadScale = { value: new THREE.Vector3() };
    const facilityGain = { value:new THREE.Vector2() };
    const roadReach = { value: 1 };
    const roadGrid = { value: new THREE.Vector4() };
    const shared = { roadGrid, roadReach, facilityGain, roadFade, roadGain, roadScale, previousRoadUv, nearRoadUv, nearRoadScale };
    if (sky.uniforms.fallbackRoadUv) Object.assign(sky.uniforms,shared);
    let candidate: string | undefined, candidateAt=0, inFlight: false | "mask" | "points" = false, lastFade=0;
    let sampleAt=0, lastDistance=0, extent=1, speed=0;
    function stop(clearCache=false) {
        sampleAt=lastDistance=0;
        extent=1; speed=0;
        detail?.clear();
        roadFade.value=0;
        stats.lightView=undefined;
        stats.regionalTilesReady=stats.facilityLights=0;
        stats.bridgeLights=stats.buildingLights=stats.roadLights=0;
        candidate=undefined; inFlight=false;
        generation++;
        controller?.abort(); controller=undefined; metadataPromise=undefined;
        clearTimeout(timer); timer=0;
        if (worker) { worker.terminate(); worker=undefined; }
        for (const item of pendingWorker.values()) item.reject(new Error("Road decode cancelled"));
        pendingWorker.clear();
        for (const [material, state] of boundMaterials) {
            material.removeEventListener?.("dispose", state.listener);
            disableMaterial(material);
        }
        boundMaterials.clear();
        if (sky.uniforms.fallbackRoadUv) {
            sky.uniforms.roadAtlas!.value=null;
            sky.uniforms.fallbackRoadUv.value.set(0,0,0,0);
        }
        if (atlas) { atlas.texture.dispose(); atlas=undefined; }
        desired=undefined; stats.active=false; stats.features=0;
        if (clearCache) { cache.clear(); closeKeys.clear(); }
        stats.cache=cache.size;
    }
    function getWorker() {
        if (worker) return worker;
        worker=new Worker(new URL(workerUrlModule.earthWorkerUrl("earth-road-worker"),document.baseURI));
        worker.onmessage=(event: MessageEvent<RoadResponse>)=>{
            const result=event.data, item=pendingWorker.get(result.id);
            if (!item) return;
            pendingWorker.delete(result.id);
            if (result.error !== undefined) item.reject(new Error(result.error)); else item.resolve(result);
        };
        worker.onerror=()=>{
            for (const item of pendingWorker.values()) item.reject(new Error("Road worker failed"));
            pendingWorker.clear();
            worker?.terminate(); worker=undefined;
        };
        return worker;
    }
    async function template(signal: AbortSignal) {
        if (metadata) return metadata;
        if (!metadataPromise) metadataPromise=(async()=>{
            const response=await fetch(META_URL,{signal});
            if (!response.ok) throw new Error(`Road metadata HTTP ${response.status}`);
            const data: unknown=await response.json();
            const tile: unknown=data && typeof data === "object" && "tiles" in data && Array.isArray(data.tiles) ? data.tiles[0] : undefined;
            if (typeof tile !== "string" || !["{z}", "{x}", "{y}"].every(part=>tile.includes(part))) throw new Error("Invalid road metadata");
            return (metadata=tile);
        })();
        const promise=metadataPromise;
        try { return await promise; }
        finally { if (metadataPromise===promise) metadataPromise=undefined; }
    }
    async function tile(z: number,x: number,y: number,signal: AbortSignal,withPoints: boolean) {
        const n=2**z;
        if (y<0 || y>=n) return {mask:new Uint8Array(SIZE*SIZE),features:0};
        x=((x%n)+n)%n;
        const address=`${z}/${x}/${y}/`, key=address+withPoints, cached=cache.get(key);
        if (cached) { cache.delete(key); cache.set(key,cached); return cached; }
        const full=!withPoints && cache.get(address+"true");
        if(full){
            const {mask,features,activity,emission,facilities}=full;
            return {mask,features,activity,emission,facilities};
        }
        const url=(await template(signal)).replace("{z}",String(z)).replace("{x}",String(x)).replace("{y}",String(y));
        if (signal.aborted) throw new Error("Road request cancelled");
        stats.requests++;
        const response=await fetch(url,{signal});
        if (!response.ok) {
            if (response.status===404 || response.status===410) return {mask:new Uint8Array(SIZE*SIZE),features:0};
            throw new Error(`Road tile HTTP ${response.status}`);
        }
        const buffer=await response.arrayBuffer();
        if (signal.aborted) throw new Error("Road request cancelled");
        const id=++serial, result=await new Promise<RoadResult>((resolve,reject)=>{
            pendingWorker.set(id,{resolve,reject});
            try { getWorker().postMessage({id,buffer,radiance,facilityTile:facilityMode?{z,x,y}:undefined,tile:withPoints ? {z,x,y} : undefined} satisfies RoadRequest,[buffer]); }
            catch (error) { pendingWorker.delete(id); reject(error); }
        });
        if (signal.aborted) throw new Error("Road request cancelled");
        cache.set(key,result);
        if(cache.size>(detail?56:CACHE_LIMIT)){
            for(const key of cache.keys()) if(!closeKeys.has(key)){ cache.delete(key); break; }
        }
        stats.cache=cache.size;
        return result;
    }
    async function refresh(plan: Record<string, number>,focus: { x: number; y: number; },near: { x: number; y: number; } | undefined,withPoints: boolean,local: boolean) {
        const {z,x,y,width:cols,height:rows}=plan;
        controller?.abort(); metadataPromise=undefined; controller=new AbortController();
        const signal=controller.signal, revision=++generation;
        inFlight=withPoints ? "points" : "mask";
        if (radiance && withPoints && (near || z===13)) {
            // Reserve at most nine of the existing cache slots for a quick zoom reversal.
            const anchor=near ?? focus;
            closeKeys.clear();
            for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++)
                closeKeys.add(`13/${(anchor.x+dx+8192)%8192}/${anchor.y+dy}/true`);
        }
        const jobs: import("./regional-light-mesh").LightJob[]=[];
        for(let dy=0;dy<rows;dy++) for(let dx=0;dx<cols;dx++) jobs.push({x:x+dx,y:y+dy});
        const atlasCells=jobs.length;
        if(near){
            for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++)
                jobs.push({z:13,x:near!.x+dx,y:near!.y+dy,near:true});
        }
        const result=new Array<RoadResult>(jobs.length); let next=0, failed=false;
        const order=jobs.map((_,i)=>i);
        // Pair outgoing and incoming points on resolution changes. Keep first
        // load and same-level pans progressive even if one tile is slow.
        const changingLevel = atlas && atlas.z !== z &&
            (!radiance || !withPoints || stats.roadLights+stats.buildingLights+stats.bridgeLights>0);
        function accept(i: number) {
            const {points, appearance} = result[i];
            if (points && appearance) detail?.accept(jobs[i],{points, appearance},z);
        }
        if(detail){
            // Show the target tile first. Keep the atlas in geographic order.
            const n=2**z, focusX=focus.x+n*Math.round((x-focus.x)/n);
            const distance=(i: number)=>jobs[i].near ?
                (radiance && !changingLevel ? -3 : .5)+(jobs[i].x-near!.x)**2+(jobs[i].y-near!.y)**2 :
                (jobs[i].x-focusX)**2+(jobs[i].y-focus.y)**2;
            order.sort((a,b)=>distance(a)-distance(b));
            stats.lightView={...plan,total:jobs.length};
            if (!changingLevel) detail.select(jobs,z);
            stats.regionalTilesReady=0;
        }
        try {
            const parallel=radiance && (globalThis.navigator?.hardwareConcurrency??0)>4 && !globalThis.navigator?.connection?.saveData?6:3;
            await Promise.all(Array.from({length:parallel},async()=>{
                while(next<jobs.length && !signal.aborted) {
                    const i=order[next++], p=jobs[i];
                    try { result[i]=await tile(p.z??z,p.x,p.y,signal,withPoints); }
                    catch(error) { if(!detail)throw error; failed=true; continue; }
                    if(detail && !signal.aborted && revision===generation){
                        if (!changingLevel) accept(i);
                        stats.regionalTilesReady++;
                        map.update();
                    }
                }
            }));
            if(disposed || signal.aborted || revision!==generation) return;
            if(failed)throw new Error("Regional light tile unavailable");
            if (detail && changingLevel) {
                detail.select(jobs,z);
                for (let i=0;i<jobs.length;i++) accept(i);
            }
            // Stack the outgoing mask below the new one. Keep one sampler and
            // copy only its current rows, even when it was itself a transition.
            const previous=atlas;
            const cross=previous && (previous.z!==z || (radiance && previous.fine!==local)) &&
                (rows+previous.rows)*SIZE<=map.renderer.capabilities.maxTextureSize;
            const baseRows=rows+(cross?previous.rows:0);
            const fine=local && (baseRows+GRID)*SIZE<=map.renderer.capabilities.maxTextureSize;
            const width=SIZE*Math.max(cols,cross?previous.cols:0,fine?GRID:0);
            const height=SIZE*(baseRows+(fine?GRID:0));
            const channels=facilityMode?4:1;
            const bytes=new Uint8Array(width*height*channels);
            if(cross){
                const image=previous.texture.image;
                for(let row=0;row<SIZE*previous.rows;row++){
                    const offset=row*image.width*channels;
                    bytes.set(image.data!.subarray(offset,offset+SIZE*previous.cols*channels),(SIZE*rows+row)*width*channels);
                }
            }
            let features=0;
            stats.facilityLights=0;
            for(let i=0;i<(fine?result.length:atlasCells);i++) {
                const localTile=i>=atlasCells, stride=localTile?GRID:cols, index=localTile?i-atlasCells:i;
                const source=result[i].mask, ox=(index%stride)*SIZE;
                const oy=(Math.floor(index/stride)+(localTile?baseRows:0))*SIZE;
                if(!localTile)features+=result[i].features;
                const {emission,activity}=result[i];
                stats.facilityLights+=result[i].facilities??0;
                for(let row=0;row<SIZE;row++){
                    const offset=(oy+row)*width+ox;
                    if(!facilityMode)bytes.set(source.subarray(row*SIZE,(row+1)*SIZE),offset);
                    else for(let col=0;col<SIZE;col++){
                        const pixel=row*SIZE+col, at=(offset+col)*4;
                        bytes[at]=activity?.[pixel] ?? source[pixel];
                        if(!emission)continue;
                        bytes[at+1]=emission[pixel*3];
                        bytes[at+2]=emission[pixel*3+1];
                        bytes[at+3]=emission[pixel*3+2];
                    }
                }
            }
            const texture=new THREE.DataTexture(bytes,width,height,facilityMode?THREE.RGBAFormat:THREE.RedFormat);
            // Filter receding road lines across the pixel footprint in oblique views.
            texture.generateMipmaps=!!detail && map.renderer.capabilities.isWebGL2;
            texture.minFilter=texture.generateMipmaps?THREE.LinearMipmapLinearFilter:THREE.LinearFilter;
            texture.magFilter=THREE.LinearFilter;
            texture.unpackAlignment=1; texture.needsUpdate=true;
            if(detail){

                const counts=[0,0,0];
                result.forEach(tile=>tile.counts?.forEach((count: number,i: number)=>{
                    counts[i]+=count;
                }));
                [stats.bridgeLights,stats.buildingLights,stats.roadLights]=counts;
            }
            // Each mask line is one texel wide. At coarser levels it covers
            // twice as much ground, so give each side of the blend its own gain.
            if(detail) roadGain.value.set(Math.min(1, 2 ** (z-13)), cross ? Math.min(1, 2 ** (previous.z-13)) : 1);
            // Keep the phase independent of the atlas origin, including across the dateline.
            const span = 2 ** (18-z);
            roadGrid.value.set(cols*span,rows*span,(x*span)%8192,(y*span)%8192);
            roadScale.value.set(cols*SIZE/width,rows*SIZE/height,
                cross?previous.cols*SIZE/width:0,cross?previous.rows*SIZE/height:0);
            if(cross){
                const ratio=2**(previous.z-z), n=2**previous.z;
                const dx=x*ratio-previous.x;
                previousRoadUv.value.set(cols*ratio/previous.cols,rows*ratio/previous.rows,
                    (dx-n*Math.round(dx/n))/previous.cols,(y*ratio-previous.y)/previous.rows);
            }
            // Share the local patch across both sides of a regional resolution change.
            if(fine){
                const ratio=2**(13-z), dx=x*ratio-near!.x+1;
                nearRoadUv.value.set(cols*ratio/GRID,rows*ratio/GRID,
                    (dx-8192*Math.round(dx/8192))/GRID,(y*ratio-near!.y+1)/GRID);
                nearRoadScale.value.set(GRID*SIZE/width,GRID*SIZE/height,baseRows*SIZE/height);
            }else if(cross && z===13 && previous.fine){
                nearRoadUv.value.set(1,1,0,0);
                nearRoadScale.value.set(cols*SIZE/width,rows*SIZE/height,0);
            }else nearRoadScale.value.set(0,0,0);
            if (!previous || cross) { lastFade=0; roadFade.value=0; }
            atlas={texture,z,x,y,cols,rows,fine};
            if (sky.uniforms.fallbackRoadUv) {
                const n=2**z;
                sky.uniforms.roadAtlas!.value=texture;
                sky.uniforms.fallbackRoadUv.value.set((x+cols/2)/n,(y+rows/2)/n,n/cols,n/rows);
            }
            stats.uploads++; stats.features=features; stats.active=true;
            // The result arrives asynchronously. Bind already-visible terrain
            // immediately so the redraw cannot race an earlier tile update.
            for (const [material, state] of boundMaterials) bind(material,state.key,state.roadSlots);
            previous?.texture.dispose();
            map.update();
        } catch(_error) {
            if (!signal.aborted && revision===generation && !disposed) {
                stats.failures++; retryAfter=performance.now()+10000; desired=undefined;
                timer=setTimeout(()=>{ timer=0; if(!disposed)map.update(); },10000);
            }
        } finally {
            if(revision===generation) { inFlight=false; if(detail)map.update(); }
        }
    }
    function update(mode: string, buildings: import("@xyzmaps/harp-mapview").DataSourceTileList | undefined) {
        // Disabled is the default and must not inspect camera/target each frame.
        if (!stats.enabled || !supported) return;
        const target=map.target, altitude=map.camera.position.length()/1000-6378.137;
        const detailHeight=radiance && detail && altitude>145 && !globalThis.navigator?.connection?.saveData
            ? nightViewModule.default.roadDetailHeight(altitude,map.targetDistance,map.focalLength,map.camera.projectionMatrix.elements[5])
            : altitude;
        const active=mode==="a" && !document.hidden && environment.uniforms.lightsEnabled.value>0 &&
            (detail || altitude>.25) && detailHeight<(detail?240:18) && target && (!detail || Math.abs(target.latitude)<85) && targetIsDark(target,sky.uniforms.sunDirection.value);
        if (!active) { if (desired || atlas || worker) stop(); return; }
        roadReach.value=1-THREE.MathUtils.smoothstep(detailHeight,145,235);
        if(facilityMode){
            const sun=sky.uniforms.sunDirection.value;
            const local=(36+target.longitude/15-Math.atan2(sun.y,sun.x)*12/Math.PI)%24;
            const evening=Math.max(0,Math.min(1,(local-15)/3,24-local));
            facilityGain.value.set(stats.facilitiesEnabled?1:0,evening);
        }
        if (atlas && roadFade.value < 1) {
            const now=performance.now();
            if (lastFade) roadFade.value=Math.min(1,roadFade.value+Math.min(50,now-lastFade)/(extent===1?350:175));
            lastFade=now;
            if (roadFade.value < 1) map.update();
        }
        if (sky.uniforms.fallbackRoadHeight)
            sky.uniforms.fallbackRoadHeight.value=Math.max(0,target.altitude || 0)*.001;
        // A fixed atlas remains aligned during a pan. Replan after movement
        // settles instead of aborting and restarting nine tiles every frame.
        if(detail){
            const lat=target.latitude*Math.PI/180,lon=target.longitude*Math.PI/180,sun=sky.uniforms.sunDirection.value;
            const dot=Math.cos(lat)*(Math.cos(lon)*sun.x+Math.sin(lon)*sun.y)+Math.sin(lat)*sun.z;
            detail.update(Math.min(1,Math.max(0,(.025-dot)/.145)), buildings?.renderedTiles,
                radiance && stats.facilitiesEnabled && map.renderer.capabilities.isWebGL2);
        }
        // Keep about half a second of headroom while the camera is rapidly changing scale.
        if (radiance && detail && !globalThis.navigator?.connection?.saveData) {
            const now=performance.now(), elapsed=now-sampleAt;
            if (elapsed>=65) {
                const change=lastDistance>0 && elapsed<340 ? Math.log2(map.targetDistance/lastDistance)*1000/elapsed : 0;
                speed+=(change-speed)*Math.min(1,elapsed/185);
                if(speed>.85) extent=1.42;
                else if(speed<-.85) extent=.38;
                else if(Math.abs(speed)<.36 || Math.sign(speed)!==Math.sign(extent-1)) extent=1;
                sampleAt=now;
                lastDistance=map.targetDistance;
            }
        }
        // Finish the current pair before accepting a third resolution.
        if (atlas && (radiance || roadScale.value.z>0) && roadFade.value<1) return;
        if (!detail && map.cameraIsMoving) return;
        let plan;
        if(detail && view) plan=view(extent);
        else {
            const z=altitude>5?13:14,p=mercator(target.latitude,target.longitude,z);
            plan={z,x:p.x-1,y:p.y-1,width:GRID,height:GRID};
        }
        if (!plan) return;
        // Individual light sprites have faded completely at 48 km.
        const withPoints=!!detail && altitude<(extent<1?83:extent>1?31:48);
        const city=withPoints ? nightViewModule.cityView(map) : undefined;
        const center=city?.center ?? target;
        const near=withPoints && plan.z<13 && (extent===1 || city) ? mercator(center.latitude,center.longitude,13) : undefined;
        // Oblique views already fetch z13 for lamps. Reuse those masks before streets resolve.
        const local=!!near && (city?.depth ?? map.targetDistance)<(radiance?44000:8000);
        const key=[plan.z,plan.x,plan.y,plan.width,plan.height,withPoints,near?.x,near?.y,local].join("/");
        if (key===desired || performance.now()<retryAfter) return;
        // A dive changes the visible extent every frame. Finish an overlapping
        // request instead of starving the first atlas until the camera stops.
        if(radiance && inFlight && stats.lightView){
            const {z,x,y,width,height}=stats.lightView;
            const focus=mercator(center.latitude,center.longitude,z), n=2**z;
            const dx=(focus.x-x+n)%n;
            // A regional mask can finish well after the camera has reached street level.
            const stale=Math.abs(plan.z-z)>1 || (withPoints && inFlight==="mask") ||
                (plan.z>=z && width*height>16 && plan.width*plan.height*2<width*height);
            if(!stale && dx<width && focus.y>=y && focus.y<y+height)return;
        }
        if(!radiance && detail && map.cameraIsMoving){
            const now=performance.now();
            if(candidate!==key){candidate=key; candidateAt=now+180;}
            if(inFlight || now<candidateAt)return;
        }
        desired=key;
        void refresh(plan,mercator(center.latitude,center.longitude,plan.z),near,withPoints,local);
    }
    function disableMaterial(material: import("three").ShaderMaterial) {
        if (!material.defines.EARTH_STYLIZED_ROADS) return;
        delete material.defines.EARTH_STYLIZED_ROADS;
        delete material.defines.EARTH_MAPPED_LAMPS;
        delete material.defines.EARTH_DISTRICT_SOURCES;
        material.defines.EARTH_DETAIL_SLOTS=(material.userData as {roadBaseSlots: number}).roadBaseSlots;
        material.uniforms.roadAtlas.value=null;
        material.needsUpdate=true;
    }
    function bind(material: import("three").ShaderMaterial,key: import("@xyzmaps/harp-geoutils").TileKey,roadSlots?: number) {
        const enabled=!!atlas && stats.enabled && stats.active && supported;
        const defines=material.defines;
        if (stats.enabled) {
            let state=boundMaterials.get(material);
            if (!state) {
                const listener=()=>boundMaterials.delete(material);
                state={listener,key,roadSlots};
                boundMaterials.set(material,state);
                material.addEventListener?.("dispose",listener);
            } else { state.key=key; state.roadSlots=roadSlots; }
        }
        if (!enabled || !atlas) { disableMaterial(material); return; }
        const state = material.userData as { roadBaseSlots?: number };
        const base = state.roadBaseSlots ??= Number(defines.EARTH_DETAIL_SLOTS);
        const slots=roadSlots !== undefined && Number.isInteger(roadSlots)?Math.max(0,Math.min(base,roadSlots)):Math.max(0,base-1);
        const mapped=!!fixtures?.fixtureField.value;
        if(mapped!==!!defines.EARTH_MAPPED_LAMPS){
            if(mapped) {
                Object.assign(material.uniforms, fixtures);
                defines.EARTH_MAPPED_LAMPS=1;
            }else delete defines.EARTH_MAPPED_LAMPS;
            material.needsUpdate=true;
        }
        if (!defines.EARTH_STYLIZED_ROADS || defines.EARTH_DETAIL_SLOTS!==slots) {
            if (radiance && surface) defines.EARTH_DISTRICT_SOURCES=1;
            defines.EARTH_STYLIZED_ROADS=1; defines.EARTH_DETAIL_SLOTS=slots;
            material.needsUpdate=true;
        }
        const scale=2**(atlas.z-key.level), n=2**atlas.z, raw=key.column*scale-atlas.x;
        const dx=((raw+n/2)%n+n)%n-n/2;
        Object.assign(material.uniforms,shared);
        material.uniforms.roadAtlas.value=atlas.texture;
        const uv = (material as import("./imagery-refinement").TerrainMaterial).uniforms.roadUv.value;
        uv.set(scale/atlas.cols,-scale/atlas.rows,dx/atlas.cols,((key.row+1)*scale-atlas.y)/atlas.rows);
    }
    function visibility() {
        if (document.hidden) stop();
        else if (stats.enabled) map.update();
    }
    function setEnabled(value: boolean) {
        if (disposed) return;
        const enabled=!!value&&supported;
        if (enabled===stats.enabled) return;
        stats.enabled=enabled;
        if(detail) environment.uniforms.regionalNight.value=enabled?1:0;
        if (enabled) document.addEventListener?.("visibilitychange",visibility);
        else { document.removeEventListener?.("visibilitychange",visibility); stop(true); }
        map.update();
    }
    function dispose() {
        if(disposed)return;
        disposed=true;
        document.removeEventListener?.("visibilitychange",visibility);
        stop(true);
    }
    function streetMask(x: number, y: number) {
        return cache.get(`13/${(x + 8192) % 8192}/${y}/true`)?.mask;
    }
    function setFacilities(value:boolean) {
        if(!facilityMode || disposed)return;
        stats.facilitiesEnabled=value;
        facilityGain.value.x=value?1:0;
        map.update();
    }
    return { get samplers(){ return stats.active ? 1+Number(!!fixtures?.fixtureField.value) : 0; }, stats, update, bind, setEnabled, setFacilities, dispose, streetMask };
}
export { createRoads, mercator, targetIsDark };
