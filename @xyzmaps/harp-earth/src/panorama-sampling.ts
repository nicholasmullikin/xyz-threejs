// Longitude is periodic. Across the antimeridian, adjacent screen pixels at
// U=0.999 and 0.001 span 0.002 of the panorama, not an entire mip chain.
const sampler = (projection: string) => `
vec4 samplePanorama(sampler2D image,vec2 uv){
 #if __VERSION__ >= 300 || defined(GL_EXT_shader_texture_lod)
 vec2 dx=dFdx(uv),dy=dFdy(uv);
 dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
 ${projection}
 return texture2DGradEXT(image,uv,dx,dy);
 #else
 // Both lookups execute in the same quad. The alternate coordinates put
 // their discontinuity on the opposite meridian; repeat addressing makes
 // the two samples identical except for their implicit texture footprint.
 vec2 alternate=vec2(fract(uv.x+.5)+.5,uv.y);
 vec4 a=texture2D(image,uv),b=texture2D(image,alternate);
 return abs(fract(uv.x)-.5)>.45?b:a;
 #endif
}`;
// At a pole, longitude spans many texels in one pixel. Scale its gradient
// by the local parallel radius so the isotropic mip preserves latitude detail.
const cloudGLSL = sampler(`
 float poleDistance=min(uv.y,1.-uv.y);
 float scale=mix(3.14159265*poleDistance,1.,smoothstep(.08,.17,poleDistance));
 dx.x*=scale;dy.x*=scale;`);
const glsl = sampler("");
export { glsl, cloudGLSL };
