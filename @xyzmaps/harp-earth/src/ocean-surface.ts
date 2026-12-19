import { surfaceData } from "./render-types.ts";
type VisibleWater = ReadonlyMap<import("@xyzmaps/harp-mapview").Tile, {
    water?: number[];
    state?: { material: import("three").ShaderMaterial; from: {entry: {flatWater?: number[]}}; mix: number }
}>;
import * as waterReflectionsModule from "./water-reflections.ts";
import * as waterLightingModule from "./water-lighting.ts";
import * as skyViewModule from "./sky-view.ts";
import * as environmentModule from "./environment.ts";
import * as atmosphereModule from "./atmosphere.ts";
// Apply wind and sky reflections only where both the DEM and the complete,
// native-resolution satellite image independently confirm featureless open sea.
import { SIZE, makeSlopes } from "./ocean-spectrum.ts";
const { glsl: atmosphere } = atmosphereModule;
const { glsl: environment } = environmentModule;
const { coordinates: skyView } = skyViewModule;
const MAX_DISTANCE = 36,
    MIN_DISTANCE = 2;

const fragment = `precision highp float;
#include <logdepthbuf_pars_fragment>
varying vec2 tileUv;
vec3 worldKm;varying vec3 localMeters;
uniform sampler2D oceanSlope;
uniform vec3 oceanUv,oceanAlbedo;
uniform float oceanBandBlend,oceanRange;

${atmosphere}
${environment}
${skyView}
${waterLightingModule.glsl}
${waterReflectionsModule.planarSampling}
vec2 oceanBand(vec2 wave,vec2 shift,vec2 group){
 vec2 coeff=gravityWaveSlopes(oceanSlope,wave,shift,group,vec2(.36,.24));
 #ifdef EARTH_WATER_MODEL
 coeff*=sqrt(waterWind/.45);
 #endif
 #ifdef EARTH_WATER_BODY
 vec2 capillary=wave*19.+group.yx*2.+cloudTime*vec2(.043,-.019);
 vec2 span=fwidth(capillary);
 float pixel=max(span.x,span.y);
 if(pixel<.18)coeff+=(texture2D(oceanSlope,capillary).ba-.5)*.17*sqrt(waterWind)*(1.-smoothstep(.035,.18,pixel));
 #endif
 return coeff;
}
vec3 waveNormal(vec3 up){
 vec2 wave=tileUv*oceanUv.x+oceanUv.yz;
 vec2 shift=cloudTime*vec2(.011,.003),group=waveGroupPhase(worldKm);
 vec2 coeff=oceanBand(wave,shift,group);
 if(oceanBandBlend>.001)coeff=mix(coeff,oceanBand(wave*2.,shift,group),oceanBandBlend);
 vec3 east=normalize(vec3(-up.y,up.x,0.));
 #ifdef EARTH_WATER_BODY
 return normalize(up+east*coeff.x+cross(up,east)*coeff.y+waterSwell(worldKm,up,.055,group));
 #else
 return normalize(up+east*coeff.x+cross(up,east)*coeff.y);
 #endif
}
vec3 oceanLight(vec3 surface,vec3 up,vec3 view,vec3 direct,float day){
 vec3 n=waveNormal(up),r=reflect(-view,n),sky,unused;
 r=normalize(r+up*max(0.,.01-dot(r,up)));
 sampleSkyView(r,sky,unused);
 #ifdef EARTH_WATER_DEBUG
 return vec3(.04,.45,1.);
 #endif
 #ifdef EARTH_WATER_MODEL
 vec2 footprint=fwidth(tileUv*oceanUv.x)*(128.*mix(1.,2.,oceanBandBlend));
 float unresolved=smoothstep(.4,2.,max(footprint.x,footprint.y));
 vec3 body=vec3(.0012,.0038,.0085)*(.015+smoothstep(-.12,.4,day));
 #ifdef EARTH_WATER_CLOUDS
 sky=reflectedClouds(sky,r,waterRoughness(unresolved,waterWind));
 #endif
 #ifdef EARTH_WATER_PLANAR
 sky=reflectedShore(sky,worldKm,r,waterWind);
 #endif
 return waterRadiance(body,sky,n,view,up,direct,day,unresolved,waterWind,vec2(1.));
 #else
 float nv=clamp(dot(view,n),.02,1.),nl=max(0.,dot(n,sunDirection));
 // Schlick Fresnel for air/water (IOR 1.333). Mips remove subpixel waves;
 // a finite GGX lobe retains their aggregate contribution to the sun glint.
 float fresnel=.0204+.9796*pow(1.-nv,5.);
 vec3 h=normalize(sunDirection+view);
 float nh=max(0.,dot(n,h)),vh=max(.001,dot(view,h));
 const float alpha=.155,alpha2=alpha*alpha,k=.5*alpha;
 float denom=nh*nh*(alpha2-1.)+1.;
 float distribution=alpha2/(3.14159*denom*denom);
 float visibility=.25/max(.001,mix(nv,1.,k)*mix(nl,1.,k));
 float glint=distribution*visibility*(.0204+.9796*pow(1.-vh,5.))*nl;
 vec3 deepWater=vec3(.0012,.0038,.0085)*(.015+smoothstep(-.12,.4,day));
 return mix(deepWater,sky*.58,fresnel)+direct*glint*.47*smoothstep(.0,.055,day);
 #endif
}
void main(){
 worldKm=cameraKm+localMeters*.001;
 #include <logdepthbuf_fragment>
 vec3 up=normalize(worldKm),surface=up*planetRadius,delta=surface-cameraKm;
 float distance=length(delta),day=dot(up,sunDirection);
 vec3 dir=delta/max(.00001,distance),direct=sunlight(surface)*cloudShadow(surface);
 vec3 lit=photographicReflectance(oceanAlbedo,day)*(surfaceAmbient(up,up,day,vec3(.025)+vec3(.28,.34,.43)*smoothstep(-.12,.18,day))+direct*photoDiffuse(day,max(0.,day)));
 float weight=(1.-smoothstep(oceanRange*.45,oceanRange,distance))*smoothstep(0.,2.,oceanRange);

 if(weight>.001 && skyViewEnabled>.5) lit=mix(lit,oceanLight(surface,up,-dir,direct,day),weight);
 vec3 transfer,haze=aerialPerspective(cameraKm,dir,distance,transfer);
 gl_FragColor=vec4(displayColor(lit*transfer+haze),1.);
}`;

