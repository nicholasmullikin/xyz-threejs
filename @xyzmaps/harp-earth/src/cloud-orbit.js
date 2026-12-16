// At continental scale the historical coverage raster resolves weather systems
// more finely than the bounded volume buffer. Sample its optical coverage on
// the camera ray, keeping the thin cloud shell above terrain in the depth test.
const glsl = `
vec4 orbitalCloud(vec3 dir,out float distanceKm){
 const float height=4.;
 distanceKm=sphereInterval(cameraKm,dir,planetRadius+height).x;
 if(distanceKm<=0.||distanceKm>=1e8)return vec4(0.);
 vec3 p=cameraKm+dir*distanceKm,up=normalize(p);
 vec2 uv=vec2(atan(up.y,up.x)/6.283185307+.5+cloudTime*.000002,
              asin(clamp(up.z,-1.,1.))/3.141592654+.5);
 float cover=samplePanorama(cloudMap,uv).r;
 float opacity=smoothstep(.018,.95,cover);
 if(opacity<.002)return vec4(0.);
 float incidence=max(0.,-dot(dir,up)),mu=max(.10,incidence);
 // The real deck has a spread of heights. Fade out the final tangent
 // instead of drawing a hard, one-pixel silhouette at a single radius.
 opacity=(1.-pow(max(.0001,1.-opacity),inversesqrt(mu)))*smoothstep(.018,.16,incidence);
 float day=dot(up,sunDirection);
 vec2 air=airCoordinates(p);
 vec3 direct=directLight(air);
 float light=smoothstep(-.08,.14,day);
 // A sunward texel gives broad banks a lit edge without adding high-frequency noise.
 vec3 east=normalize(vec3(-up.y,up.x,0.)+vec3(1e-8,0.,0.));
 vec3 north=cross(up,east);
 vec2 offset=vec2(dot(east,sunDirection)/max(.04,length(up.xy)),2.*dot(north,sunDirection))*.00055;
 float relief=clamp(cover-samplePanorama(cloudMap,uv+offset).r,-.45,.45);
 vec3 radiance=direct*(.09+1.06*max(day,0.))*(.64+.52*cover+.50*relief)
              +surfaceAmbient(up,up,day,vec3(.12,.15,.19))*mix(.14,1.,light);
 // Transmittance from the cloud top to space uses the same optical-depth
 // table as sunlight, with the viewing zenith cosine in place of the solar one.
 vec3 through=directLight(vec2(mu*.5+.5,air.y));
 radiance+=cloudSkyglow(up,day,height,dot(dir,up),opacity);
 radiance=radiance*through+(1.-through)*vec3(.17,.23,.34)*light;
 return vec4(displayColor(radiance)*opacity,opacity);
}
`;
module.exports = { glsl };
