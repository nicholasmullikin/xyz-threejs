// Both lamp representations sample the same district in normalized Mercator
// coordinates. Smooth across cell boundaries so a road never changes at a tile edge.
export function districtTint(mx: number, my: number) {
    return lampNoise((mx - Math.floor(mx)) * 65536, my * 65536);
}

export function lampNoise(u: number, v: number) {
    const x = Math.floor(u), y = Math.floor(v);
    const fx = u - x, fy = v - y;
    function hash(i: number, j: number) {
        let h = Math.imul(i & 65535, 1597334677) ^ Math.imul(j, 3812015801);
        h = Math.imul(h ^ (h >>> 16), 2246822507);
        return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
    }
    const top = hash(x, y) * (1 - fx) + hash(x + 1, y) * fx;
    const bottom = hash(x, y + 1) * (1 - fx) + hash(x + 1, y + 1) * fx;
    return top + (bottom - top) * fy;
}

// Sodium, warm white and cool white. Vary fixtures more than whole districts.
export const lampColor = `
vec3 lampColor(float district,float seed){
    float t=.43+.38*(district-.5)+.52*(seed-.5);
    vec3 warm=mix(vec3(1.,.56,.22),vec3(.96,.81,.60),smoothstep(.18,.43,t));
    return mix(warm,vec3(.73,.86,1.),smoothstep(.43,.72,t));
}`;