// Whole numbers of periods around Earth close at the date line. Blend two
// adjacent octaves with latitude to keep the physical wavelength consistent.
// Reducing the tile origin modulo 1 on the CPU preserves sub-metre precision.
function waveTransform(key: import("@xyzmaps/harp-geoutils").TileKey, band: number, out: import("three").Vector3) {
    const scale = 2 ** (18 + band - key.level);
    return out.set(scale, (key.column * scale) % 1, (-(key.row + 1) * scale) % 1);
}
function certifiedRange(visible: VisibleWater, samples: import("./imagery-coverage").CoverageSample[], camera: import("three").PerspectiveCamera) {
    let km = MAX_DISTANCE;
    for (const [tile, info] of visible) {
        if (info.water) continue;
        const bounds = tile.boundingBox;
        if (!bounds) return 0;
        km = Math.min(km, bounds.distanceToPoint(camera.position) * 0.001);
        if (km <= MIN_DISTANCE) return 0;
    }
    for (const s of samples) if (!visible.get(s.tile)?.water) km = Math.min(km, s.depth / 1600);
    return km > MIN_DISTANCE ? km : 0;
}

function createOcean(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, lifetime: ReturnType<typeof import("./lifetime").createLifetime>, ready: { (): void; (): void; }) {
    let texture: import("three").DataTexture | undefined,
        building = false,
        range = 0,
        last = 0;
    function generate() {
        if (texture || building) return;
        building = true;
        const spectrum = makeSlopes();
        function advance() {
            const start = performance.now();
            do {
                const step = spectrum.next();
                if (!step.done) continue;
                texture = new THREE.DataTexture(step.value, SIZE, SIZE, THREE.RGBAFormat);
                texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
                texture.minFilter = THREE.LinearMipmapLinearFilter;
                texture.magFilter = THREE.LinearFilter;
                texture.generateMipmaps = true;
                texture.needsUpdate = true;
                building = false;
                ready();
                return;
            } while (performance.now() - start < 2);
            lifetime.timeout(advance, 0);
        }
        lifetime.timeout(advance, 0);
    }
    lifetime.own(() => texture?.dispose());
    return function update(visible: VisibleWater, samples: import("./imagery-coverage").CoverageSample[], enabled: boolean, now: number, terrainShader: string, stats: { oceanTiles: number; fading: number; }) {
        if (!enabled && !stats.oceanTiles) {
            range = 0;
            return;
        }
        stats.oceanTiles = 0;
        let wanted =
            enabled && map.zoomLevel >= 12 ? certifiedRange(visible, samples, map.camera) : 0;
        if (wanted && !texture) {
            generate();
            wanted = 0;
        }
        const dt = last ? Math.min(60, now - last) : 16;
        last = now;
        // Contract immediately at a coastline. Expand across newly confirmed
        // water over successive frames so fresh imagery never flashes.
        range = Math.min(wanted, range + (wanted - range) * Math.min(1, dt / 150));
        if (wanted - range > 0.05) stats.fading++;
        else range = wanted;
        const octave = Math.log2(Math.max(0.0625, Math.cos((map.target.latitude * Math.PI) / 180)));
        for (const [tile, info] of visible) {
            const state = info.state;
            if (!state) continue;
            const m = state.material;
            const water =
                info.water &&
                range > 0.01 &&
                tile.boundingBox.distanceToPoint(map.camera.position) < range * 1000;
            if (!water && !surfaceData(m).openSea) continue;
            surfaceData(m).openSea = !!water;
            const shader = water ? fragment : terrainShader;
            if (m.fragmentShader !== shader) {
                m.fragmentShader = shader;
                m.needsUpdate = true;
            }
            if (!water || !info.water) continue;
            stats.oceanTiles++;
            const u = m.uniforms;
            if (!u.oceanSlope) {
                u.oceanSlope = { value: texture };
                u.oceanRange = { value: 0 };
                u.oceanUv = { value: new THREE.Vector3() };
                u.oceanBandBlend = { value: 0 };
                u.oceanAlbedo = { value: new THREE.Vector3() };
            }
            waveTransform(tile.tileKey, Math.floor(octave), u.oceanUv.value as import("three").Vector3);
            u.oceanBandBlend.value = octave - Math.floor(octave);
            u.oceanRange.value = range;
            const albedo = u.oceanAlbedo.value as import("three").Vector3;
            const from = state.from.entry.flatWater || info.water;
            const to = info.water,
                blend = state.mix;
            for (let i = 0; i < 3; i++)
                albedo.setComponent(i, from[i] * (1 - blend) + to[i] * blend);
        }
    };
}
export { createOcean, certifiedRange, waveTransform };
