import type { BufferAttribute, ShaderMaterial, Vector3, Vector4 } from "three";
import type { BuildingMesh } from "./building-material";
import { pavement, type surfaceMaterial } from "./surface-material.ts";
import type { Tile } from "@xyzmaps/harp-mapview";

const varyings = `
varying vec3 tint,disc;
varying float gain,incident,shop,radius;
varying vec4 wall,vertical,eye;
#ifdef EARTH_LIT_SURFACE
varying vec4 surfaceEast,surfaceNorth;
#endif
`;

// Sparse, depth-tested sources. The optical width is angular, with an
// additional finite housing diameter at close range and a pixel filter.
const vertex = `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec4 viewport;
uniform vec3 tileOrigin,sunDirection;
uniform float tileFade,lightsEnabled,buildingLightBlend,regionalNight;
uniform sampler2D nightMap;
attribute float foundationHeight;
attribute vec4 fixture;
${varyings}
void main(){
    vec3 up=normalize(tileOrigin+position);
    #ifdef EARTH_LIT_SURFACE
    // The batch is centred on its z14 tile. Project view-space offsets into the same tile.
    float scale=16384./(6.283185307*length(tileOrigin.xy));
    vec3 east=normalize(vec3(-tileOrigin.y,tileOrigin.x,0.))*scale;
    vec3 north=cross(normalize(tileOrigin),east);
    surfaceEast=vec4(mat3(viewMatrix)*east,.5+dot(position,east));
    surfaceNorth=vec4(mat3(viewMatrix)*north,.5+dot(position,north));
    #endif
    vec3 p=position+up*(foundationHeight*10000.-999.5);
    vec4 mv=modelViewMatrix*vec4(p,1.);
    float range=max(.1,length(mv.xyz));
    eye=vec4(-mv.xyz/range,max(.05,-mv.z));
    wall=vec4(normalMatrix*normal,fixture.w*25.5);
    float focal=.5*viewport.w*projectionMatrix[1][1];
    float mpp=max(.01,eye.w/focal);
    vertical=vec4(mat3(viewMatrix)*up,mpp);
    float facing=dot(wall.xyz,eye.xyz);
    // A fixture projects beyond the wall. Do not cut a hole directly under the camera.
    float overhead=smoothstep(.2,.98,dot(vertical.xyz,eye.xyz));
    float visible=smoothstep(-.06-.36*overhead,.31-.32*overhead,facing)*(1.-.48*overhead);
    float falloff=1.-smoothstep(3900.,9300.,range);
    float night=(1.-smoothstep(-.12,.025,dot(up,sunDirection)))*lightsEnabled*regionalNight;
    vec2 uv=vec2(atan(up.y,up.x)/6.283185307+.5,asin(up.z)/3.14159265+.5);
    float city=smoothstep(.018,.38,texture2D(nightMap,uv).r);
    float exposure=mix(.54,1.,smoothstep(60.,490.,range))*min(1.15,2100./range);
    exposure*=mix(.95,.47,smoothstep(1250.,3350.,range));
    gain=fixture.x*4.86*falloff*exposure*night*tileFade*buildingLightBlend*mix(.09,1.,city);
    float tone=fixture.y,seed=fixture.z;
    shop=step(.999,fixture.x);
    tint=mix(vec3(1.,.66,.34),vec3(.99,.96,.84),smoothstep(.0,.39,tone));
    tint=mix(tint,vec3(.63,.91,1.),smoothstep(.49,.92,tone));
    tint.g*=.89+.23*seed;
    // Sparse coloured sources, independent of house brightness and lamp size.
    float spectral=fract(63.71*seed+25.31*tone);
    if(spectral<.072)tint=spectral<.016?vec3(1.,.07,.035):mix(vec3(.13,.94,.83),vec3(.56,1.,.37),seed);
    float open=fract(31.17*seed+71.53*tone);
    gain*=(1.-smoothstep(.56+.24*shop,.57+.24*shop,open))*(.65+.88*fract(27.5*tone+3.7*seed));
    // Keep a few high-output security lights against darker residential entrances.
    gain*=mix(.69,2.22,smoothstep(.18,.86,fixture.x));
    float size=.76+.42*fract(seed*11.3);
    // A shop has several adjacent fixtures. Resolve them individually on approach.
    if(shop>.5){
        gain*=mix(.06,1.24,smoothstep(80.,1700.,range));
        size*=mix(.76,1.84,smoothstep(200.,1800.,range));
    }
    float width=size*length(vec2(.00056*focal,.17/mpp));
    width*=1.-.09*smoothstep(1200.,3000.,range);
    float sigma=clamp(sqrt(.22+width*width),.61,4.);
    // A hood or the wall can hide the bulb while the pavement stays lit.
    float high=smoothstep(3.1,4.5,wall.w);
    float exposed=mix(mix(.28,.87,overhead),1.,smoothstep(-.07,.235,facing));
    radius=mix(8.,14.8,high);
    incident=gain*mix(visible,exposed,.61)*mix(.61,1.48,high)*min(1.,1.5*radius/(mpp*mpp));
    gain*=visible*(1.+.15*high)*min(1.,width*width/(sigma*sigma));
    gain*=1.+(1.-shop)*smoothstep(85.,620.,range)*(1.-smoothstep(1350.,2600.,range));
    // Move only the depth test toward the eye to clear the supporting wall.
    mv.xyz*=1.-min(.03,min(7.,4.*sigma*mpp/max(facing,.25))/range);
    gl_Position=projectionMatrix*mv;
    #include <logdepthbuf_vertex>
    disc=vec3(viewport.xy+(.5+.5*gl_Position.xy/gl_Position.w)*viewport.zw,1./sigma);
    // shortcut: bound fill near the camera, use clipped quads for pedestrian views.
    gl_PointSize=max(sigma*11.,min(156.,2.*radius/mpp))+1.;
    if(max(gain,incident)<.003)gl_Position=vec4(2.,2.,2.,1.);
}`;

