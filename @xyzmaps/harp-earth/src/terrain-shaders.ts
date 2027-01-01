import * as waterOrbitModule from "./water-orbit.ts";
import * as oceanReliefModule from "./ocean-relief.ts";
import * as panoramaSamplingModule from "./panorama-sampling.ts";
import * as localShadowsModule from "./local-shadows.ts";
import * as waterReflectionsModule from "./water-reflections.ts";
import * as waterLightingModule from "./water-lighting.ts";
import * as atmosphereCacheModule from "./atmosphere-cache.ts";
import * as cloudShadowCacheModule from "./cloud-shadow-cache.ts";
import * as aerialViewModule from "./aerial-view.ts";
import * as nightEmissionModule from "./night-emission.ts";
import * as EarthAtmosphere from "./atmosphere.ts";
import * as EarthEnvironment from "./environment.ts";
// WebGL 1 requires statically indexed samplers. Unused slots compile out on
// devices with fewer texture units, and the orbital material uses none.
const DETAIL_SLOTS = 8;
const detailDeclarations = Array.from(
    { length: DETAIL_SLOTS },
    (_, i) => `
#if EARTH_DETAIL_SLOTS > ${i}
#if defined(EARTH_SHARED_OVERVIEW) && ${i} == 0
#define detailMap0 earthMap
#else
uniform sampler2D detailMap${i};
#endif
uniform vec4 detailUv${i};
uniform float detailFade${i};
uniform vec4 detailEdges${i};
#endif`
).join("\n");
const detailSampling = Array.from(
    { length: DETAIL_SLOTS },
    (_, i) => `
#if EARTH_DETAIL_SLOTS > ${i}
if(detailFade${i}>0.) albedo=applyDetail(albedo,detailMap${i},detailUv${i},detailFade${i},detailEdges${i});
#endif`
).join("\n");
const vertex = `#include <common>
 #include <logdepthbuf_pars_vertex>
 uniform vec3 cameraKm;varying vec2 tileUv;varying vec3 localMeters;varying vec3 worldNormal;varying float surfaceAltitude;
 #ifndef EARTH_ORBITAL
 attribute float terrainSourceOffset;attribute vec3 terrainSourceNormal;
 uniform float terrainSourceScale;uniform float terrainNormalMix;
 #endif
 void main(){tileUv=uv;vec3 local=position;vec3 shadingNormal=normal;
 #ifndef EARTH_ORBITAL
 local.z+=terrainSourceOffset*terrainSourceScale;
 shadingNormal+=terrainSourceNormal*terrainNormalMix;
 #endif
 vec4 world=modelMatrix*vec4(local,1.);localMeters=world.xyz;vec3 worldKm=localMeters*.001+cameraKm;worldNormal=mat3(modelMatrix)*shadingNormal;surfaceAltitude=length(worldKm)-6378.137;gl_Position=projectionMatrix*modelViewMatrix*vec4(local,1.);
 #include <logdepthbuf_vertex>
 }`;
