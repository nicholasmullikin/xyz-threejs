// The same selected fixtures drive the visible lamps and the reduction in diffuse road glow.
const size = 256;
export function lampCoverage(THREE: typeof import("../three")) {
    const field = { value: null as import("three").DataTexture | null };
    const uv = new THREE.Vector4(), east = new THREE.Vector3(), north = new THREE.Vector3();
    let x = 0, y = 0, scale = 1;
    function clear() {
        uv.w = 0;
        field.value?.dispose();
        field.value = null;
    }
    return {
        uniforms: { fixtureField: field, fixtureUv: { value: uv }, fixtureEast: { value: east }, fixtureNorth: { value: north } },
        clear,
        fill(points: readonly {mx:number; my:number; weight:number}[], mx:number, my:number, meters:number) {
            if (!points.length) return clear();
            if (!field.value) {
                const tex = new THREE.DataTexture(new Uint8Array(size * size), size, size, THREE.RedFormat);
                tex.magFilter = tex.minFilter = THREE.LinearFilter;
                field.value = tex;
            }
            // Keep the grid phase stable during a pan and cover the full 1770 m search radius.
            scale = 2 ** Math.floor(Math.log2(meters / 16));
            x = Math.round(mx * scale) / scale;
            y = Math.round(my * scale) / scale;
            const data = field.value.image.data!;
            data.fill(0);
            const radius = 42 * scale / meters;
            for (const p of points) {
                const dx = p.mx - x;
                const u = (dx - Math.round(dx)) * scale + (size - 1) / 2;
                const v = (p.my - y) * scale + (size - 1) / 2;
                for (let j = Math.max(0, Math.ceil(v-radius)); j <= Math.min(size-1, v+radius); j++)
                    for (let i = Math.max(0, Math.ceil(u-radius)); i <= Math.min(size-1, u+radius); i++) {
                        const r2 = ((i-u)**2 + (j-v)**2) / (radius*radius);
                        const k = j*size+i;
                        data[k] = Math.max(data[k], 255 * p.weight * Math.max(0, 1-r2)**2);
                    }
            }
            field.value.needsUpdate = true;
        },
        update(mx:number, my:number, meters:number, up:import("three").Vector3, fade:number) {
            if (!field.value) return;
            east.set(-up.y, up.x, 0).normalize();
            north.crossVectors(up, east);
            uv.set(.5+(mx-x-Math.round(mx-x))*scale/size, .5+(my-y)*scale/size, scale/(size*meters), fade);
        }
    };
}

export type FixtureUniforms = ReturnType<typeof lampCoverage>["uniforms"];
export const fixtureShader = `
uniform sampler2D fixtureField;
uniform vec4 fixtureUv;
uniform vec3 fixtureEast,fixtureNorth;
float resolvedFixtures(vec3 p){
    if(fixtureUv.w<=0.)return 0.;
    vec2 uv=fixtureUv.xy+vec2(dot(p,fixtureEast),-dot(p,fixtureNorth))*fixtureUv.z;
    float near=1.-smoothstep(1050.,3450.,length(p));
    return near*fixtureUv.w*smoothstep(.04,.76,texture2D(fixtureField,uv).r);
}
`;