const fragment = `
#include <logdepthbuf_pars_fragment>
${varyings}
void main(){
    vec2 pixel=gl_FragCoord.xy-disc.xy;
    vec2 d=pixel*disc.z;
    float r=dot(d,d);
    vec3 offset=vec3(pixel*vertical.w,0.);
    float extent=min(radius,78.*vertical.w);
    float s=dot(offset,offset)/(extent*extent);
    if(r>30. && s>1.)discard;
    #include <logdepthbuf_fragment>
    // In the aerial reference the core stays bright to about one sigma and drops quickly.
    float core=mix(exp(-.5*r),exp(-.12*r*r),.70);
    float glow=.176*exp(-.097*r)*(1.-smoothstep(20.,30.,r));
    vec3 center=mix(tint,vec3(1.),.16*smoothstep(.28,.96,gain));
    vec3 light=center*gain*core*1.65+mix(vec3(1.,.76,.40),center,.6)*min(gain,1.5)*glow;
    // Intersect the view ray with the wall and its local ground plane. Use
    // the receiving surface's depth so nearer pavement cannot cut the pool in half.
    if(s<1.){
        vec3 n=wall.xyz,up=vertical.xyz,view=eye.xyz-offset*(eye.z/eye.w);
        float facing=max(.015,dot(n,view)),above=max(.015,dot(up,view));
        vec3 facade=offset-view*((.32+dot(n,offset))/facing);
        float drop=-dot(facade,up),off=max(0.,dot(facade,facade)-drop*drop);
        float cone=smoothstep(-.2,.62,drop)*(1.-smoothstep(wall.w-.35,wall.w+.05,drop));
        cone*=exp(-off/(.22+.54*drop*drop)-.32*drop)*smoothstep(.02,.38,facing);
        vec3 ground=offset-view*((wall.w+dot(up,offset))/above);
        float d2=max(0.,dot(ground,ground)-wall.w*wall.w);
        float pool=smoothstep(-.45,.25,dot(ground,n))*smoothstep(.015,.14,above);
        // Aim one mounting height out from the wall. Approximate cos(theta)/distance².
        vec3 delta=ground+wall.w*(up-n);
        float cos2=1./(1.+.8*dot(delta,delta)/(wall.w*wall.w));
        pool*=cos2*sqrt(cos2)*(1.-smoothstep(.56,1.,d2/(radius*radius)));
        #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
        if(pool+cone>.004 && r>6.){
            float z=pool>cone ? ground.z+.4/max(above,.15) : facade.z+.18/max(facing,.2);
            gl_FragDepth=log2(1.+max(.1,eye.w-z/max(.01,eye.z)))*logDepthBufFC*.5;
        }
        #endif
        vec3 bounce=mix(tint*tint,vec3(1.,.71,.38),.55);
        bounce=mix(bounce,tint,.47+.43*shop);
        vec3 reflected=vec3(pool);
        #ifdef EARTH_LIT_SURFACE
        vec4 hit=vec4(ground,1.);
        reflected*=groundReturn(vec2(dot(hit,surfaceEast),dot(hit,surfaceNorth)));
        #endif
        float pavementGain=.8*(min(1.5,.68*incident)+.31*min(incident,4.));
        light+=bounce*(pavementGain*reflected+.41*cone*min(incident,1.5))*(1.-smoothstep(.58,1.,s));
    }
    gl_FragColor=vec4(1.-exp(-1.53*light),1.);
}`;