const fragment = `precision highp float;
 #include <logdepthbuf_pars_fragment>
 uniform vec4 regionalTint;
 uniform float overlayMode;uniform float contoursEnabled;uniform float hillshadeStrength;uniform sampler2D parentMap;uniform vec4 parentUv;uniform float parentBase;uniform vec4 edgeMask;uniform float parentCoversTile;uniform sampler2D fromMap;uniform sampler2D toMap;uniform sampler2D earthMap;uniform vec4 fromUv;uniform vec4 toUv;uniform float fromBase;uniform float toBase;uniform float blend;
 varying vec2 tileUv;vec3 worldKm;varying vec3 localMeters;varying vec3 worldNormal;varying float surfaceAltitude;
 uniform mat4 inverseProjection;
 ${EarthAtmosphere.glsl}
 #ifdef EARTH_AERIAL_ATLAS
 ${aerialViewModule.coordinates}
 #define EARTH_CLOUD_SHADOW_CACHE
 ${cloudShadowCacheModule.coordinates}
 #endif
 #ifdef EARTH_ATMOSPHERE_CACHE
 ${atmosphereCacheModule.sampleGLSL}
 #endif
 ${EarthEnvironment.glsl}
 #ifdef EARTH_STYLIZED_ROADS
 uniform vec4 roadUv;
 ${nightEmissionModule.roads}
 #endif
 #if defined(EARTH_MAPPED_WATER) && defined(EARTH_AERIAL_ATLAS)
 ${waterLightingModule.glsl}
 ${waterReflectionsModule.planarSampling}
 uniform sampler2D mappedWater;
 uniform vec4 waterUv;uniform vec2 waterPhase;uniform float waveDetail;uniform vec4 waterFades[4];
 vec2 mappedSlopes(vec2 p,float plane){
   vec2 at=fract(p)*128.+vec2(1.,1025.);
   vec2 texel=vec2(1./1024.,1./1154.);
   at.x+=plane*130.;
   vec2 q=at*texel;
   return vec2(texture2D(mappedWater,q).r,texture2D(mappedWater,q+vec2(130./1024.,0.)).r)-.5;
 }
 // Both sides of a tile edge approach the lesser availability. A missing
 // neighbor fades the reflection out without softening a mapped shoreline.
 float waterFade(vec2 cell){
   if(min(cell.x,cell.y)<0.||max(cell.x,cell.y)>=4.)return 0.;
   vec4 row=cell.y<1.?waterFades[0]:cell.y<2.?waterFades[1]:cell.y<3.?waterFades[2]:waterFades[3];
   return cell.x<1.?row.x:cell.x<2.?row.y:cell.x<3.?row.z:row.w;
 }
 vec3 waterLight(vec3 lit,vec3 photographicColor,vec3 up,vec3 direct,float day,float night){
   if(aerialViewEnabled<.5)return lit;
   vec2 uv=tileUv*waterUv.xy+waterUv.zw,edge=min(uv,1.-uv);
   if(min(edge.x,edge.y)<=0.)return lit;
   vec2 tile=uv*4.,cell=floor(tile),offset=fract(tile)-.5;
   vec2 neighbor=cell+sign(offset);
   // Keep nearby reflections up to the boundary, widening only for foreshortened tiles.
   float width=mix(.006,.45,smoothstep(.6,2.,length(cameraKm-worldKm)));
   vec2 t=smoothstep(vec2(.5)-width,vec2(.5),abs(offset));
   float fade=waterFade(cell);
   float x=min(fade,waterFade(vec2(neighbor.x,cell.y)));
   float y=min(fade,waterFade(vec2(cell.x,neighbor.y)));
   float corner=min(min(x,y),waterFade(neighbor));
   float coverage=texture2D(mappedWater,uv*vec2(1.,1024./1154.)).r;
   float mask=coverage*mix(mix(fade,x,t.x),mix(y,corner,t.x),t.y);
   if(mask<.003)return lit;
   #ifdef EARTH_WATER_DEBUG
   return mix(lit,vec3(.04,.85,.28),mask);
   #endif
   vec2 p=(uv+waterPhase)*128.,motion=cloudTime*vec2(.008,.004);
   float footprint=max(fwidth(p.x),fwidth(p.y));
   vec2 slope=vec2(0.);
   vec2 group=waveGroupPhase(worldKm);
   if(waveDetail>.5 && footprint<.22){
    slope=.13*mappedSlopes(p+motion+group,0.)*(1.-smoothstep(.055,.22,footprint));
    if(footprint<.09)slope+=.082*crossingWaveSlope(mappedSlopes(crossingWaveUv(p)+motion*1.7-group.yx,2.))*(1.-smoothstep(.018,.09,footprint));
   }
   #ifdef EARTH_OFFSHORE
   // NAIP flight strips can record different sun glitter over the same sea.
   // Keep the photographed shallows and let the current sky light open water.
   vec2 shoreUv=(vec2(648.5,1025.5)+clamp(uv*128.-.5,0.,127.))/vec2(1024.,1154.);
   float offshore=smoothstep(.23,.88,texture2D(mappedWater,shoreUv).r);
   // Wide turquoise shoals can extend well beyond the mapped shoreline.
   float cyan=min(photographicColor.g,photographicColor.b)-photographicColor.r;
   float suppress=.92*offshore*smoothstep(.01,.2,day)*(1.-smoothstep(.11,.26,cyan));
   vec3 ocean=vec3(.020,.062,.085);
   lit=mix(lit,ocean*(vec3(.2,.28,.34)+direct*max(day,0.)),suppress);
   photographicColor=mix(photographicColor,ocean,suppress);
   #ifndef EARTH_WATER_MODEL
   slope*=1.+1.5*suppress;
   #endif
   #endif
   vec3 east=normalize(vec3(-up.y,up.x,0.)),north=cross(up,east);
   #ifdef EARTH_WATER_MODEL
   float localWind=waterWind;
   #ifdef EARTH_WATER_BODY
   vec2 fetchUv=(vec2(520.5,1025.5)+clamp(uv,0.,1.)*127.)/vec2(1024.,1154.);
   float fetch=texture2D(mappedWater,fetchUv).r;
   localWind*=mix(.13,1.,smoothstep(0.,1.,fetch));
   #endif
   slope*=sqrt(localWind/.45);
   #endif
   #ifdef EARTH_WATER_BODY
   if(waveDetail>.5 && footprint<.015)
     slope+=mappedSlopes(p*13.+group.yx*2.+cloudTime*vec2(.031,-.022),2.)*.085*sqrt(localWind)*(1.-smoothstep(.003,.015,footprint));
   vec3 n=normalize(up+slope.x*east+slope.y*north+waterSwell(worldKm,up,.018*sqrt(localWind/max(.001,waterWind)),group));
   #else
   vec3 n=normalize(up+slope.x*east+slope.y*north);
   #endif
   vec3 view=normalize(cameraKm-worldKm),r=reflect(-view,n);
   vec3 trans,sky=cachedAerial(normalize(r+up*max(0.,.015-dot(r,up))),185.,trans);
   #ifdef EARTH_WATER_MODEL
   #ifdef EARTH_WATER_CLOUDS
   sky=reflectedClouds(sky,r,waterRoughness(smoothstep(.025,.22,footprint),localWind));
   #endif
   #ifdef EARTH_WATER_PLANAR
   sky=reflectedShore(sky,worldKm,r,localWind);
   #endif
   vec3 body=lit;
   #ifdef EARTH_WATER_BODY
   // Water photographs include the reflection of the sky on acquisition day.
   // Retain low-frequency underwater color. Suppress the old glint most
   // strongly at grazing angles, where the new reflection is visible.
   {
     vec3 rgb=photographicColor;
     float luminance=dot(rgb,vec3(.2126,.7152,.0722));
     vec3 scatter=rgb*(min(luminance,.048)/max(.001,luminance));
     float overhead=clamp(dot(view,up),0.,1.);
     vec3 transmitted=scatter*(vec3(.16,.23,.26)+direct*max(day,0.))*smoothstep(-.13,.08,day);
     // Only the shoreline determines confidence. The final blend already applies the tile fade.
     float confidence=smoothstep(.75,1.,coverage);
     body=mix(lit,transmitted,(1.-.66*overhead*overhead)*confidence);
     // Approximate subsurface return from blue-green excess in mapped water.
     // Neutral foam and warm sediment contribute little. Keep grazing reflections.
     float excess=max(0.,min(rgb.g,rgb.b)-rgb.r);
     // Suppress weak chroma steps from compressed photographs of dark water.
     float clearWater=excess/(excess+.024)*smoothstep(.004,.019,excess);
     // Bright reefs already carry substantial underwater color in the photograph.
     float bright=smoothstep(.015,.105,luminance);
     vec3 backscatter=clearWater*mix(vec3(.135,.67,1.17),vec3(.08,.35,.55),bright);
     // Dark green water can lack blue in the photo. Keep a diffuse return unless sediment is warm.
     float dark=(1.-bright)*(1.-smoothstep(0.,.025,rgb.r-rgb.b));
     backscatter+=vec3(.084,.21,.34)*dark*max(0.,1.-1.8*clearWater);
     body+=confidence*backscatter*smoothstep(.02,.67,overhead)*max(0.,day)*direct;
   }
   #endif
   vec2 disk=vec2(1.);
   #ifdef EARTH_WATER_PLANAR
   disk=mix(disk,waterDiskVisibility,waterSceneReady*(1.-smoothstep(.25,1.8,length(worldKm-waterOrigin))));
   #endif
   vec3 color=waterRadiance(body,sky,n,view,up,direct,day,smoothstep(.025,.22,footprint),localWind,disk);
   #else
   float fresnel=.0204+.9796*pow(1.-clamp(dot(n,view),0.,1.),5.);
   vec3 color=mix(lit*(1.-.50*night),sky,.65*fresnel);
   vec3 h=normalize(sunDirection+view);
   color+=direct*.36*pow(max(dot(n,h),0.),150.)*smoothstep(.01,.18,day);
   float lunar=max(0.,.5-.5*dot(moonDirection,sunDirection));
   color+=vec3(.72,.84,1.)*.14*night*lunar*lunar*smoothstep(.015,.15,dot(up,moonDirection))
        *pow(max(0.,dot(n,normalize(moonDirection+view))),130.);
   #endif
   return mix(lit,color,mask);
 }
 #endif
${localShadowsModule.glsl}
 ${panoramaSamplingModule.glsl}
 ${oceanReliefModule.glsl}
 ${waterOrbitModule.glsl}
 #ifdef EARTH_REFERENCE
 uniform sampler2D referenceMap;
 uniform vec4 referenceBounds;
 #endif
 // Restore mid-distance contrast lost to trilinear filtering. Keep full
 // filtering near street markings and on receding regional imagery.
 float photoBias(){
   #if defined(EARTH_CARTOGRAPHIC) || defined(EARTH_OPEN_IMAGERY)
   return 0.;
   #else
   float km=length(worldKm-cameraKm);
   return -.36*smoothstep(.75,2.,km)*(1.-smoothstep(24.,90.,km));
   #endif
 }
 ${detailDeclarations}
 #if EARTH_DETAIL_SLOTS > 0
 vec3 applyDetail(vec3 base,sampler2D page,vec4 transform,float fade,vec4 gaps){
   vec2 uv=tileUv*transform.xy+transform.zw;
   vec4 edges=vec4(uv.x,1.-uv.x,1.-uv.y,uv.y);
   vec4 derivative=fwidth(edges);
   if(any(lessThan(edges,vec4(0.)))) return base;
   // Feather a missing neighbour in screen pixels: a four-source-texel
   // apron is almost invisible across a multi-level transition. Joined
   // native neighbours keep all their edge detail.
   vec4 widths=clamp(derivative*(12.+8.*min(gaps,vec4(6.))),vec4(.004),vec4(.25));
   vec4 weights=mix(vec4(1.),smoothstep(vec4(0.),widths,edges),min(gaps,vec4(1.)));
   float weight=fade*min(min(weights.x,weights.y),min(weights.z,weights.w));
   // A cached page can shrink to a few pixels during a fast retreat.
   // Hand its colour back to the underlying image before it becomes a square.
   float pageSpan=max(derivative.x,derivative.z);
   weight*=1.-smoothstep(1./96.,1./24.,pageSpan);
   vec4 detail=texture2D(page,uv,photoBias());
   #ifdef EARTH_OPEN_IMAGERY
   weight*=detail.a;
   #endif
   vec3 detailColor=pow(detail.rgb,vec3(2.2));
   return mix(base,detailColor,weight);
 }
 #endif
 // Northwest illumination in each point's local tangent plane. Flat ground
 // has a gain of one; the same measured slope drives every terrain layer.
 float reliefGain(vec3 up,vec3 normal){
   vec3 east=vec3(-up.y,up.x,0.)/max(length(up.xy),.00001);
   vec3 northwest=(cross(up,east)-east)*.707107;
   float slope=dot(normal,northwest)/max(.25,dot(normal,up));
   return clamp(1.+2.7*slope,.38,1.52);
 }
 vec3 overviewColor(sampler2D panorama){vec3 radial=normalize(worldKm);vec2 globalUv=vec2(atan(radial.y,radial.x)/6.2831853+.5,asin(clamp(radial.z,-1.,1.))/3.14159265+.5);return pow(samplePanorama(panorama,globalUv).rgb,vec3(2.2));}
 vec3 imageColor(sampler2D image,vec4 transform,float useBase){
   if(useBase>.5)return overviewColor(image);
   vec4 pixel=texture2D(image,tileUv*transform.xy+transform.zw,photoBias());
   #ifdef EARTH_OPEN_IMAGERY
   return mix(overviewColor(earthMap),pow(pixel.rgb,vec3(2.2)),pixel.a);
   #else
   return pow(pixel.rgb,vec3(2.2));
   #endif
 }
 void main(){
 worldKm=cameraKm+localMeters*.001;
 #include <logdepthbuf_fragment>
 #ifdef EARTH_ORBITAL
 vec3 albedo=imageColor(earthMap,vec4(1.,1.,0.,0.),1.);
 #else
 vec3 albedo=imageColor(toMap,toUv,toBase);
 if(blend<1.) albedo=mix(imageColor(fromMap,fromUv,fromBase),albedo,blend);
 vec4 edgeDistance=vec4(tileUv.x,1.-tileUv.x,1.-tileUv.y,tileUv.y);
 // A neighbouring page has valid imagery only on the shared line.
 // Outside its footprint the sampler repeats the last texel. Reserve the
 // wide LOD feather for a geographically overlapping parent.
 vec4 footprint=max(fwidth(edgeDistance),vec4(1.e-8));
 vec4 widths=parentCoversTile>.5
   ? clamp(footprint*(12.+8.*min(edgeMask,vec4(6.))),vec4(.004),vec4(.20))
   : footprint;
 vec4 weights=min(edgeMask,vec4(1.))*(1.-smoothstep(vec4(0.),widths,edgeDistance));
 float edge=max(max(weights.x,weights.y),max(weights.z,weights.w));
 #if __VERSION__ >= 300 || defined(GL_EXT_shader_texture_lod)
 if(any(greaterThan(regionalTint,vec4(0.)))){
   vec4 ramp=regionalTint*min(edgeMask,vec4(1.))*(1.-smoothstep(vec4(0.),clamp(footprint*128.,vec4(.01),vec4(.38)),edgeDistance));
   float tint=max(max(ramp.x,ramp.y),max(ramp.z,ramp.w));
   if(tint>0.){
     // Compare the same geographic footprint in both mip chains. A neighbour
     // only overlaps along the edge, so extend its tint without copying detail.
     vec2 coarseUv=clamp(tileUv*parentUv.xy+parentUv.zw,0.,1.);
     vec2 q=(coarseUv-parentUv.zw)/parentUv.xy;
     vec3 coarse=texture2DLodEXT(parentMap,coarseUv,5.).rgb;
     vec3 fine=texture2DLodEXT(toMap,q*toUv.xy+toUv.zw,6.).rgb;
     vec3 offset=clamp(coarse-fine,vec3(-.09),vec3(.09));
     albedo=pow(max(vec3(0.),pow(albedo,vec3(1./2.2))+offset*tint),vec3(2.2));
   }
 }
 #endif
 // When a lone sharp mesh recedes, match its broad photographic tint
 // to the surrounding level while keeping the fine contours visible.
 // Only an overlapping ancestor can supply colour inside the mesh.
 float span=max(fwidth(tileUv.x),fwidth(tileUv.y));
 float matchTone=parentCoversTile*smoothstep(1./192.,1./48.,span)*blend;
 if(edge>0. || matchTone>0.){
   vec3 coarse=imageColor(parentMap,parentUv,parentBase);
   if(matchTone>0. && toBase<.5){
     vec3 broad=pow(texture2D(toMap,tileUv*toUv.xy+toUv.zw,3.).rgb,vec3(2.2));
     albedo=max(vec3(0.),albedo+matchTone*(coarse-broad));
   }
   albedo=mix(albedo,coarse,edge*blend);
 }
 #ifndef EARTH_CARTOGRAPHIC
 ${detailSampling}
 #endif
 #endif
 vec3 radial=normalize(worldKm),normal=normalize(worldNormal);vec3 surface=radial*(planetRadius+max(surfaceAltitude,0.));float day=dot(radial,sunDirection);
 #ifndef EARTH_ORBITAL
 float relief=reliefGain(radial,normal);
 #ifdef EARTH_CARTOGRAPHIC
 {
 #else
 if(overlayMode>.5){
 #endif
   #ifdef EARTH_REFERENCE
   vec2 merc=vec2(atan(radial.y,radial.x),.5*log((1.+clamp(radial.z,-.99999,.99999))/(1.-clamp(radial.z,-.99999,.99999))));
   vec2 uv=(merc-referenceBounds.xy)/referenceBounds.zw;
   if(all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.))))
       albedo=pow(texture2D(referenceMap,uv).rgb,vec3(2.2));
   #endif
   vec3 ink=pow(albedo,vec3(1./2.2));
   float gain=mix(1.,relief,hillshadeStrength);
   ink=ink*min(1.,gain)+(1.-ink)*max(0.,gain-1.);
   float height=surfaceAltitude*1000.;
   float footprint=max(fwidth(height),.1);
   float dist=abs(mod(height+12.5,25.)-12.5);
   float contour=(1.-smoothstep(0.,footprint,dist))*smoothstep(1.,3.,abs(height))*(1.-smoothstep(3.,8.,footprint));
   gl_FragColor=vec4(ink*(1.-.18*contour*contoursEnabled),1.);
   return;
 }
 vec3 photographicColor=albedo;
 #endif
 #ifndef EARTH_CARTOGRAPHIC
 if(oceanReliefWeight>0.) albedo=oceanCartography(albedo,earthMap,earthUv(radial));
 vec3 delta=surface-cameraKm;float distance=length(delta);
 albedo=photographicReflectance(albedo,day);
 #ifndef EARTH_ORBITAL
 // Apply relief after inverting the display curve so it cannot clip bright snow.
 albedo*=mix(1.,relief,.18*hillshadeStrength*smoothstep(0.,.25,day));
 float brightness=dot(photographicColor,vec3(.2126,.7152,.0722));
 float contrast=(.90-brightness)*mix(-.18,.36,smoothstep(.04,.48,brightness));
 albedo*=1.+contrast*landscapeWeight(distance,smoothstep(0.,.35,day));
 #endif
 float diffuse=max(dot(normal,sunDirection),0.);vec3 direct=sunlight(surface)*cloudShadow(surface);
 #ifdef EARTH_SUN_SHADOW
 direct*=mix(.25,1.,groundSun(worldKm,normal));
 #endif
 vec3 lit=albedo*(surfaceAmbient(radial,normal,day,vec3(.025)+vec3(.28,.34,.43)*smoothstep(-.12,.18,day))+direct*photoDiffuse(day,diffuse));
 #ifndef EARTH_ORBITAL
 // Roll off bright snow toward 6.4 before the display curve clips at 7.24.
 float peak=max(lit.r,max(lit.g,lit.b));
 if(peak>4.){
   float excess=peak-4.;
   lit*=(4.+2.4*excess/(2.4+excess))/peak;
 }
 #endif
 #ifdef EARTH_WATER_ORBIT
 lit+=orbitalGlint(radial,normalize(cameraKm-worldKm),earthUv(radial),direct);
 #endif
 float night=nightWeight(surface)*lightsEnabled,signal=0.;
 vec4 budget=vec4(-1.);
 float pixelMetres=1000.*max(length(dFdx(worldKm)),length(dFdy(worldKm)));
 if(night>0.){
  signal=citySignal(surface);
  #ifdef EARTH_LOCAL_LIGHTS
  if(nightRadiance>0. && regionalNight>0.){
   // Use camera depth for exposure so the edges of a level surface do not brighten.
   float lightDepth=-(viewMatrix*vec4(delta,0.)).z;
   budget=districtEmission(signal,pixelMetres,lightDepth,-dot(radial,delta)/max(distance,.00001),inverseProjection[1][1]);
   lit*=1.-.9*night*smoothstep(1.3,12.,lightDepth);
  }
  #endif
  lit+=night*(budget.x>=0.?budget.rgb:citySurfaceEmission(albedo,signal,length(cameraKm)-planetRadius,pixelMetres,regionalNight));
 }
 #ifdef EARTH_STYLIZED_ROADS
 addRoadLights(lit,tileUv*roadUv.xy+roadUv.zw,signal,night,max(0.,length(cameraKm)-planetRadius),regionalNight,distance,albedo,budget,pixelMetres);
 #endif
 #if defined(EARTH_LOCAL_LIGHTS) && !defined(EARTH_ORBITAL)
 if(budget.x>=0. && distance<7.2 && pixelMetres<23.){
  // The daytime photo is a rough diffuse receiver. Green cover returns less light.
  float chroma=(photographicColor.g-.69*photographicColor.r-.31*photographicColor.b)/(.026+brightness);
  float reflectance=.70+min(.59,.94*brightness)-.27*smoothstep(.055,.378,chroma);
  vec3 tint=clamp((photographicColor+.08)/(.08+brightness),.68,1.32);
  float nearby=(1.-smoothstep(2.2,7.2,distance))*(1.-smoothstep(2.,23.,pixelMetres));
  lit*=mix(vec3(1.),reflectance*mix(vec3(1.),tint,.31),.9*nearby*night);
 }
 #endif
 #if defined(EARTH_MAPPED_WATER) && defined(EARTH_AERIAL_ATLAS)
 lit=waterLight(lit,photographicColor,radial,direct,day,night);
 #endif
 vec3 transmission;vec3 haze;
 #ifdef EARTH_ATMOSPHERE_CACHE
 // Integrate the narrow grazing-angle band directly: a small cache cannot
 // resolve the rapidly changing horizon without introducing colored fringes.
 if(dot(normalize(cameraKm-surface),radial)<.2)
  haze=aerialPerspective(cameraKm,delta/max(distance,.00001),distance,transmission);
 else cachedAtmosphere(gl_FragCoord.xy/atmosphereViewport,haze,transmission);
 #else
 #ifdef EARTH_AERIAL_ATLAS
 if(aerialViewEnabled>.5 && distance<192.)haze=cachedAerial(delta/max(distance,.00001),distance,transmission);else
 #endif
 haze=aerialPerspective(cameraKm,delta/max(distance,.00001),distance,transmission);
 #endif
 #ifdef EARTH_LOCAL_LIGHTS
 haze+=cityAir(nightMap,lightsEnabled*regionalNight,delta/max(distance,.0001),distance);
 #endif
 gl_FragColor=vec4(displayColor(lit*transmission+haze),1.);
 #endif
 }`;

export { vertex, fragment, DETAIL_SLOTS };
