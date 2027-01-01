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
vec4 lightSample(sampler2D source,vec2 uv,float scale){
 vec2 size=vec2(textureSize(source,0)),dx=dFdx(uv),dy=dFdy(uv);
 float area=scale*max(length(dx*size),length(dy*size));
 // Retain fine peaks in the smooth radiance data. Street masks need stronger filtering during pans.
 if(area<=.90)return lightSpline(source,uv,0.);
 vec4 base=textureGrad(source,uv,dx,dy);
 if(area>=1.35)return base;
 return mix(lightSpline(source,uv,0.),base,smoothstep(.90,1.35,area));
}
#else
#define lightSample(source,uv,scale) texture2D(source,uv)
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
 return mix(base,lightSample(nightDetailMap,coord,4.).r,weight);
}
`;
const detail = `
#ifdef EARTH_LOCAL_LIGHTS
${regional}
// Integrate the same low-altitude city glow up to the first surface or cloud.
vec3 cityAir(sampler2D lights,float enabled,vec3 dir,float km){
 vec3 up=normalize(cameraKm);
 float night=1.-smoothstep(-.12,.025,dot(up,sunDirection));
 float layer=enabled*nightRadiance*night*(1.-smoothstep(.3,5.5,length(cameraKm)-planetRadius));
 if(layer<=0.)return vec3(0.);
 vec3 p=normalize(cameraKm+dir*min(km*.5,7.));
 vec2 uv=vec2(atan(p.y,p.x)/6.283185307+.5,asin(clamp(p.z,-1.,1.))/3.14159265+.5);
 float urban=smoothstep(.028,.305,texture2D(lights,uv).r);
 float slope=1.+7.5*max(0.,dot(up,dir));
 return vec3(.026,.033,.044)*urban*layer*(1.-exp2(-.075*km*slope))/slope;
}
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
#ifdef EARTH_DISTRICT_SOURCES
uniform vec4 roadGrid;
// Distant tiles lose minor streets and footprints. Resolve the remaining parcel
// light into world-anchored sources, filtered by the ground footprint of a pixel.
vec3 parcelLights(vec2 p,vec2 dx,vec2 dy){
 vec2 sigma=max(vec2(.03),.69*sqrt(dx*dx+dy*dy));
 float k=(dx.x*dx.y+dy.x*dy.y)*(.69*.69)/(sigma.x*sigma.y);
 float scale=.61/max(.009,1.-k*k);
 vec3 sum=vec3(0.);
 for(int i=0;i<4;i++){
  vec2 cell=floor(p-.5)+vec2(i&1,i>>1);
  vec3 h=fract(mod(cell.xyx,8192.)*vec3(.1031,.1030,.0973));
  h+=dot(h,h.zyx+19.19);
  h=fract((h.xxy+h.yzz)*h.zyx);
  vec2 d=(p-cell-.17-.66*h.xy)/sigma;
  vec3 color=mix(vec3(1.,.54,.15),vec3(.76,.99,1.),smoothstep(.07,.71,h.y));
  sum+=color*smoothstep(.26,1.,h.z)*exp(-scale*(dot(d,d)-2.*k*d.x*d.y));
 }
 return sum;
}
#endif
float roadLayer(inout vec3 lit,vec2 roadCoord,vec2 uv,float signal,float night,float height,float regionalNight,float gain,float detailGain,vec4 budget,float footprint,float nearby){
 vec2 roadEdge=min(roadCoord,1.-roadCoord);
 if(night>0. && min(roadEdge.x,roadEdge.y)>0.){
  float local=mix(smoothstep(.25,1.,height)*(1.-smoothstep(12.,18.,height)),1.-smoothstep(18.,65.,height),regionalNight);
  // On a fast pullback the old atlas can fit entirely inside the view.
  float edge=smoothstep(0.,budget.x>=0. ? .14 : .02,min(roadEdge.x,roadEdge.y));
  vec4 atlas=budget.x>=0.?lightSample(roadAtlas,uv,1.):texture2D(roadAtlas,uv);
  // Replace the unresolved component as the projected footprint shrinks.
  // The area average sets a bounded correction for density before tone mapping.
  if(budget.x>=0.){
   float resolve=(1.-smoothstep(30.,240.,footprint))*roadReach;
   float orbit=smoothstep(145.,350.,height);
   vec4 mean=atlas, bloom=atlas;
   #if __VERSION__ >= 300
    // Coarse arterials otherwise dominate their own neighborhood average.
    float level=clamp(log2(16.*gain),2.*orbit,4.);
    mean=lightSpline(roadAtlas,uv,level);
    bloom=level<=2.?atlas:lightSpline(roadAtlas,uv,level-2.);
   #endif
   vec4 weights=vec4(1.,4.2*facilityGain.x,5.2*facilityGain.x,5.*facilityGain.x*facilityGain.y);
   // Spread unresolved street cores into the existing filtered neighborhood sample.
   vec4 energy=mix(atlas,bloom,.30+.48*smoothstep(32.,95.,footprint))*weights;
   float norm=clamp(.077+dot(mean,weights),.115,1.25);
   // In bright districts the pools around streets overlap. Preserve individual facility colors.
   float blocks=budget.a,urban=smoothstep(.14,.49,signal);
   float framing=blocks*smoothstep(4.,16.,height);
   energy.r=mix(energy.r,mean.r,blocks*(.17+.37*urban)*(1.-.16*framing));
   // Ease the contrast of continuous arterial lines as individual blocks disappear.
   float aerial=smoothstep(26.,118.,height)*(1.-smoothstep(105.,230.,footprint));
   float peak=smoothstep(.08,.42,atlas.r-mean.r);
   energy=mix(energy,atlas*weights,.47*aerial);
   energy.r*=1.-aerial*(.11+.28*peak);
   #ifdef EARTH_MAPPED_LAMPS
   // Replace only the local street component. Facilities and unserved blocks keep their light.
   energy.r*=1.-.78*resolvedFixtures(localMeters);
   #endif
   float power=dot(budget.rgb,vec3(.2126,.7152,.0722));
   // Mix pale resolved cores with the warmer glow from surrounding streets.
   vec3 tint=mix(vec3(1.03,.99,.96),vec3(1.6,.835,.28),smoothstep(.04,.42,energy.r));
   tint+=blocks*mix(vec3(.44,-.07,-.48),vec3(.10,.01,-.15),urban);
   float nearField=1.-smoothstep(2.,10.,height);
   tint=mix(tint,vec3(1.),nearField*(.54+.44*urban));
   tint=mix(tint,vec3(2.,.78,.21),aerial*(.76-.59*peak));
   energy.r*=1.+nearField*peak;
   energy.gba*=1.+.8*nearField;
   vec3 street=power*max(tint,vec3(.06));
   float resolved=0.;
   #ifdef EARTH_STYLIZED_ROADS
   resolved=buildingLightBlend*(1.-smoothstep(2.3,6.2,length(localMeters)*.001));
   street*=1.-.32*(buildingLightBlend-resolved);
   #endif
   street*=mix(vec3(1.),vec3(.34,.22,.14),resolved);
   // The close view already has individual lamps and ground pools.
   street*=1.-.71*nearby;
   vec3 detail=(.038-.018*nearby)*budget.rgb+street*energy.r+power*(vec3(1.5,.66,.19)*energy.g+
               vec3(.82,1.07,1.24)*energy.b+vec3(1.18,.98,.76)*energy.a);
   // Keep the brightest sources visible through the overlapping pools of light.
   float source=energy.r+.72*(energy.g+energy.b+energy.a);
   // At orbital scale the mapped lines are mostly arterials. Keep a textured
   // neighborhood component, especially where smaller streets are absent.
   float core=smoothstep(.10,.53,source);
   detail*=1.+orbit*(core*(.78+.60*core)-.25);
   // Use the measured radiance to separate bright districts from unlit outskirts.
   detail*=exp2(aerial*(1.65*smoothstep(.2,.73,signal)-.33));
   detail+=orbit*urban*budget.rgb*norm*.23*detailGain*detailGain;
   detail*=1.+blocks*(.26-.17*urban+.8*smoothstep(.21,.81,source));
   detail*=1.+nearField*(1.-.85*urban+.85*smoothstep(.1,.6,energy.g+energy.b+energy.a));
   // Fall back to the measured neighborhood as coarse road texels stretch across the screen.
   float coarse=(1.-smoothstep(.22,.91,gain))*(1.-smoothstep(2.5,11.,footprint*gain));
   detail=mix(detail,norm*budget.rgb*.93,.86*coarse);
   // Ease the neighborhood normalization as individual emitters disappear.
   // Keep junctions bright without treating a whole through road as one lamp.
   vec3 mapped=detail/norm;
   if(framing>0.){
    float density=dot(mean,weights);
    float sites=energy.g+energy.b+energy.a;
    float ridge=smoothstep(.02,.31,energy.r+sites-density);
    float weight=(.45+3.1*norm)*(.82+.79*smoothstep(.018,.28,density));
    weight*=1.-.32*smoothstep(.01,.30,energy.r)*energy.r/(energy.r+sites+.006);
    vec3 block=mapped*weight*(1.+2.65*ridge)*(1.-.60*smoothstep(.08,.52,sites));
    float luma=dot(block,vec3(.24,.68,.08));
    vec3 lamps=mix(vec3(1.62,.79,.18),vec3(.56,1.07,1.36),smoothstep(.06,.43,energy.b+.27*energy.a));
    block=mix(block,lamps*luma,.55);
    mapped=mix(mapped,block/(1.+1.46*luma),framing);
   }
   lit+=night*edge*resolve*(mapped-budget.rgb);
   #ifdef EARTH_DISTRICT_SOURCES
   if(gain<.75){
    // Reuse the filtered road and facility sample on each side of the atlas fade.
    float evidence=atlas.r+1.7*facilityGain.x*(atlas.g+atlas.b+atlas.a*facilityGain.y);
    return edge*smoothstep(.001,.023,evidence)*(.55+smoothstep(.08,.4,evidence));
   }
   #endif
   return 0.;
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
 return 0.;
}
void addRoadLights(inout vec3 lit,vec2 roadCoord,float signal,float night,float height,float regionalNight,float rangeKm,vec3 albedo,vec4 budget,float footprint){
 float surface=smoothstep(.02,.31,dot(albedo,vec3(.2126,.7152,.0722)));
 float detailGain=mix(.08+.43*surface,.58+.60*surface,smoothstep(.7,9.,rangeKm));
 #ifdef EARTH_DISTRICT_SOURCES
 vec2 grid=roadCoord*roadGrid.xy+roadGrid.zw;
 vec2 ax=dFdx(grid),ay=dFdy(grid);
 #endif
 vec2 gain=roadGain;
 if(budget.x<0.){
  // Foreshortened lines lose projected width at grazing angles.
  float slope=height/max(.01,rangeKm);
  gain=min(vec2(1.),roadGain*mix(3.6,1.,smoothstep(.08,.62,slope)));
  night*=1.+.20*regionalNight*smoothstep(.1,.85,slope);
  night*=mix(1.,mix(.18,1.,smoothstep(.2,1.65,rangeKm)),regionalNight);
 }
 float fade=smoothstep(0.,1.,roadFade);
 float nearby=(1.-smoothstep(2.2,7.2,rangeKm))*(1.-smoothstep(2.,23.,footprint));
 vec3 nearLit=lit;
 float coverage=0.;
 float reach=budget.x>=0.?22.:4.;
 if(nearRoadScale.x>0. && (nearRoadScale.z>0. || fade<1.) && rangeKm<reach && night>0.){
  vec2 p=roadCoord*nearRoadUv.xy+nearRoadUv.zw;
  vec2 edge=min(p,1.-p);
  coverage=smoothstep(.03,.18,min(edge.x,edge.y))*(1.-smoothstep(.25*reach,reach,rangeKm));
  if(coverage>0.){
   roadLayer(nearLit,p,p*nearRoadScale.xy+vec2(0.,nearRoadScale.z),signal,night,height,regionalNight,1.,detailGain,budget,footprint,nearby);
   if(roadScale.z==0.) nearLit=mix(lit,nearLit,fade);
   if(coverage>=1.){ lit=nearLit; return; }
  }
 }
 // Keep the surrounding district visible as the first fine tiles fade in.
 vec2 rim=min(roadCoord,1.-roadCoord);
 float backing=budget.x>=0. && gain.y<gain.x ? 1.-smoothstep(0.,.14,min(rim.x,rim.y)) : 0.;
 float oldDensity=0.;
 vec3 outgoing=lit;
 if(roadScale.z>0. && (fade<1. || backing>0.)){
  vec2 old=roadCoord*previousRoadUv.xy+previousRoadUv.zw;
  oldDensity=roadLayer(outgoing,old,old*roadScale.zw+vec2(0.,roadScale.y),signal,night,height,regionalNight,gain.y,detailGain,budget,footprint,nearby);
 }
 lit+=(outgoing-lit)*backing;
 float newDensity=roadLayer(lit,roadCoord,roadCoord*roadScale.xy,signal,night,height,regionalNight,gain.x,detailGain,budget,footprint,nearby);
 lit=mix(mix(outgoing,lit,fade),nearLit,coverage);
 #ifdef EARTH_DISTRICT_SOURCES
 float density=mix(oldDensity,newDensity,fade*(1.-backing))*(1.-coverage);
 if(density>0. && rangeKm>3.4 && rangeKm<34. && height<12. && signal>.03){
  float show=smoothstep(3.4,7.3,rangeKm)*(1.-smoothstep(22.,34.,rangeKm))*(1.-smoothstep(3.,12.,height));
  float wet=smoothstep(.012,.09,albedo.b-albedo.r);
  float reflectance=mix(.35,1.,surface*(1.-.86*wet));
  float size=max(length(ax),length(ay));
  for(int j=0;j<2;++j){
   float filterWeight=1.-smoothstep(.46,1.44,size);
   if(j!=0)filterWeight*=smoothstep(.46,1.44,2.*size);
   if(filterWeight>.001)
    lit+=1.72*parcelLights(grid,ax,ay)*(show*density*reflectance*filterWeight*night*smoothstep(.03,.49,signal));
   size*=.5;grid*=.5;ax*=.5;ay*=.5;
  }
 }
 #endif
}
`;
export { detail, roads, regional };
