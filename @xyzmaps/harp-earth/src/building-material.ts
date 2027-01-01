import type { Mesh, BufferGeometry, ShaderMaterial, IUniform } from "three";
type BuildingGeometry = BufferGeometry & { attributes: Record<string, import("three").BufferAttribute> };
type BuildingUniforms = {
    tileFade: IUniform<number>;
    edgeGap: IUniform<import("three").Vector4>;
};
type BuildingMaterial = Omit<ShaderMaterial, "uniforms" | "userData"> & {
    uniforms: BuildingUniforms & ShaderMaterial["uniforms"];
    userData: { earthBuilding?: BuildingState };
};
export type BuildingMesh = Mesh<BuildingGeometry, BuildingMaterial>;
import type { Sky, Environment, TerrainHeight, SurfacePages } from "./render-types";
import { constrainedMobile } from "./device-budgets.ts";
import * as aerialViewModule from "./aerial-view.ts";
import * as cloudShadowCacheModule from "./cloud-shadow-cache.ts";
import * as facadeNightModule from "./facade-night.ts";
import { surfaceMaterial } from "./surface-material.ts";
import { exteriorMaterial, mountFixtures } from "./exterior-material.ts";
import * as localShadowsModule from "./local-shadows.ts";
import * as lidarBuildingsModule from "./lidar-buildings.ts";
import * as EarthAtmosphere from "./atmosphere.ts";
import * as EarthEnvironment from "./environment.ts";
import * as tileCoordinates from "./building-coordinates.ts";
const N = 2 ** 14;
const edgeWidth = 0.18;
export interface BuildingState { tile: import("@xyzmaps/harp-mapview").Tile; start: number; duration?: number; frame?: number; depth?: ShaderMaterial; exterior?: ShaderMaterial }
interface FoundationState { uv: import("three").BufferAttribute; attribute: import("three").BufferAttribute & { array: Uint16Array }; edges: import("three").Vector4; runs: Uint32Array; baseSphere: import("three").Sphere; version: number | string | symbol; lidarOwner?: object; lidarRevision?: number; adjustments?: Map<number, number> }
function arrival(state: Pick<BuildingState, "duration" | "start">, now: number, approaching: boolean) {
    state.duration ??= approaching ? 380 : 850;
    return Math.min(1, (now - state.start) / state.duration);
}

