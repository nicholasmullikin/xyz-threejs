// Continuous Earth-fixed wave groups offset the phase of each spectral band.
// Keep the rapidly varying carrier in tile/camera-local coordinates for precision.
// The two longer fields have different wavelengths and propagation directions.
const glsl = `
// Random offsets at neighbouring lattice points bend the short crests into
// finite groups. Smooth interpolation keeps the field continuous across tiles.
vec2 waveOffset(vec2 cell){
 vec3 h=fract(cell.xyx*vec3(.1031,.1030,.0973));
 h+=dot(h,h.yzx+33.33);
 return fract((h.xx+h.yz)*h.zy);
}
vec2 wavePatch(vec2 q){
 vec2 cell=floor(q),f=fract(q);
 f=f*f*(3.-2.*f);
 return mix(mix(waveOffset(cell),waveOffset(cell+vec2(1.,0.)),f.x),
            mix(waveOffset(cell+vec2(0.,1.)),waveOffset(cell+1.),f.x),f.y)-.5;
}
vec2 waveGroupPhase(vec3 p){
 vec2 broad=vec2(dot(p,vec3(1.37,-.81,.52)),dot(p,vec3(-.63,1.17,1.51)));
 vec2 shortGroup=vec2(dot(p,vec3(5.73,3.19,-4.21)),dot(p,vec3(-3.97,5.31,2.89)));
 vec2 packet=vec2(dot(p,vec3(.63,-.39,.67)),dot(p,vec3(-.18,.78,.59)))*34.;
 vec2 span=fwidth(packet);
 float visible=1.-smoothstep(.08,.35,max(span.x,span.y));
 vec2 bend=vec2(0.);
 if(visible>0.)bend=.16*visible*wavePatch(packet+cloudTime*vec2(-.047,.021));
 return bend+.94*sin(broad+cloudTime*vec2(-.012,.009))
       +.31*sin(shortGroup+cloudTime*vec2(.027,-.019));
}
// A rotated wave train crosses the first. Integer coefficients preserve UV
// wrapping at tile borders; rotate its slope back into surface coordinates.
vec2 crossingWaveUv(vec2 uv){return vec2(2.*uv.x+uv.y,2.*uv.y-uv.x);}
vec2 crossingWaveSlope(vec2 s){return vec2(2.*s.x-s.y,s.x+2.*s.y)*.4472136;}
vec2 gravityWaveSlopes(sampler2D field,vec2 uv,vec2 drift,vec2 group,vec2 amplitude){
 vec2 primary=texture2D(field,uv+drift+group).rg-.5;
 vec2 crossing=texture2D(field,crossingWaveUv(uv)-drift*1.7-group.yx).ba-.5;
 return primary*amplitude.x+crossingWaveSlope(crossing)*amplitude.y;
}
`;
module.exports = { glsl };
