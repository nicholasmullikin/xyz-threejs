// Both the sea-level fallback and streamed terrain sample the resident light atlases.
import { fixtureShader } from "./lamp-coverage.ts";
const spline = `
#ifndef EARTH_LIGHT_SPLINE
#define EARTH_LIGHT_SPLINE
#if __VERSION__ >= 300
// Four bilinear lookups reconstruct a cubic B-spline without overshooting dark edges.
vec4 lightSpline(sampler2D source,vec2 uv,float level){
 vec2 size=vec2(textureSize(source,int(level)));
 vec2 p=uv*size-.5, f=fract(p), t=1.-f;
 vec2 first=t*t*t/6., last=f*f*f/6.;
 vec2 left=first+(4.-6.*f*f+3.*f*f*f)/6.;
 vec2 a=(floor(p)+.5-first/left)/size;
 vec2 b=(floor(p)+1.5+last/(1.-left))/size;
 return mix(mix(textureLod(source,b,level),textureLod(source,vec2(a.x,b.y),level),left.x),
            mix(textureLod(source,vec2(b.x,a.y),level),textureLod(source,a,level),left.x),left.y);
}
vec4 lightSample(sampler2D source,vec2 uv){
 vec2 size=vec2(textureSize(source,0)),dx=dFdx(uv),dy=dFdy(uv);
 float area=max(length(dx*size),length(dy*size));
 // Keep the full cubic filter until a source texel fits inside a screen pixel.
 if(area<=.90)return lightSpline(source,uv,0.);
 vec4 base=textureGrad(source,uv,dx,dy);
 if(area>=1.35)return base;
 return mix(lightSpline(source,uv,0.),base,smoothstep(.90,1.35,area));
}
#else
#define lightSample texture2D
#endif
#endif
`;
const regional = `
${spline}
uniform sampler2D nightDetailMap;
uniform vec2 nightCenter;
uniform vec3 nightOverlap;
uniform float nightDetailFade;
uniform float nightPilotBlend, nightRadiance;
uniform vec2 nightRegion;
uniform vec3 nightRegionOverlap;
vec2 nightRegionUv(vec2 mercator,vec2 corner){
 if(nightRadiance>0.){
  vec2 tile=mercator*vec2(160.,80.)-corner;
  tile.x-=160.*floor((tile.x+80.)/160.);
  return tile*2.;
 }
 vec2 tile=mercator*128.-corner;
 tile.x-=128.*floor((tile.x+64.)/128.);
 return tile;
}
float nightRegionWeight(vec2 tile){
 vec2 edge=min(tile,4.-tile);
 return smoothstep(.01,nightRadiance>0. ? .62 : .22,min(edge.x,edge.y));
}
float measuredSignal(vec2 uv,float base,float fade){
 vec2 geo=vec2(uv.x,1.-uv.y);
 vec2 tile=nightRegionUv(geo,nightRegion);
 float weight=nightRegionWeight(tile)*nightPilotBlend*fade;
 if(nightRegionOverlap.z>0.)
  weight*=mix(1.,nightRegionWeight(nightRegionUv(geo,nightRegionOverlap.xy)),nightRegionOverlap.z);
 // Retain the global composite at the edge of measured coverage.
 weight*=smoothstep(-62.,-61.,uv.y*180.-90.);
 vec2 coord=vec2(tile.x*.25,1.-tile.y*.125);
 return mix(base,lightSample(nightDetailMap,coord).r,weight);
}
`;
const detail = `
#ifdef EARTH_LOCAL_LIGHTS
${regional}
vec2 nightPageUv(vec2 uv,vec2 center){
 return vec2(fract(uv.x-center.x+.5)-.5,uv.y-center.y)*vec2(8.,4.)+.5;
}
float nightPageWeight(vec2 pageUv){
 vec2 edge=min(pageUv,1.-pageUv);
 return smoothstep(0.,.04,min(edge.x,edge.y));
}
float refineCitySignal(vec2 uv,float z,float base){
 if(nightRadiance<=0.)base=cityExposure(base);
 vec2 pageUv=nightPageUv(uv,nightCenter);
 float fade=nightDetailFade*nightPageWeight(pageUv);
 if(nightOverlap.z>0.)fade*=mix(1.,nightPageWeight(nightPageUv(uv,nightOverlap.xy)),nightOverlap.z);
 if(fade>0.){
  if(nightPilotBlend>0.)pageUv.y*=.5;
  float page=texture2D(nightDetailMap,pageUv).r;
  base=mix(base,nightRadiance>0. ? page : cityExposure(page),fade);
  if(nightPilotBlend>0.){
   if(nightRadiance>0.)return measuredSignal(uv,base,fade);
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
#ifdef EARTH_MAPPED_LAMPS
${fixtureShader}
#endif
uniform sampler2D roadAtlas;
uniform float roadFade, roadReach;
uniform vec4 roadScale;
uniform vec2 roadGain, facilityGain;
uniform vec4 previousRoadUv,nearRoadUv;
uniform vec3 nearRoadScale;
${spline}
void roadLayer(inout vec3 lit,vec2 roadCoord,vec2 uv,float signal,float night,float height,float regionalNight,float gain,float detailGain,vec4 budget,float footprint){
 vec2 roadEdge=min(roadCoord,1.-roadCoord);
 if(night>0. && min(roadEdge.x,roadEdge.y)>0.){
  float local=mix(smoothstep(.25,1.,height)*(1.-smoothstep(12.,18.,height)),1.-smoothstep(18.,65.,height),regionalNight);
  // On a fast pullback the old atlas can fit entirely inside the view.
  float edge=smoothstep(0.,budget.x>=0. ? .14 : .02,min(roadEdge.x,roadEdge.y));
  vec4 atlas=budget.x>=0.?lightSample(roadAtlas,uv):texture2D(roadAtlas,uv);
  // Replace the unresolved component as the projected footprint shrinks.
  // The area average sets a bounded correction for density before tone mapping.
  if(budget.x>=0.){
   float resolve=(1.-smoothstep(30.,240.,footprint))*roadReach;
   vec4 mean=atlas, bloom=atlas;
   #if __VERSION__ >= 300
    float level=clamp(log2(16.*gain),0.,4.);
    mean=lightSpline(roadAtlas,uv,level);
    bloom=level<=2.?atlas:lightSpline(roadAtlas,uv,level-2.);
   #endif
   vec4 weights=vec4(1.,4.2*facilityGain.x,5.2*facilityGain.x,5.*facilityGain.x*facilityGain.y);
   // Spread unresolved street cores into the existing filtered neighborhood sample.
   vec4 energy=mix(atlas,bloom,.30+.48*smoothstep(32.,95.,footprint))*weights;
   float norm=clamp(.077+dot(mean,weights),.115,1.25);
   // In bright districts the pools around streets overlap. Preserve individual facility colors.
   float blocks=budget.a,urban=smoothstep(.14,.49,signal);
   energy.r=mix(energy.r,mean.r,blocks*(.17+.37*urban));
   #ifdef EARTH_MAPPED_LAMPS
   // Replace only the local street component. Facilities and unserved blocks keep their light.
   energy.r*=1.-.78*resolvedFixtures(localMeters);
   #endif
   float power=dot(budget.rgb,vec3(.2126,.7152,.0722));
   // Let bright arterial cores run warmer than the surrounding frontage.
   vec3 tint=mix(vec3(1.03,.99,.96),vec3(1.6,.835,.28),smoothstep(.04,.42,energy.r));
   tint+=blocks*mix(vec3(.44,-.07,-.48),vec3(.10,.01,-.15),urban);
   // Separate pale urban street lamps from the warmer unresolved district glow.
   float nearField=1.-smoothstep(2.,10.,height);
   tint=mix(tint,vec3(1.),nearField*(.35+.43*urban));
   vec3 street=power*max(tint,vec3(.06));
   vec3 detail=.038*budget.rgb+street*energy.r+power*(vec3(1.5,.66,.19)*energy.g+
               vec3(.82,1.07,1.24)*energy.b+vec3(1.18,.98,.76)*energy.a);
   // Keep the brightest sources visible through the overlapping pools of light.
   float source=energy.r+.72*(energy.g+energy.b+energy.a);
   // At orbital scale the mapped lines are mostly arterials. Keep a textured
   // neighborhood component, especially where smaller streets are absent.
   float orbit=smoothstep(145.,350.,height);
   float core=smoothstep(.10,.53,source);
   detail*=1.+orbit*(.78*core-.25);
   detail+=orbit*urban*budget.rgb*norm*.23*detailGain*detailGain;
   detail*=1.+blocks*(.29-.18*urban+1.55*smoothstep(.21,.81,source));
   detail*=1.+nearField*(1.-.85*urban+.85*smoothstep(.1,.6,energy.g+energy.b+energy.a));
   lit+=night*edge*resolve*(detail/norm-budget.rgb);
   return;
  }
  float road=atlas.r;
  if(facilityGain.x>0.){
   vec3 glow=vec3(1.,.57,.19)*atlas.g+vec3(.63,.84,1.)*atlas.b+vec3(.98,.83,.68)*atlas.a*facilityGain.y;
   float fade=1.-smoothstep(42.,105.,height);
   lit+=glow*(.36*detailGain*night*edge*fade*mix(.26,1.,smoothstep(.02,.38,signal)));
  }
  lit+=mix(vec3(1.,.58,.25),vec3(.86,.77,.65),regionalNight)*road*.19*smoothstep(.03,.30,signal)*night*local*edge*gain;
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
   lit=max(vec3(0.),lit+vec3(.90,.78,.62)*(.27*signal*signal*contrast*night*district*edge));
  }
 }
}
void addRoadLights(inout vec3 lit,vec2 roadCoord,float signal,float night,float height,float regionalNight,float rangeKm,vec3 albedo,vec4 budget,float footprint){
 float surface=smoothstep(.02,.31,dot(albedo,vec3(.2126,.7152,.0722)));
 float detailGain=mix(.08+.43*surface,.58+.60*surface,smoothstep(.7,9.,rangeKm));
 vec2 gain=roadGain;
 if(budget.x<0.){
  // Foreshortened lines lose projected width at grazing angles.
  float slope=height/max(.01,rangeKm);
  gain=min(vec2(1.),roadGain*mix(3.6,1.,smoothstep(.08,.62,slope)));
  night*=1.+.20*regionalNight*smoothstep(.1,.85,slope);
  night*=mix(1.,mix(.18,1.,smoothstep(.2,1.65,rangeKm)),regionalNight);
 }
 float fade=smoothstep(0.,1.,roadFade);
 vec3 nearLit=lit;
 float coverage=0.;
 float reach=budget.x>=0.?22.:4.;
 if(nearRoadScale.x>0. && (nearRoadScale.z>0. || fade<1.) && rangeKm<reach && night>0.){
  vec2 p=roadCoord*nearRoadUv.xy+nearRoadUv.zw;
  vec2 edge=min(p,1.-p);
  coverage=smoothstep(.03,.18,min(edge.x,edge.y))*(1.-smoothstep(.25*reach,reach,rangeKm));
  if(coverage>0.){
   roadLayer(nearLit,p,p*nearRoadScale.xy+vec2(0.,nearRoadScale.z),signal,night,height,regionalNight,1.,detailGain,budget,footprint);
   if(roadScale.z==0.) nearLit=mix(lit,nearLit,fade);
   if(coverage>=1.){ lit=nearLit; return; }
  }
 }
 vec3 outgoing=lit;
 if(roadScale.z>0. && fade<1.){
  vec2 old=roadCoord*previousRoadUv.xy+previousRoadUv.zw;
  roadLayer(outgoing,old,old*roadScale.zw+vec2(0.,roadScale.y),signal,night,height,regionalNight,gain.y,detailGain,budget,footprint);
 }
 roadLayer(lit,roadCoord,roadCoord*roadScale.xy,signal,night,height,regionalNight,gain.x,detailGain,budget,footprint);
 lit=mix(mix(outgoing,lit,fade),nearLit,coverage);
}
`;
export { detail, roads, regional };