function createStyle(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, sky: Sky, environment: Environment, getHeight: TerrainHeight, getSurfacePages: SurfacePages | undefined, survey: ReturnType<typeof import("./survey").createSurvey>, spill?: Record<string, IUniform>) {
    // The base and visible roof details share the terrain cache. These
    // consume no network slots and hold a texture reference only during a draw.
    // WebGL 1 permits devices with no vertex texture fetch or only eight
    // varying vectors. Those devices retain the per-fragment atmosphere.
    // Dense city tiles can have more vertices than the mobile drawing buffer has pixels.
    const compact = !!sky.aerial && constrainedMobile();
    const exterior = environment.localLights && environment.uniforms.nightRadiance?.value === 1 &&
        map.renderer?.capabilities?.maxVertexTextures > 0;
    const fixtures = new WeakMap<BuildingMesh, ReturnType<typeof mountFixtures>>();
    const vertexAerial = !compact && map.renderer?.capabilities?.maxVertexTextures > 0 &&
        map.renderer.capabilities.maxVaryings >= 10;
    const roofSlots = getSurfacePages
        ? Math.min(
              compact ? 3 : map.renderer.capabilities.isWebGL2 && map.renderer.capabilities.maxTextures >= 32 ? 9 : 5,
              Math.max(0, map.renderer.capabilities.maxTextures - (environment.localLights ? 6 : 5))
          )
        : 0;
    const roof = surfaceMaterial(THREE, getSurfacePages, roofSlots);
    const ground = surfaceMaterial(THREE, getSurfacePages, compact || !map.renderer?.capabilities.isWebGL2 ? 0 : Math.min(5, roofSlots));
    function bindRoof(tile: import("@xyzmaps/harp-mapview").Tile, material: BuildingMaterial, mesh: BuildingMesh) {
        if ((!roofSlots && !vertexAerial) || mesh.userData.earthRoofBound) return;
        mesh.userData.earthRoofBound = true;
        if (vertexAerial) {
            const before = mesh.onBeforeRender;
            mesh.onBeforeRender = function (...args) {
                before.apply(this, args);
                // A bounding sphere also bounds the longest triangle in this batch.
                const radius = mesh.geometry.boundingSphere?.radius;
                material.uniforms.aerialVertexAllowed.value = radius !== undefined && Number.isFinite(radius) && radius <= 1500 ? 1 : 0;
                material.uniformsNeedUpdate = true;
            };
        }
        roof.bind(mesh, material, tile.tileKey);
    }
    const foundations = new WeakMap<BuildingGeometry, FoundationState>();
    function updateFoundations(tile: import("@xyzmaps/harp-mapview").Tile, geometry: BuildingGeometry, version: number | string) {
        const uv = geometry.attributes.baseUv;
        if (!uv) return;
        let state = foundations.get(geometry);
        if (!state || state.uv !== uv) {
            // The worker emits each footprint's walls and roof consecutively.
            // Cache those runs, so each building takes one height query.
            const runs = [];
            const edges = new THREE.Vector4(0, 0, 0, 0);
            for (let i = 0; i < uv.count; i++) {
                if (i && uv.getX(i) === uv.getX(i - 1) && uv.getY(i) === uv.getY(i - 1)) continue;
                runs.push(i);
                const x = tileCoordinates.unpack(uv.getX(i)), y = tileCoordinates.unpack(uv.getY(i));
                if (x < edgeWidth) edges.x = 1;
                if (y < edgeWidth) edges.y = 1;
                if (x > 1 - edgeWidth) edges.z = 1;
                if (y > 1 - edgeWidth) edges.w = 1;
            }
            runs.push(uv.count);
            const attribute = new THREE.BufferAttribute(
                new Uint16Array(uv.count),
                1,
                true
            ).setUsage(THREE.DynamicDrawUsage) as FoundationState["attribute"];
            geometry.setAttribute("foundationHeight", attribute);
            state = {
                uv,
                attribute,
                edges,
                runs: Uint32Array.from(runs),
                baseSphere: geometry.boundingSphere!.clone(),
                version: Symbol()
            };
            foundations.set(geometry, state);
        }
        const observations=survey?.roofSamples(tile.tileKey);
        if (state.version === version && state.lidarOwner===observations?.owner && state.lidarRevision===observations?.revision) return;
        const dirty = observations || state.lidarOwner ? 0xffff
            : (typeof state.version === "number" ? getHeight.dirtyCells?.(tile.tileKey, state.version) : undefined) ?? 0xffff;
        state.lidarOwner=observations?.owner;
        state.lidarRevision=observations?.revision;
        state.version = version;
        let low = Infinity,
            high = -Infinity,
            first = uv.count,
            last = 0;
        const n = 2 ** tile.tileKey.level || N;
        for (let run = 0; run < state.runs.length - 1; run++) {
            const start = state.runs[run],
                end = state.runs[run + 1];
            if (start === end) continue;
            const u = tileCoordinates.unpack(uv.getX(start)), v = tileCoordinates.unpack(uv.getY(start));
            if (dirty !== 0xffff && u > 0 && u < 1 && v > 0 && v < 1 &&
                !(dirty & (1 << (Math.floor(u * 4) + 4 * Math.floor(v * 4))))) {
                const prior = state.attribute.array[start] * (10000 / 65535) - 1000;
                low = Math.min(low, prior);
                high = Math.max(high, prior);
                continue;
            }
            const x = (tile.tileKey.column + u) / n, y = (tile.tileKey.row + v) / n;
            const value = getHeight.atMercator
                ? getHeight.atMercator(x, y)
                : getHeight({
                      longitude: x * 360 - 180,
                      latitude: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
                  });
            const height = Math.max(-1000, Math.min(9000, value));
            const packed = Math.round(((height + 1000) * 65535) / 10000);
            const previous=state.adjustments?.get(start)||0;
            const adjustment=observations ? lidarBuildingsModule.observedRoof(geometry,start,end,observations.sample,height,previous)||0 : 0;
            if(previous || adjustment){
                // Reuse the foundation displacement for roof vertices. The
                // corresponding facade coordinate keeps windows at metre scale.
                const {uv: wall, facadeData}=geometry.attributes;
                const top=Math.round(((height+adjustment+1000)*65535)/10000);
                if(previous!==adjustment||state.attribute.array[start]!==top){
                    for(let i=start;i<end;i++){
                        const y=wall.getY(i);
                        state.attribute.array[i]=y===0?packed:top;
                        if(y>0 && previous!==adjustment)wall.setY(i,y+adjustment-previous);
                        // Only flat 5/6 m buildings with ground-level bases qualify for survey updates.
                        if(y===0 && previous!==adjustment){
                            (facadeData.array as Uint16Array)[2*i+1] += Math.round(adjustment*10) - Math.round(previous*10);
                        }
                    }
                    if(previous!==adjustment){
                        wall.needsUpdate=true;
                        facadeData.needsUpdate=true;
                    }
                    first=Math.min(first,start);last=end;
                }
                if(adjustment){
                    state.adjustments??=new Map<number, number>();
                    state.adjustments.set(start,adjustment);
                }else state.adjustments?.delete(start);
            }else if (state.attribute.array[start] !== packed) {
                state.attribute.array.fill(packed, start, end);
                first = Math.min(first, start);
                last = end;
            }
            low = Math.min(low, height,height+adjustment);
            high = Math.max(high, height,height+adjustment);
        }
        geometry.userData.measuredBuildings=state.adjustments?.size||0;
        if (last > first) {
            state.attribute.addUpdateRange(first, last - first);
            state.attribute.needsUpdate = true;
        }
        if (Number.isFinite(low)) {
            const bounds = geometry.boundingSphere!.copy(state.baseSphere);
            bounds.center.addScaledVector(tile.center, (low + high) / (2 * tile.center.length()));
            bounds.radius += (high - low) / 2 + 2;
        }
    }
    const vertex = `#include <common>
#include <logdepthbuf_pars_vertex>
#ifdef EARTH_WATER_CAPTURE
uniform vec3 waterOrigin;
#endif
uniform vec4 edgeGap;uniform vec3 cameraKm;uniform vec3 tileOrigin;attribute float foundationHeight;
attribute vec2 baseUv;attribute vec2 facadeData;attribute vec2 tileUv;
varying vec3 footprintCenter;varying vec3 localMeters;varying vec3 worldNormal;varying vec3 tint;varying vec4 facadeUv;varying vec2 boundaryUv;varying float buildingSeed;
#if EARTH_VERTEX_AERIAL == 1
uniform float aerialVertexAllowed;
varying vec3 vertexHaze;varying vec3 vertexTransmission;
${EarthAtmosphere.glsl.replace("uniform vec3 cameraKm;", "")}
#endif
void main(){
 vec2 center=baseUv/${tileCoordinates.SCALE}.+0.5;
 footprintCenter=vec3(center.x,1.-center.y,1.);
 if(any(greaterThan(edgeGap,vec4(0.)))){
  vec4 d=vec4(center,1.-center);
  vec4 gap=edgeGap*(1.-smoothstep(vec4(0.),vec4(${edgeWidth}),d));
  float missing=max(max(gap.x,gap.y),max(gap.z,gap.w));
  float threshold=.18+.64*fract(facadeData.x*127.);
  footprintCenter.z=1.-smoothstep(threshold-.18,threshold+.18,missing);
 }
 float ground=foundationHeight*10000.-1000.;
 vec3 radial=normalize(tileOrigin+position);vec3 p=position+radial*(ground+.5);
 vec4 world=modelMatrix*vec4(p,1.);localMeters=world.xyz;
 worldNormal=normal;tint=color;float wallInfo=floor(facadeData.y*65535.+.5);
 facadeUv=vec4(uv,mod(wallInfo,16384.)*.1,floor(wallInfo/16384.));boundaryUv=tileUv/${tileCoordinates.SCALE}.+0.5;buildingSeed=facadeData.x;
 #if EARTH_VERTEX_AERIAL == 1
 vertexHaze=vec3(0.);vertexTransmission=vec3(1.);
 if(aerialVertexAllowed>.5){
  vec3 airDelta=localMeters*.001;
  #ifdef EARTH_WATER_CAPTURE
  airDelta+=waterOrigin-cameraKm;
  #endif
  float airDistance=length(airDelta);
  vertexHaze=aerialPerspective(cameraKm,airDelta/max(airDistance,.0001),airDistance,vertexTransmission);
 }
 #endif
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 #include <logdepthbuf_vertex>
}`;
    const fragment = `precision highp float;
#include <logdepthbuf_pars_fragment>
#ifdef EARTH_WATER_CAPTURE
uniform vec3 waterOrigin,waterPlaneUp,waterEye;
#elif defined(EARTH_LAMP_SPILL)
uniform sampler2D lampField;
uniform vec4 lampUv;
uniform vec3 lampEast,lampNorth;
#endif
uniform float tileFade;
${roof.declarations}
varying vec3 footprintCenter;varying vec3 localMeters;varying vec3 worldNormal;varying vec3 tint;varying vec4 facadeUv;varying vec2 boundaryUv;varying float buildingSeed;
${EarthAtmosphere.glsl}
#ifdef EARTH_MOBILE_BUILDINGS
${aerialViewModule.coordinates}
${cloudShadowCacheModule.coordinates}
#endif
${EarthEnvironment.glsl}
${localShadowsModule.glsl}
#if EARTH_VERTEX_AERIAL == 1
uniform float aerialVertexAllowed;
varying vec3 vertexHaze;varying vec3 vertexTransmission;
#endif
vec3 roofColor(vec3 fallback,sampler2D page,vec4 transform,float weight,float day){
 float width=facadeUv.x*transform.x;
 float fidelity=weight*smoothstep(1.2,4.,width);
 if(fidelity<=0.)return fallback;
 vec2 coord=vec2(boundaryUv.x,1.-boundaryUv.y);
 // Move a fraction of a texel toward the footprint so roof edges bleed less
 // into the adjacent road or lawn in an oblique photograph.
 coord=mix(coord,footprintCenter.xy,min(.15,.65/max(width,1.)));
 vec2 uv=coord*transform.xy+transform.zw;
 vec2 edge=min(uv,vec2(1.)-uv);
 if(min(edge.x,edge.y)<0.)return fallback;
 return mix(fallback,photographicReflectance(pow(texture2D(page,uv).rgb,vec3(2.2)),day),fidelity);
}
${facadeNightModule.facadeLights}
void main(){
 #ifdef EARTH_WATER_CAPTURE
 if(dot(localMeters,waterPlaneUp)<1.5)discard;
 vec3 worldKm=waterOrigin+localMeters*.001;
 #else
 vec3 worldKm=cameraKm+localMeters*.001;
 #endif
 if(any(lessThan(boundaryUv,vec2(0.)))||any(greaterThan(boundaryUv,vec2(1.))))discard;
 vec3 delta=worldKm-cameraKm;float distance=length(delta),fade=tileFade*(1.-smoothstep(8.,13.,distance));
 fade*=mix(1.,footprintCenter.z,smoothstep(.5,1.5,distance));
 #ifdef EARTH_WATER_CAPTURE
 highp vec2 pixel=floor(gl_FragCoord.xy);
 if(fade<1. && fract(52.9829189*fract(dot(pixel,vec2(.06711056,.00583715))))>fade)discard;
 #else
 if(fade<=0.)discard;
 #endif
 #include <logdepthbuf_fragment>
 vec3 radial=normalize(worldKm),normal=normalize(worldNormal);float day=dot(radial,sunDirection),diffuse=max(dot(normal,sunDirection),0.);
 #ifdef EARTH_MOBILE_BUILDINGS
 // shortcut: omit uncached shadows until the mobile GPU can afford procedural sampling.
 float shadow=shadeCache(worldKm);
 vec3 direct=sunlight(worldKm)*(shadow<0.?1.:shadow);
 #else
 vec3 direct=sunlight(worldKm)*cloudShadow(worldKm);
 #endif
 #ifdef EARTH_SUN_SHADOW
 direct*=mix(.09,1.,groundSun(worldKm,normal));
 #endif
 vec3 albedo=pow(tint,vec3(2.2));float roof=facadeUv.y<0.?1.:0.;
 vec3 emission=vec3(0.);
 // Restore the packed seed before hashing to avoid noise from interpolation.
 float packedSeed=floor(buildingSeed*65535.+.5),family=mod(packedSeed,4.);
 if(roof>.5){
  vec3 mappedTint=albedo;
  ${roof.slots.map(i => `albedo=roofColor(albedo,roofMap${i},roofUv${i},roofWeight${i},day);`).join("\n")}
  // A near-vertical roof face occupies very few aerial texels. Preserve the
  // mapped roofing color as the photographic footprint becomes foreshortened.
  if(facadeUv.y< -1.5)albedo=mix(albedo,mappedTint,.28+.62*(1.-clamp(dot(radial,normal),0.,1.)));
  #ifdef EARTH_LOCAL_LIGHTS
  // Dim roofs reflect the neighborhood light seen from above.
  float bounce=lightsEnabled*nightWeight(worldKm)*nightRadiance*smoothstep(.5,3.,distance);
  if(bounce>0.){
   float signal=citySignal(worldKm);
   emission+=vec3(1.12,.97,.83)*bounce*signal*signal*(.0043+.037*albedo);
  }
  #endif
 }else if(family>2.5){
  // Religious and structural parts often have solid masonry drums. Their
  // actual roof and wall geometry supplies the silhouette.
  albedo*=.85+.15*smoothstep(0.,5.,facadeUv.y);
 }else{
  // Keep the same windows in daylight and after sunset. Integrate panes
  // below pixel scale so they change smoothly with viewing distance.
  float curtain=step(1.5,family),masonry=step(.5,family)*(1.-curtain);
  float sunlit=smoothstep(-.12,.17,day);
  float bay=mix(3.2+1.5*buildingSeed,1.35+.65*buildingSeed,curtain);
  vec2 cell=facadeUv.xy/vec2(bay,mix(3.1,3.75,buildingSeed)),f=fract(cell);
  // Slightly widen the daylight filter to stabilize bright trim during slow pans.
  vec2 aa=max(fwidth(cell)*(1.+.2*sunlit),vec2(.018));
  vec2 low=mix(vec2(.21,.27),vec2(.06,.10),curtain);
  vec2 high=mix(vec2(.74,.85),vec2(.94,.87),curtain);
  // Integrate the repeating pane across the pixel, including the neighboring bay.
  vec2 start=f-low-.5*aa,end=start+aa,area=high-low;
  vec2 pane=((floor(end)-floor(start))*area+min(fract(end),area)-min(fract(start),area))/aa;
  // A grazing view can still resolve floors after bays disappear.
  vec2 detail=1.-smoothstep(vec2(.36),vec2(.90),aa);
  vec2 coverage=mix(area,pane,detail);
  float resolved=min(detail.x,detail.y);
  vec2 paneUv=(f-low)/area,footprint=aa/area;
  float sash=facadeSash(paneUv,footprint,curtain);
  float paneMask=pane.x*pane.y*sash,glass=coverage.x*coverage.y*mix(1.,sash,resolved);
  // Filter the parapet like the panes so the last windows stop below the roof.
  float depth=facadeUv.z,filterWidth=max(.04,fwidth(depth));
  float cap=.52+.64*buildingSeed;
  float lip=clamp(.5+(.24-depth)/filterWidth,0.,min(1.,.24/filterWidth));
  float openWall=1.-clamp(.5+(cap-depth)/filterWidth,0.,min(1.,cap/filterWidth));
  albedo*=1.+.44*lip-.42*(1.-lip-openWall);
  glass*=openWall;
  // Brick, stone and glass have different ratios of windows to solid wall.
  // Keep floor grouping stable as individual bays shrink below a pixel.
  float lintel=(1.-smoothstep(.025,.04+aa.y,abs(f.y-.92)))*resolved;
  albedo*=1.+.12*lintel*masonry;
  albedo*=mix(.76,1.,smoothstep(0.,5.,facadeUv.y));
  vec3 eye=normalize(-delta);
  float grazing=pow(1.-clamp(dot(normal,eye),0.,1.),4.);
  vec3 reflected=reflect(-eye,normal);
  float seesSky=smoothstep(-.12,.55,dot(reflected,radial));
  // Diffuse daylight fills in the saturated base color of painted walls.
  float neutral=dot(albedo,vec3(.30,.55,.15));
  albedo=mix(albedo,vec3(1.04,.94,.93)*neutral,.56*sunlit);
  vec3 ambientGlass=mix(vec3(.030,.034,.037),vec3(.075,.115,.165),seesSky);
  float stableSeed=packedSeed/65535.;
  vec3 blind=vec3(0.);
  #ifndef EARTH_MOBILE_BUILDINGS
  float focus=1.-smoothstep(.08,.50,max(footprint.x,footprint.y));
  if(focus*sunlit>0.){
   vec3 room=facadeRoom(cell,stableSeed,curtain,paneUv,footprint);
   float top=smoothstep(.02,.16+footprint.y,1.-paneUv.y);
   float side=smoothstep(.0,.1+footprint.x,min(paneUv.x,1.-paneUv.x));
   float recess=.36+.64*top*side;
   float reveal=mix(recess,1.,curtain);
   vec3 interior=mix(vec3(.012,.016,.022),vec3(.065,.093,.139),seesSky);
   ambientGlass=mix(ambientGlass,interior*(.62+.76*room.y)*reveal,focus);
   float sill=1.-smoothstep(.02,.045+aa.y,abs(f.y-low.y+.04));
   albedo*=1.+.35*sill*coverage.x*openWall*focus*sunlit*(1.-curtain);
   blind=vec3(.21,.18,.15)*focus*sunlit*room.z*(1.-.70*curtain)*(1.-grazing)*reveal;
  }
  // Resolve groups of bays between individual windows and the block average.
  vec2 groupSize=vec2(2.+floor(stableSeed*3.),3.);
  vec2 width=aa/groupSize;
  float groupWeight=(1.-focus)*(1.-smoothstep(.2,.68,max(width.x,width.y)))*sunlit;
  if(groupWeight>0.){
   vec2 zone=cell/groupSize,local=fract(zone);
   vec2 fade=smoothstep(vec2(0.),width,min(local,1.-local));
   float value=facadeHash(floor(zone)+vec2(stableSeed*29.,stableSeed*67.));
   float contrast=(value-.5)*fade.x*fade.y;
   float band=1.-smoothstep(.03,.08+width.y,abs(local.y-.5));
   albedo*=1.+.55*(contrast-.35*band)*groupWeight;
   ambientGlass*=1.+.55*contrast*groupWeight;
  }
  #endif
  // Reduce sky exposure near the street and limit reflectance of bright paint.
  float sky=smoothstep(0.,46.,facadeUv.y);
  float brightPaint=smoothstep(.55,.96,max(max(tint.r,tint.g),tint.b));
  albedo*=mix(vec3(1.),mix(vec3(.81,.70,.62),vec3(1.,.94,.90),sky)*(1.-.39*brightPaint),sunlit);
  // Downward reflections see warmer ground and neighboring buildings.
  ambientGlass*=mix(vec3(1.42,.94,.80),vec3(1.),seesSky)*mix(.73,1.,sky);
  emission+=glass*ambientGlass*(.45+1.2*grazing)*sunlit;
  albedo=mix(albedo,albedo*.06+vec3(.008,.011,.015)+blind,glass);
  #ifndef EARTH_MOBILE_BUILDINGS
  // Integrate a vertical pier at each group boundary. Subtract its mean
  // coverage so unresolved bays converge to the original wall brightness.
  float span=groupSize.x+curtain;
  float w=aa.x/span,radius=.16/span;
  float offset=abs(fract(cell.x/span+.5)-.5);
  float pier=clamp(radius+.5*w-offset,0.,min(w,2.*radius))/w;
  float relief=(pier-2.*radius)*(1.-smoothstep(.24,.75,w))*sunlit;
  float trim=1.+relief*mix(1.34,.38,stableSeed)*(1.-.36*focus);
  albedo*=trim;
  emission*=trim;
  #endif
  float darkness=nightWeight(worldKm)*lightsEnabled;
  if(darkness>0.){
   vec3 wallEye=vec3(dot(eye,cross(normal,radial)),dot(eye,radial),dot(eye,normal));
   float occupancySeed=stableSeed;
   #ifdef EARTH_EXTERIOR_LIGHTS
   // Merged footprints share a facade finish but have independent occupants.
   if(regionalNight>0.)occupancySeed=facadeHash(floor(footprintCenter.xy*32768.+.5)*.00127);
   #endif
   // Guest rooms do not share an office floor's light switch.
   float office=curtain*step(1.,abs(facadeUv.w-1.5));
   vec3 lamps=facadeLamps(cell,occupancySeed,office,paneMask,area.x*area.y,resolved,radial,sunDirection,paneUv,footprint,wallEye);
   #ifdef EARTH_LOCAL_LIGHTS
   float boost=nightRadiance*5.4*smoothstep(.35,2.,distance);
   #ifdef EARTH_EXTERIOR_LIGHTS
   float close=regionalNight*(1.-smoothstep(3.,8.,distance));
   float tall=smoothstep(8.,23.,facadeUv.y+facadeUv.z);
   float home=facadeHash(vec2(78.7,39.1)*occupancySeed);
   float room=facadeHash(vec2(24.,17.)*occupancySeed+floor(cell*vec2(.5,1.)));
   float occupied=mix(.009,1.,smoothstep(.60,.97,.52*home+.48*room));
   occupied=mix(occupied,.20+.8*occupied,curtain);
   float dim=close*mix(.42,1.,smoothstep(.18,1.08,distance));
   lamps*=mix(1.,occupied,dim*(1.-.72*tall))*(1.-.63*regionalNight*(1.-tall));
   boost*=1.-.72*close*(1.-.68*tall);
   boost*=1.-.49*tall*(1.-resolved);
   #endif
   lamps*=1.+boost;
   #ifdef EARTH_EXTERIOR_LIGHTS
   // A tenant can light an entrance. Reserve tower lighting for large hotel complexes.
   if(facadeUv.w>.5 && regionalNight>0.){
    float style=facadeHash(vec2(83.,41.)*occupancySeed);
    vec3 colour=mix(vec3(1.,.46,.17),vec3(.38,.67,1.),smoothstep(.5,.94,style));
    float entry=clamp(.5+(2.4-abs(facadeUv.y-5.5))/filterWidth,0.,min(1.,4.8/filterWidth));
    float accent=entry*(facadeUv.w>2.5?.38:.16);
    if(abs(facadeUv.w-2.)<.5){
     // Integrate a light strip across a whole pixel, even on oblique walls.
     float period=8.8+7.7*style, w=aa.x*bay/period;
     float a=facadeUv.x/period-.5*w,b=a+w;
     float rib=((floor(b)-floor(a))*.055+min(fract(b),.055)-min(fract(a),.055))/w;
     float crown=clamp(.5+(cap+1.36-depth)/filterWidth,0.,min(1.,1.36/filterWidth));
     float direct=smoothstep(72.,150.,facadeUv.y+depth);
     float upper=1.-smoothstep(0.,15.,depth);
     float wash=direct*(.042+3.48*rib)+.085*upper*upper;
     colour=mix(colour,vec3(1.44,.39,.08),.76*direct);
     accent+=wash+(.16+.88*style)*crown;
    }
    lamps+=colour*accent*regionalNight;
   }
   #endif
   #endif
   emission+=lamps*openWall*localLights(distance)*mix(.10,.41,smoothstep(.02,.6,citySignal(worldKm)))*darkness;
  }
 }
 #if defined(EARTH_LAMP_SPILL) && !defined(EARTH_WATER_CAPTURE)
 if(lampUv.w>0. && roof<.5 && facadeUv.y<20. && distance<1.2){
  vec2 uv=lampUv.xy+vec2(dot(localMeters,lampEast),-dot(localMeters,lampNorth))*lampUv.z;
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  if(edge<.5){
   vec2 facing=vec2(dot(normal,lampEast),dot(normal,lampNorth));
   vec4 light=texture2D(lampField,uv);
   float incident=max(0.,dot(light.rb-light.ga,facing));
   float height=1.-smoothstep(0.,14.,abs(facadeUv.y-6.));
   float fade=(1.-smoothstep(.35,.5,edge))*(1.-smoothstep(.55,1.2,distance));
   emission+=albedo*vec3(.21,.125,.065)*(incident*height*fade*lampUv.w);
  }
 }
 #endif
 vec3 lit=emission+albedo*(surfaceAmbient(radial,normal,day,vec3(.035,.048,.075)+vec3(.19,.22,.26)*smoothstep(-.12,.18,day))+direct*diffuse);
 vec3 transmission;vec3 haze;
 #ifdef EARTH_MOBILE_BUILDINGS
 // Buildings fade out by 13 km, inside the terrain atlas's 192 km range.
 haze=vec3(0.);transmission=vec3(1.);
 if(aerialViewEnabled>.5)haze=cachedAerial(delta/max(distance,.0001),distance,transmission);
 #else
 #if EARTH_VERTEX_AERIAL == 1
 // On bounded building batches, interpolated atmosphere remains accurate
 // across city-scale distances; blend to the exact path farther away.
 if(aerialVertexAllowed>.5 && distance<8.){
  transmission=vertexTransmission;haze=vertexHaze;
  if(distance>7.5){
   vec3 exactTransmission;vec3 exactHaze=aerialPerspective(cameraKm,delta/max(distance,.0001),distance,exactTransmission);
   float blend=smoothstep(7.5,8.,distance);
   transmission=mix(transmission,exactTransmission,blend);haze=mix(haze,exactHaze,blend);
  }
 }else
 #endif
 {haze=aerialPerspective(cameraKm,delta/max(distance,.0001),distance,transmission);}
 #endif
 #ifdef EARTH_LOCAL_LIGHTS
 haze+=cityAir(nightMap,lightsEnabled*regionalNight,delta/max(distance,.0001),distance);
 #endif
 #ifdef EARTH_WATER_CAPTURE
 vec3 reflectedLight=max(vec3(0.),lit*transmission+haze);
 gl_FragColor=vec4(sqrt(reflectedLight/(1.+reflectedLight)),.5+.5*clamp(log2(max(1.,1./gl_FragCoord.w))/13.,0.,1.));
 #else
 gl_FragColor=vec4(displayColor(lit*transmission+haze),fade);
 #endif
}`;

    // Resolve the nearest wall before blending so overlapping towers fade only once.
    const masks = new WeakMap<BuildingMesh, Mesh<BuildingGeometry, ShaderMaterial>>();
    const center = new THREE.Vector3();
    function updateFade(mesh: BuildingMesh, material: BuildingMaterial, fade: number, state: BuildingState) {
        const { center: offset, radius } = mesh.geometry.boundingSphere!;
        const distance = center.addVectors(state.tile.center, offset).distanceTo(map.camera.position);
        const gap: import("three").Vector4 = material.uniforms.edgeGap.value;
        const edges = foundations.get(mesh.geometry)?.edges;
        const blend = fade > 0 && distance - radius < 13000 &&
            (fade < 1 || distance + radius > 8000 ||
                (distance + radius > 500 && gap.dot(edges ?? gap) > 0));
        // Chunks share a render queue, but only fading chunks need a depth draw.
        material.transparent = blend || (state.frame === map.frameNumber && material.transparent);
        state.frame = map.frameNumber;
        let mask = masks.get(mesh);
        if (blend && !mask) {
            state.depth ??= new THREE.ShaderMaterial({
                transparent: true,
                colorWrite: false,
                vertexColors: true,
                vertexShader: vertex,
                defines: { EARTH_VERTEX_AERIAL: 0 },
                uniforms: {
                    tileOrigin: material.uniforms.tileOrigin,
                    edgeGap: material.uniforms.edgeGap
                },
                fragmentShader: `#include <logdepthbuf_pars_fragment>
varying vec2 boundaryUv;
varying vec3 footprintCenter;
varying vec3 localMeters;
void main(){
 if(any(lessThan(boundaryUv,vec2(0.)))||any(greaterThan(boundaryUv,vec2(1.)))||length(localMeters)>=13000.)discard;
 if(footprintCenter.z<=0. && length(localMeters)>=1500.)discard;
 #include <logdepthbuf_fragment>
 gl_FragColor=vec4(0.);
}`
            });
            mask = new THREE.Mesh(mesh.geometry, state.depth);
            mask.renderOrder = mesh.renderOrder - 1;
            masks.set(mesh, mask);
            mesh.add(mask);
        }
        if (mask) mask.visible = blend;
    }

    return {
        create(tile: import("@xyzmaps/harp-mapview").Tile) {
            const material = new THREE.ShaderMaterial({
                vertexShader: vertex,
                fragmentShader: fragment,
                vertexColors: true,
                defines: {
                    ATMOSPHERE_STEPS: 6,
                    ...(spill ? { EARTH_LAMP_SPILL: 1 } : {}),
                    ...(compact ? { EARTH_MOBILE_BUILDINGS: 1 } : {}),
                    ...(exterior ? { EARTH_EXTERIOR_LIGHTS: 1 } : {}),
                    EARTH_VERTEX_AERIAL: vertexAerial ? 1 : 0,
                    ...(environment.localLights ? { EARTH_LOCAL_LIGHTS: 1 } : {})
                },
                uniforms: {
                    ...sky.uniforms,
                    ...environment.uniforms,
                    ...spill,
                    ...roof.uniforms(),
                    tileOrigin: { value: tile.center.clone() },
                    tileFade: { value: 0 },
                    edgeGap: { value: new THREE.Vector4(0, 0, 0, 0) },
                    aerialVertexAllowed: { value: 0 }
                } satisfies BuildingUniforms & ShaderMaterial["uniforms"]
            }) as BuildingMaterial;
            material.userData.earthBuilding = {
                tile,
                start: performance.now()
            } satisfies BuildingState;
            return material;
        },
        update(tile: import("@xyzmaps/harp-mapview").Tile, material: BuildingMaterial, version: number | string, knownMesh: BuildingMesh, approaching: boolean, arrivals: Map<number, number>, now = performance.now(), zoomLevel = map.zoomLevel) {
            const state: BuildingState | undefined = material.userData.earthBuilding;
            if (!state) return;
            const mesh =
                knownMesh ||
                (tile.objects as BuildingMesh[]).find((o) => o.material === material && o.isMesh) ||
                (tile.objects as BuildingMesh[]).find((o) => o.isMesh);
            if (mesh) bindRoof(tile, material, mesh);
            const geometry = mesh?.geometry;
            if (geometry) updateFoundations(tile, geometry, version);
            // Keep the original duration through a reversal or stop.
            const progress = arrival(state, now, approaching);
            const fade =
                progress *
                Math.min(1, Math.max(0, (zoomLevel - 12.4) / 0.8));
            material.uniforms.tileFade.value = fade;
            const edges: import("three").Vector4 = material.uniforms.edgeGap.value;
            if (arrivals?.size && progress > 0) {
                const { column: x, row: y } = tile.tileKey;
                const gap = (dx: number, dy: number) => {
                    const neighbor = arrivals.get((y + dy) * N + ((x + dx + N) % N)) ?? 1;
                    return Math.max(0, 1 - neighbor / progress);
                };
                edges.set(gap(-1, 0), gap(0, -1), gap(1, 0), gap(0, 1));
            } else edges.set(0, 0, 0, 0);
            if (geometry?.boundingSphere && map.camera) updateFade(mesh, material, fade, state);
            if (exterior && mesh && geometry?.attributes.foundationHeight) {
                const u = environment.uniforms;
                const visible = fade > 0 && u.lightsEnabled.value > 0 && u.regionalNight.value > 0 &&
                    tile.center.dot(sky.uniforms.sunDirection.value) < .026 * tile.center.length();
                let update = fixtures.get(mesh);
                if (!update && visible) {
                    const data = mesh.userData as { feature?: { objInfos?: { fixtures?: Uint16Array }[] } };
                    const records = data.feature?.objInfos?.[0]?.fixtures;
                    if (records?.length) {
                        state.exterior ??= exteriorMaterial(THREE, material, ground);
                        update = mountFixtures(THREE, mesh, state.exterior, records, ground, tile.tileKey);
                        fixtures.set(mesh, update);
                    }
                }
                update?.(geometry.attributes.foundationHeight, visible);
            }
            if (progress < 1) map.update();
        }
    };
}
export { createStyle, arrival };