export function exteriorMaterial(THREE: typeof import("../three"), owner: ShaderMaterial, ground: ReturnType<typeof surfaceMaterial>) {
    const u = owner.uniforms;
    return new THREE.ShaderMaterial({
        defines: ground.slots.length ? { EARTH_LIT_SURFACE: 1 } : {},
        uniforms: {
            ...ground.uniforms(),
            tileOrigin: u.tileOrigin, tileFade: u.tileFade, sunDirection: u.sunDirection,
            lightsEnabled: u.lightsEnabled, regionalNight: u.regionalNight,
            buildingLightBlend: u.buildingLightBlend, nightMap: u.nightMap,
            viewport: { value: new THREE.Vector4() }
        },
        transparent: true, blending: THREE.CustomBlending, depthTest: true, depthWrite: false,
        blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor,
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        vertexShader: vertex, fragmentShader: pavement(ground) + fragment
    });
}

export function mountFixtures(THREE: typeof import("../three"), mesh: BuildingMesh, material: ShaderMaterial, records: Uint16Array,
    ground: ReturnType<typeof surfaceMaterial>, key: Tile["tileKey"]) {
    const { position, normal } = mesh.geometry.attributes;
    const count = records.length / 4;
    const centers = new Float32Array(count * 3);
    const facing = new Int16Array(count * 3);
    const style = new Uint8Array(count * 4);
    const origin = material.uniforms.tileOrigin.value as Vector3;
    const viewport = material.uniforms.viewport.value as Vector4;
    const offsets = new THREE.BufferAttribute(new Uint16Array(count), 1, true);
    const p = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0, j = 0; i < count; i++, j += 4) {
        const start = records[j];
        n.fromBufferAttribute(normal, start);
        p.fromBufferAttribute(position, start).lerp(q.fromBufferAttribute(position, start + 1), records[j+1] / 65535);
        const up = q.copy(p).add(origin).normalize();
        p.addScaledVector(n, .32).addScaledVector(up, (records[j+2] >> 8) * .1).toArray(centers, 3*i);
        for (let k = 0; k < 3; k++) facing[3*i+k] = normal.array[3*start+k];
        style[j] = records[j+2] & 255;
        style[j+1] = records[j+3] >> 8;
        style[j+2] = records[j+3] & 255;
        style[j+3] = records[j+2] >> 8;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(centers, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(facing, 3, true));
    geometry.setAttribute("fixture", new THREE.BufferAttribute(style, 4, true));
    geometry.setAttribute("foundationHeight", offsets);
    const points = new THREE.Points(geometry, material);
    points.renderOrder = 15;
    points.onBeforeRender = renderer => { renderer.getCurrentViewport(viewport); };
    ground.bind(points, material, key);
    mesh.add(points);
    let revision = -1;
    return (heights: BufferAttribute, visible: boolean) => {
        points.visible = visible;
        if (!visible || revision === heights.version) return;
        revision = heights.version;
        for (let i = 0; i < count; i++) offsets.array[i] = heights.array[records[4*i]];
        offsets.needsUpdate = true;
        // Foundation displacement is applied in the vertex shader.
        geometry.boundingSphere = mesh.geometry.boundingSphere;
    };
}
