import type { IUniform, Object3D, ShaderMaterial, Vector4 } from "three";
import type { SurfacePages } from "./render-types";

type Tile = Parameters<SurfacePages>[0];
type SurfaceUniforms = Record<string,IUniform> & { [key: `roofUv${number}`]: IUniform<Vector4> };

// A draw can borrow the loaded satellite pages, never request them or keep them resident.
export function surfaceMaterial(THREE: typeof import("../three"), get: SurfacePages | undefined, count: number) {
    const slots = Array.from({ length: get ? count : 0 }, (_, i) => i);
    function uniforms() {
        const u: SurfaceUniforms = {};
        for (const i of slots) {
            u["roofMap" + i] = { value: null };
            u[`roofUv${i}`] = { value: new THREE.Vector4() };
            u["roofWeight" + i] = { value: 0 };
        }
        return u;
    }
    function bind(mesh: Object3D, material: ShaderMaterial, key: Tile) {
        if (!get || !slots.length) return;
        const u = material.uniforms as SurfaceUniforms;
        const before = mesh.onBeforeRender, after = mesh.onAfterRender;
        mesh.onBeforeRender = function (...args) {
            before.apply(this, args);
            const pages = get(key, slots.length - 1);
            for (const i of slots) {
                const page = i === 0 ? pages.base : pages.details[i - 1];
                u["roofMap" + i].value = page?.texture ?? null;
                u["roofWeight" + i].value = page?.fade ?? 0;
                if (page) u[`roofUv${i}`].value.fromArray(page.uv);
            }
            material.uniformsNeedUpdate = true;
        };
        mesh.onAfterRender = function (...args) {
            for (const i of slots) u["roofMap" + i].value = null;
            after.apply(this, args);
        };
    }
    const declarations = slots.map(i => `uniform sampler2D roofMap${i};uniform vec4 roofUv${i};uniform float roofWeight${i};`).join("\n");
    return { uniforms, bind, declarations, slots };
}

// Only the reflected pool sees the surface. A visible bulb has its own emission.
export function pavement(surface: ReturnType<typeof surfaceMaterial>) {
    if (!surface.slots.length) return "";
    return `
${surface.declarations}
vec3 groundReturn(vec2 p){
    vec2 dx=dFdx(p),dy=dFdy(p);
    vec3 color=vec3(.40);
    ${surface.slots.map(i=>`{
        vec4 st=roofUv${i};
        vec2 uv=p*st.xy+st.zw, edge=min(uv,1.-uv);
        float weight=roofWeight${i}*smoothstep(.125,1.,st.x)*smoothstep(0.,.012,min(edge.x,edge.y));
        if(weight>0.){
            vec3 page=textureGrad(roofMap${i},uv,dx*st.xy,dy*st.xy).rgb;
            color=mix(color,page,weight);
        }
    }`).join("\n")}
    // Approximate albedo from display RGB. Bound the influence of shadows and bright roofs.
    float y=dot(color,vec3(.26,.64,.1));
    float green=(color.g-.67*color.r-.33*color.b)/(.06+y);
    float response=6.25*y*y*(1.-.84*smoothstep(.033,.196,green));
    vec3 tint=mix(vec3(1.),(color+.035)/(.035+y),.5);
    return mix(vec3(1.),clamp(tint*response,.13,1.8),.84);
}
`;
}
