import * as texturesModule from "./textures.ts";
// Both the sky and the magnified view use the observer's lunar frame and solar phase.
function glsl(atlasHeight: number) {
    return `
uniform mat3 lunarFrame;
uniform sampler2D lunarSurface;
uniform float lunarDetail;
vec3 lunarRadiance(vec3 normal,vec3 ray){
 vec3 local=lunarFrame*normal,light=lunarFrame*sunDirection;
 vec2 uv=vec2(atan(local.y,local.x)/6.283185307+.5,asin(clamp(local.z,-1.,1.))/3.14159265+.5);
 float albedo;
 vec3 slopeNormal=local;
 if(lunarDetail>.5){
  vec3 data=samplePanorama(lunarSurface,uv).rgb;
  albedo=pow(data.r*255./128.,2.);
  vec2 slope=(data.gb*255.-128.)/160.;
  vec3 east=normalize(vec3(-local.y,local.x,0.)+vec3(1e-7,0.,0.));
  slopeNormal=normalize(local-east*slope.x-cross(local,east)*slope.y);
 }else{
  float bank=step(.5,uv.y);
  vec2 texel=uv*vec2(80.,44.)+vec2(49.+bank*82.,65.-bank*22.);
  albedo=2.*texture2D(transmittanceLut,texel/vec2(256.,${atlasHeight}.)).r;
 }
 float incidence=max(0.,dot(slopeNormal,light)),view=max(.03,-dot(normal,ray));
 float direct=incidence*(.30+1.40/(incidence+view+.0001))*smoothstep(-.025,.015,dot(local,light));
 float earthshine=.003+.016*(.5+.5*dot(moonDirection,sunDirection));
 return albedo*vec3(.56,.54,.49)*(earthshine+direct);
}`;
}

function createLunarSurface(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView | import("@xyzmaps/harp-mapview/orbit").OrbitView, uniforms: import("./atmosphere").SkyUniforms) {
    const loader = texturesModule.createTextureLoader(THREE);
    const inFlight = new Set<number>(), retryAfter = new Map<number, number>();
    const projected = new THREE.Vector3();
    let level = 0, viewer: { refresh: () => void; open: () => void; dispose: () => void; };
    function request(size: number) {
        if (size <= level || inFlight.has(size) || Date.now() < (retryAfter.get(size) || 0)) return;
        inFlight.add(size);
        const file = size === 2 ? "lunar-surface.webp" : "lunar-sky.webp";
        loader.load("resources/earth/" + file, texture => {
            inFlight.delete(size);
            if (size <= level) return texture.dispose();
            texture.wrapS = THREE.RepeatWrapping;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            texture.generateMipmaps = true;
            uniforms.lunarSurface.value?.dispose();
            uniforms.lunarSurface.value = texture;
            uniforms.lunarDetail.value = 1;
            level = size;
            viewer?.refresh();
            map.update();
        }, undefined, () => {
            inFlight.delete(size);
            retryAfter.set(size, Date.now() + 30000);
        }, { bitmap: true });
    }
    return {
        update() {
            if (level || inFlight.size) return;
            const cam = map.camera, dir = uniforms.moonDirection.value;
            const eye = uniforms.cameraKm.value, along = eye.dot(dir);
            if (along < 0 && eye.lengthSq() - along * along < 6378.137 ** 2) return;
            if (dir.dot(map.camera.getWorldDirection(projected)) <= 0) return;
            projected.copy(cam.position).addScaledVector(dir, 1e7).project(cam);
            if (Math.abs(projected.x) < 1.04 && Math.abs(projected.y) < 1.04) request(1);
        },
        open(createViewer: () => { open(): void; refresh: () => void; dispose(): void; }) {
            viewer ||= createViewer();
            viewer.open();
            request(2);
        },
        dispose() {
            loader.dispose();
            viewer?.dispose();
            uniforms.lunarSurface.value?.dispose();
        }
    };
}
export { glsl, createLunarSurface };
