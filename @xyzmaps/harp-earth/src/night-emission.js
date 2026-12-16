// Both the sea-level fallback and streamed terrain sample the resident light atlases.
const detail = `
#ifdef EARTH_LOCAL_LIGHTS
uniform sampler2D nightDetailMap;
uniform vec2 nightCenter;
uniform vec3 nightOverlap;
uniform float nightDetailFade;
uniform float nightPilotBlend;
uniform vec2 nightRegion;
uniform vec3 nightRegionOverlap;
vec2 nightRegionUv(vec2 mercator,vec2 corner){
 vec2 tile=mercator*128.-corner;
 tile.x-=128.*floor((tile.x+64.)/128.);
 return tile;
}
float nightRegionWeight(vec2 tile){
 vec2 edge=min(tile,4.-tile);
 return smoothstep(.01,.22,min(edge.x,edge.y));
}
vec2 nightPageUv(vec2 uv,vec2 center){
 return vec2(fract(uv.x-center.x+.5)-.5,uv.y-center.y)*vec2(8.,4.)+.5;
}
float nightPageWeight(vec2 pageUv){
 vec2 edge=min(pageUv,1.-pageUv);
 return smoothstep(0.,.04,min(edge.x,edge.y));
}
float refineCitySignal(vec2 uv,float z,float base){
 vec2 pageUv=nightPageUv(uv,nightCenter);
 float fade=nightDetailFade*nightPageWeight(pageUv);
 if(nightOverlap.z>0.)fade*=mix(1.,nightPageWeight(nightPageUv(uv,nightOverlap.xy)),nightOverlap.z);
 if(fade>0.){
  if(nightPilotBlend>0.)pageUv.y*=.5;
  base=mix(base,cityExposure(texture2D(nightDetailMap,pageUv).r),fade);
  if(nightPilotBlend>0.){
   float s=clamp(z,-.99999,.99999);
   vec2 mercator=vec2(uv.x,.5-log((1.+s)/(1.-s))/12.566370614);
   if(nightRegion.y>=0.){
    vec2 tile=nightRegionUv(mercator,nightRegion);
    float weight=nightRegionWeight(tile)*nightPilotBlend*fade;
    if(nightRegionOverlap.z>0.)
     weight*=mix(1.,nightRegionWeight(nightRegionUv(mercator,nightRegionOverlap.xy)),nightRegionOverlap.z);
    vec2 coord=vec2(tile.x*.25,1.-tile.y*.125);
    #if __VERSION__ >= 300
    // Integrate the projected pixel along both axes, keeping the same mip for every tap.
    vec2 dx=dFdx(coord),dy=dFdy(coord);
    if(weight<=0.)return base;
    vec2 a=.47*(dx+dy),b=.47*(dx-dy);
    dx*=1.28;dy*=1.28;
    float fine=.25*(textureGrad(nightDetailMap,coord+a,dx,dy).r+textureGrad(nightDetailMap,coord-a,dx,dy).r+
                    textureGrad(nightDetailMap,coord+b,dx,dy).r+textureGrad(nightDetailMap,coord-b,dx,dy).r);
    #else
    float fine=texture2D(nightDetailMap,coord,.9).r;
    #endif
    return mix(base,cityExposure(pow(fine,.395)),weight);
   }
   vec2 tile=mercator*256.-vec2(43.,101.);
   vec2 boundary=min(tile,2.-tile);
   float weight=smoothstep(0.,.05,min(boundary.x,boundary.y))*nightPilotBlend*fade;
   if(weight>0.){
    float fine=texture2D(nightDetailMap,vec2(tile.x*.25,1.-tile.y*.125)).r;
    vec2 low=clamp(tile*32.,vec2(.5),vec2(63.5));
    float broad=texture2D(nightDetailMap,vec2(.5+low.x/1024.,1.-low.y/2048.)).r;
    // Compress the broad glow before adding detail so the emission
    // curve retains contrast in the brightest parts of the basin.
    float glow=mix(base,cityExposure(broad),.32);
    base=mix(base,clamp(glow+(fine-broad)*.78,0.,1.),weight);
   }
  }
 }
 return base;
}
#endif
`;
const roads = `
uniform sampler2D roadAtlas;
uniform float roadFade;
uniform vec4 roadScale;
uniform vec4 previousRoadUv,nearRoadUv;
uniform vec3 nearRoadScale;
void roadLayer(inout vec3 lit,vec2 roadCoord,vec2 uv,float signal,float night,float height,float regionalNight){
 vec2 roadEdge=min(roadCoord,1.-roadCoord);
 if(night>0. && min(roadEdge.x,roadEdge.y)>0.){
  float local=mix(smoothstep(.25,1.,height)*(1.-smoothstep(12.,18.,height)),1.-smoothstep(18.,65.,height),regionalNight);
  float edge=smoothstep(0.,.02,min(roadEdge.x,roadEdge.y));
  float road=texture2D(roadAtlas,uv).r;
  lit+=vec3(1.,.58,.25)*road*.19*smoothstep(.03,.30,signal)*night*local*edge;
  float district=regionalNight*smoothstep(18.,55.,height)*(1.-smoothstep(155.,240.,height));
  if(district>0.){
   #if __VERSION__ >= 300
   // Redistribute the local satellite signal along mapped arteries. A coarser
   // mip estimates neighborhood coverage so dense networks do not add a glow.
   float average=texture2D(roadAtlas,uv,3.).r;
   #else
   // WebGL 1 uses unmipped road masks. A biased sample would cancel the entire line.
   float average=road*.5;
   #endif
   float contrast=road-average;
   lit=max(vec3(0.),lit+vec3(1.,.66,.37)*(.27*signal*signal*contrast*night*district*edge));
  }
 }
}
void addRoadLights(inout vec3 lit,vec2 roadCoord,float signal,float night,float height,float regionalNight,float rangeKm){
 // Resolve the broad atlas glow into individual lights as the street approaches.
 night*=mix(1.,mix(.18,1.,smoothstep(.2,1.65,rangeKm)),regionalNight);
 float fade=smoothstep(0.,1.,roadFade);
 vec3 nearLit=lit;
 float coverage=0.;
 if(nearRoadScale.x>0. && (nearRoadScale.z>0. || fade<1.) && rangeKm<4. && night>0.){
  vec2 p=roadCoord*nearRoadUv.xy+nearRoadUv.zw;
  vec2 edge=min(p,1.-p);
  coverage=smoothstep(.03,.18,min(edge.x,edge.y))*(1.-smoothstep(1.,4.,rangeKm));
  if(coverage>0.){
   roadLayer(nearLit,p,p*nearRoadScale.xy+vec2(0.,nearRoadScale.z),signal,night,height,regionalNight);
   if(roadScale.z==0.) nearLit=mix(lit,nearLit,fade);
   if(coverage>=1.){ lit=nearLit; return; }
  }
 }
 vec3 outgoing=lit;
 if(roadScale.z>0. && fade<1.){
  vec2 old=roadCoord*previousRoadUv.xy+previousRoadUv.zw;
  roadLayer(outgoing,old,old*roadScale.zw+vec2(0.,roadScale.y),signal,night,height,regionalNight);
 }
 roadLayer(lit,roadCoord,roadCoord*roadScale.xy,signal,night,height,regionalNight);
 lit=mix(mix(outgoing,lit,fade),nearLit,coverage);
}
`;
module.exports = { detail, roads };
