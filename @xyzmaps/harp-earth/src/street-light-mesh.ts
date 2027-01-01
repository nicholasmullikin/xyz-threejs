import { pavement, type surfaceMaterial } from "./surface-material.ts";
import { fixtureShader } from "./lamp-coverage.ts";
import { districtTint, lampColor } from "./lamp-color.ts";
import type { GeoCoordinatesLike } from "@xyzmaps/harp-geoutils";
// Two quads per fixture draw a soft ground pool and the visible luminaire.
// Depth testing lets intervening buildings, terrain and trees hide the light.
const vertex = `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 base;attribute vec4 slopeSeed;
uniform vec3 east,north,up;
uniform float viewportHeight,fade;
#ifdef EARTH_LIT_SURFACE
varying vec2 groundUv;
uniform float tileScale;
#endif
varying vec2 disc;varying float source,weight;varying vec3 lamp;
${lampColor}
#ifdef MAPPED_LAMPS
${fixtureShader}
#endif
void main(){
    source=position.z;disc=position.xy;
    float seed=slopeSeed.z;
    lamp=lampColor(slopeSeed.w,seed);
    vec3 anchor=(modelMatrix*vec4(0.,0.,0.,1.)).xyz;
    vec3 p=anchor+base.xyz;
    float distance=length(p);
    #ifdef SITE_LIGHTS
    lamp=mix(vec3(1.,.77,.35),vec3(.92,1.,.83),smoothstep(.27,.85,slopeSeed.w+.32*seed));
    if(base.w==2.)lamp=vec3(.85,.94,1.);
    bool bank=base.w==2167.,aisle=bank||base.w==0.;
    if(aisle)lamp=mix(lamp,vec3(1.,.79,.33),bank?.72:.26);
    weight=fade*(1.-smoothstep(3100.,6100.,distance))*(.65+.67*seed);
    float road=mod(base.w,4.);
    bool airfield=base.w>=2164. && base.w<=2166.,marker=airfield && base.w<2166.;
    bool signal=base.w>=1804. && base.w<2164.,curb=base.w>=364. && base.w<1804.,local=curb && road==1.;
    bool car=base.w>2. && base.w<364.;
    vec2 travel=vec2(0.);
    if(airfield){
        lamp=base.w==2164.?vec3(1.,.94,.79):base.w==2165.?vec3(.025,.91,.54):vec3(.78,.9,1.);
        float power=marker?(base.w==2164.?2.3:.60)*mix(1.,2.6,smoothstep(700.,2200.,distance)):3.1;
        weight=fade*(1.-smoothstep(3900.,8200.,distance))*(.84+.32*seed)*
            (source>.5?power:marker?.35:.93);
    }else if(signal){
        float heading=radians(base.w-1804.);
        vec2 stop=vec2(cos(heading),sin(heading));
        vec2 view=vec2(dot(p,east),dot(p,north))/max(distance,1.);
        float red=dot(stop,view),green=dot(vec2(-stop.y,stop.x),view);
        lamp=mix(vec3(.023,.95,.41),vec3(1.,.043,.011),smoothstep(-.18,.18,red-green));
        weight*=smoothstep(.36,.94,max(red,green))*(source>.5?1.98:.52);
    }else if(car){
        float heading=radians(base.w-183.);
        travel=vec2(cos(heading),sin(heading));
        float facing=-dot(p,east*travel.x+north*travel.y)/max(distance,1.);
        if(source>.5){
            lamp=mix(vec3(1.,.036,.008),vec3(.86,.95,1.),smoothstep(-.16,.16,facing));
            weight*=mix(4.7,4.2,smoothstep(-.16,.16,facing));
            weight*=(.032+1.32*smoothstep(.34,.98,abs(facing)))*(.25+1.65*seed*seed);
        }else{
            lamp=vec3(1.,.73,.42);
            weight*=4.4;
        }
        weight*=1.-smoothstep(1800.,3900.,distance);
    }else if(curb){
        float heading=radians(floor((base.w-364.)*.25));
        travel=vec2(cos(heading),sin(heading));
        float variation=fract(seed*11.17);
        weight*=(local?.073:road==2.?.23:road==3.?.47:.79)*(.71+.84*seed*seed)*(1.-smoothstep(1950.,4700.,distance));
        weight*=(source>.5?1.04:.77)*(.72+1.22*variation*variation*variation);
        lamp=lampColor(slopeSeed.w,seed);
        if(source<.5){
            vec3 ground=mix(vec3(1.,.68,.21),vec3(.88,1.,.6),smoothstep(.2,.84,slopeSeed.w));
            lamp=mix(lamp,ground,.65);
        }else if(!local){
            weight*=.7+.98*smoothstep(.72,.97,seed);
            lamp=mix(lamp,mix(vec3(1.,.53,.14),vec3(.85,.97,1.),smoothstep(.38,.56,slopeSeed.w+.18*(seed-.5))),.46);
        }
        if(!local)lamp=mix(lamp,vec3(1.,.50,.09),source>.5?.26:.40);
        #ifdef MAPPED_LAMPS
        weight*=1.-.95*resolvedFixtures(p);
        #endif
    }else weight*=base.w==2.?(source>.5?1.35:.9):base.w==1.?1.:source>.5?.69:.46;
    #elif defined(RESOLVED_FIXTURES)
    weight=fade*base.w*(1.-smoothstep(1050.,3450.,distance));
    #else
    weight=fade*(1.-smoothstep(1000.,1750.,distance));
    #endif
    // Cutoff fixtures hide the bulb from above. Pavement remains visible.
    float above=smoothstep(.05,.8,-dot(p,up)/max(distance,1.));
    vec4 mv;
    if(source<.5){
        weight*=mix(.97,1.30,above);
        #ifdef RESOLVED_FIXTURES
        // Foreshortening can compress the pavement pool into a single row.
        // Estimate its short radius in pixels on the local terrain tangent.
        #ifdef SITE_LIGHTS
        // Overlapping downlights along parking aisles fill the space between rows.
        float radius=marker?4.5:airfield?42.:signal?6.:car?5.:(curb?(local?11.:road==2.?14.:19.):aisle?35.:18.)+6.*seed;
        if(aisle)weight*=1.68;
        if(bank)weight*=mix(1.25,2.44,smoothstep(140.,930.,distance));
        if(base.w==1.)weight*=.62;
        weight*=car?.46:(2.4+1.35*smoothstep(700.,2300.,distance))*(1.-.46*above);
        #else
        float radius=10.+2.*seed;
        #endif
        vec2 d=disc*radius;
        #ifdef SITE_LIGHTS
        // The lamp throws along the road and a little inwards from the curb.
        vec2 across=vec2(-travel.y,travel.x);
        if(curb)d=travel*(d.x*1.92)+across*(d.y*.68+(local?2.8:4.8));
        // The headlamps light pavement ahead of a queued car even from behind.
        if(car)d=travel*(disc.x*8.)+across*(disc.y*3.25);
        #endif
        vec2 axis=vec2(dot(p,east),dot(p,north));
        float incidence=abs(dot(p,up)-dot(axis,slopeSeed.xy));
        #ifdef SITE_LIGHTS
        if(curb)radius*=length(vec2(1.92*dot(travel,axis),.68*dot(across,axis)))/max(1.,length(axis));
        #endif
        float pixels=.5*radius*viewportHeight*projectionMatrix[1][1]*incidence/max(dot(p,p),1.);
        // Widen along the view only, conserving integrated light. Bound
        // the footprint at grazing angles where the tangent is approximate.
        float stretch=clamp(2./max(pixels,.8),1.,2.5);
        float axis2=dot(axis,axis);
        float expansion=(stretch-1.)/max(axis2,1.);
        d+=axis*(expansion*dot(axis,d));
        weight/=1.+expansion*axis2;
        #ifdef SITE_LIGHTS
        if(car)d+=travel*6.5;
        #endif
        #else
        vec2 d=disc*(6.+2.*seed);
        #endif
        #ifdef EARTH_LIT_SURFACE
        groundUv=.5+(vec2(dot(base.xyz,east),dot(base.xyz,north))+d)*tileScale;
        #endif
        p+=d.x*east+d.y*north+up*(dot(d,slopeSeed.xy)+.25);
        mv=viewMatrix*vec4(p,1.);
    }else{
        #ifdef RESOLVED_FIXTURES
        weight*=mix(1.,.52,above)*2.5;
        #else
        weight*=mix(1.,.26,above);
        #endif
        #ifdef SITE_LIGHTS
        mv=viewMatrix*vec4(p+up*(marker?.65:airfield?14.:signal?5.3:car?1.05:(base.w==2.?5.:local?5.8:9.)+2.*seed),1.);
        #else
        mv=viewMatrix*vec4(p+up*(5.6+1.8*seed),1.);
        #endif
        // Below one pixel conserve apparent energy as the glow shrinks.
        float metresPerPixel=2.*max(1.,-mv.z)/(projectionMatrix[1][1]*viewportHeight);
        #ifdef SITE_LIGHTS
        float radius=marker?max(.27,4.13*metresPerPixel):signal?max(.47,3.45*metresPerPixel):car?max(.8,3.9*metresPerPixel):max(1.32,4.1*metresPerPixel);
        weight*=min(1.32,(signal?10.:car?11.:22.)/(radius*radius));
        #else
        float radius=max(.85,1.5*metresPerPixel);
        weight*=min(1.,.95/(radius*radius));
        #endif
        mv.xy+=disc*radius*(.76+.15*seed);
    }
    gl_Position=projectionMatrix*mv;
    #include <logdepthbuf_vertex>
}`;
const fragment = `
#include <logdepthbuf_pars_fragment>
#ifdef EARTH_LIT_SURFACE
varying vec2 groundUv;
#endif
varying vec2 disc;varying float source,weight;varying vec3 lamp;
void main(){
    float r2=dot(disc,disc);
    if(r2>1. || weight<.002)discard;
    #include <logdepthbuf_fragment>
    #ifdef RESOLVED_FIXTURES
    // Irradiance on a horizontal surface from a fixture about half a pool radius above it.
    float pool=.105*(1.-smoothstep(.5,1.,r2))*pow(1.+4.*r2,-1.5);
    #else
    float pool=.13*exp(-3.6*r2);
    #endif
    float intensity=source>.5?(.19*exp(-5.*r2)+.36*exp(-30.*r2)+.55*exp(-8.*r2-27.*r2*r2)):pool;
    vec3 light=lamp*intensity*weight;
    #ifdef EARTH_LIT_SURFACE
    if(source<.5)light*=groundReturn(groundUv);
    #endif
    #ifdef SITE_LIGHTS
    // Screen blending accumulates 1-exp(-sum(light)) without an HDR target.
    gl_FragColor=vec4(1.-exp(-mix(1.14,1.8,source)*light),1.);
    #else
    gl_FragColor=vec4(mix(light,1.-exp(-1.13*light),.46-.24*source),1.);
    #endif
}`;
function streetLightMesh(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, height: ReturnType<typeof import("./elevation").createElevation>["terrainHeight"], capacity: number, uniforms: Record<string, import("three").IUniform>, resolved: boolean | "site" = false,
    ground?: { surface: ReturnType<typeof surfaceMaterial>; key: import("@xyzmaps/harp-mapview").Tile["tileKey"] }) {
    const tileScale = { value: 0 };
    const anchor = new THREE.Vector3(),
        up = new THREE.Vector3(),
        east = new THREE.Vector3(),
        north = new THREE.Vector3();
    const g = new THREE.InstancedBufferGeometry(),
        corners = [],
        indices = [];
    for (const l of [0, 1]) {
        corners.push(-1, -1, l, 1, -1, l, 1, 1, l, -1, 1, l);
        const i = l * 4;
        indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
    g.setIndex(indices);
    const bases = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
        THREE.DynamicDrawUsage
    );
    const slopes = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
        THREE.DynamicDrawUsage
    );
    g.setAttribute("base", bases);
    g.setAttribute("slopeSeed", slopes);
    interface Fixture {
        world: import("three").Vector3;
        version?: number | string;
        latitude: number;
        step: number;
        e: number;
        n: number;
        seed: number;
        district: number;
    }
    const sampled = new WeakMap<Uint16Array, Map<number, Fixture>>(), target = new THREE.Vector3(), normal = new THREE.Vector3();
    const clamp = (s: number) => Math.max(-1.5, Math.min(1.5, s));
    function update(points: { mx: number; my: number; index: number; id: number; weight?: number; record: Uint16Array }[], center: GeoCoordinatesLike, versions: ReadonlyMap<number, number | string>, dirty = 0xffff) {
        map.projection.projectPoint(center, anchor);
        if (ground) tileScale.value = 2 ** ground.key.level / (2 * Math.PI * Math.hypot(anchor.x, anchor.y));
        up.copy(anchor).normalize();
        east.set(-up.y, up.x, 0).normalize();
        north.crossVectors(up, east);
        for (let i = 0; i < points.length; i++) {
            const { mx, my, record, index, id } = points[i];
            let page = sampled.get(record);
            if (!page) sampled.set(record, page = new Map<number, Fixture>());
            const version = versions.get(id);
            let fixture = page.get(index);
            const refresh = !fixture || fixture.version !== version;
            if (!fixture) {
                const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180 / Math.PI;
                fixture = {
                    world: new THREE.Vector3(), latitude, e: 0, n: 0,
                    step: 3 / (40075016.68558 * Math.cos(latitude * Math.PI / 180)),
                    district: districtTint(mx, my),
                    seed: ((Math.imul(Math.floor(mx * 1e8), 1597334677) ^
                        Math.imul(Math.floor(my * 1e8), 3812015801)) >>> 0) / 4294967296
                };
                page.set(index, fixture);
            } else if (dirty !== 0xffff && resolved === "site") {
                // The three terrain samples can straddle the edge of a dirty cell.
                // Site records retain the same order and anchor across terrain revisions.
                const x = record[index] >> 14, y = record[index+1] >> 14;
                const step = fixture.step * 16384 * 65536;
                const mask = 1 << (x + 4*y);
                if (!(dirty & mask) && (record[index] + .5 + step < (x+1)*16384) &&
                    (record[index+1] + .5 - step >= y*16384)) {
                    fixture.version = version;
                    continue;
                }
            }
            if (refresh) {
                const h = height.atMercator(mx, my, normal), d = fixture.step;
                map.projection.projectPoint({latitude: fixture.latitude, longitude: mx * 360 - 180, altitude: h}, fixture.world);
                const cosine = normal.dot(up);
                // Survey heights and steep terrain still need finite differences.
                fixture.e = clamp(Math.abs(cosine) > .65 ? -normal.dot(east) / cosine : (height.atMercator((mx + d) % 1, my) - h) / 3);
                fixture.n = clamp(Math.abs(cosine) > .65 ? -normal.dot(north) / cosine : (height.atMercator(mx, my - d) - h) / 3);
                fixture.version = version;
            }
            target.subVectors(fixture.world, anchor);
            bases.setXYZW(i, target.x, target.y, target.z, points[i].weight ?? 1);
            slopes.setXYZW(i, fixture.e, fixture.n, fixture.seed, fixture.district);
        }
        g.instanceCount = points.length;
        for (const a of [bases, slopes]) {
            a.clearUpdateRanges();
            if (points.length) a.addUpdateRange(0, a.itemSize * points.length);
            if (points.length) a.needsUpdate = true;
        }
    }
    const mat = new THREE.ShaderMaterial({
        uniforms: {
            ...uniforms,
            ...ground?.surface.uniforms(),
            tileScale,
            east: { value: east },
            north: { value: north },
            up: { value: up }
        },
        defines: resolved ? { RESOLVED_FIXTURES: 1, ...(ground ? { EARTH_LIT_SURFACE: 1 } : {}), ...(resolved === "site" ? { SITE_LIGHTS: 1 } : {}), ...(uniforms.fixtureField ? { MAPPED_LAMPS: 1 } : {}) } : {},
        vertexShader: vertex,
        fragmentShader: (ground ? pavement(ground.surface) : "") + fragment,
        side: THREE.DoubleSide,
        transparent: true,
        blending: resolved === "site" ? THREE.CustomBlending : THREE.AdditiveBlending,
        blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor,
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        depthTest: true,
        depthWrite: false
    });
    const mesh = new THREE.Mesh(g, mat);
    ground?.surface.bind(mesh, mat, ground.key);
    Object.assign(mesh, { anchor });
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    map.mapAnchors.add(mesh);
    return {
        update,
        dispose() {
            map.mapAnchors.remove(mesh);
            mesh.removeFromParent();
            g.dispose();
            mat.dispose();
        }
    };
}
export { streetLightMesh };
