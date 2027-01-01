import * as lunarViewerModule from "./lunar-viewer.ts";
import * as lunarOrientationModule from "./lunar-orientation.ts";
import * as starAtlasModule from "./star-atlas.ts";
import * as nightEmissionModule from "./night-emission.ts";
import * as waterOrbitModule from "./water-orbit.ts";
import * as oceanReliefModule from "./ocean-relief.ts";
import * as lunarSurfaceModule from "./lunar-surface.ts";
import * as panoramaSamplingModule from "./panorama-sampling.ts";
import * as aerialViewModule from "./aerial-view.ts";
import * as skyViewModule from "./sky-view.ts";
import * as atmosphereCacheModule from "./atmosphere-cache.ts";
import * as ephemerisModule from "./ephemeris.ts";
import lunar_albedoData from "./lunar-albedo.json" with { type: "json" };
import multiple_scatteringData from "./multiple-scattering.json" with { type: "json" };
import atmosphere_lutData from "./atmosphere-lut.json" with { type: "json" };
/* Spherical atmosphere, in kilometres. Apache-2.0.
 * References: Maxime Heckel, On Rendering the Sky, Sunsets, and Planets;
 * Bruneton/Neyret atmospheric transmittance, Rayleigh and Cornette-Shanks phases.
 * Build-time optical-depth LUT avoids a nested light raymarch in every sky fragment.
 */

const baked = atmosphere_lutData;
const multiple = multiple_scatteringData;
const atlasHeight = baked.height + multiple.height;
const lunar = lunar_albedoData;
let lutData: Uint8Array<ArrayBuffer> | undefined;
function makeLut(THREE: typeof import("../three")) {
    // Shared immutable bytes; each renderer owns its own GPU texture.
    if (!lutData) {
        lutData = new Uint8Array(baked.width * atlasHeight * 4);
        lutData.set(Uint8Array.from(atob(baked.rgba), c => c.charCodeAt(0)));
        const extra = Uint8Array.from(atob(multiple.rgba), c => c.charCodeAt(0));
        for (let y = 0; y < multiple.height; y++)
            lutData.set(
                extra.subarray(y * multiple.width * 4, (y + 1) * multiple.width * 4),
                (baked.height + y) * baked.width * 4
            );
        // Two padded lunar strips occupy spare columns beside the 48×24
        // multiple-scattering table. The existing GPU allocation is sufficient.
        const values = Uint8Array.from(atob(lunar.data), v => v.charCodeAt(0));
        const half = lunar.height / 2;
        for (let bank = 0; bank < 2; bank++)
            for (let y = -1; y <= half; y++)
                for (let x = -1; x <= lunar.width; x++) {
                    const u = (x + lunar.width) % lunar.width,
                        v = Math.max(0, Math.min(lunar.height - 1, bank * half + y));
                    const col = multiple.width + bank * (lunar.width + 2) + 1 + x,
                        row = baked.height + 1 + y;
                    lutData[(row * baked.width + col) * 4] = values[v * lunar.width + u];
                }
    }
    const texture = new THREE.DataTexture(lutData, baked.width, atlasHeight, THREE.RGBAFormat);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}
const glsl = `
uniform sampler2D transmittanceLut;
uniform vec3 sunDirection;
uniform vec3 moonDirection;
uniform vec3 cameraKm;
const float planetRadius=6378.137;
const float atmosphereRadius=6478.137;
const vec3 betaR=vec3(.005802,.013558,.0331);
const vec3 betaO=vec3(.00065,.001881,.000085);
vec2 sphereInterval(vec3 origin,vec3 dir,float radius){
 // At the horizon, the two squared radii are about 4e7 km² and
 // their difference can represent only a few metres of camera altitude.
 float lengthOrigin=length(origin),c=(lengthOrigin-radius)*(lengthOrigin+radius);
 float b=dot(origin,dir),d=b*b-c;
 if(d<0.)return vec2(1e9,-1e9);
 float root=sqrt(d),farRoot=-b-(b>=0.?root:-root);
 if(abs(farRoot)<1e-8)return vec2(-b);
 float other=c/farRoot;return vec2(min(other,farRoot),max(other,farRoot));
}
vec2 airCoordinates(vec3 p){
 float r=length(p);
 return vec2(clamp(dot(p,sunDirection)/r*.5+.5,0.,1.),sqrt(clamp((r-planetRadius)/100.,0.,1.)));
}
vec3 directLight(vec2 uv){
 return texture2D(transmittanceLut,(uv*vec2(255.,63.)+.5)/vec2(256.,${atlasHeight}.)).rgb;
}
// The LUT already includes planet occlusion at this altitude, including peaks after sunset.
vec3 sunlight(vec3 p){return directLight(airCoordinates(p));}
vec3 scatteredLight(vec2 uv){
 vec3 encoded=texture2D(transmittanceLut,(uv*vec2(${multiple.width - 1}.,${multiple.height - 1}.)+vec2(.5,64.5))/vec2(256.,${atlasHeight}.)).rgb;
 return encoded*encoded;
}
vec3 densities(vec3 p){
 float h=max(length(p)-planetRadius,0.);
 return vec3(exp(-h/8.),exp(-h/1.2),max(0.,1.-abs(h-25.)/15.));
}
// Analytic integration of attenuation within each density sample. Replacing
// it with transmittance at the midpoint underestimates long, dense horizons.
vec3 scatterIntegral(vec3 tau, vec3 stepTrans){
 return mix(vec3(1.)-.5*tau,(1.-stepTrans)/max(tau,vec3(.0002)),step(vec3(.0002),tau));
}
// Preserve local and orbital exposure when looking across the landscape.
float landscapeWeight(float rangeKm,float daylight){
 return daylight*smoothstep(3.,18.,rangeKm)*(1.-smoothstep(45.,130.,rangeKm));
}
vec3 integrateAir(vec3 origin,vec3 dir,float start,float end,int steps,out vec3 transmission){
 transmission=vec3(1.);
 if(end<=start)return vec3(0.);
 float mu=dot(dir,sunDirection),g=.8;
 float phaseR=3./(16.*3.14159265)*(1.+mu*mu);
 float phaseM=3.*(1.-g*g)*(1.+mu*mu)/(8.*3.14159265*(2.+g*g)*pow(max(.001,1.+g*g-2.*g*mu),1.5));
 vec3 scatter=vec3(0.);
 bool nearDense=length(origin+dir*start)<length(origin+dir*end);
 for(int i=0;i<ATMOSPHERE_STEPS;i++){
  if(i>=steps)break;
  float a=float(i)/float(steps),b=float(i+1)/float(steps);
  float sa=nearDense?a*a:1.-(1.-a)*(1.-a),sb=nearDense?b*b:1.-(1.-b)*(1.-b);
  float ta=start+(end-start)*sa,tb=start+(end-start)*sb;
  float stepSize=tb-ta;
  float sampleDistance=(ta+tb)*.5;
 #ifdef EARTH_ORBIT_GROUND_STEPS
 // With quadratic spacing, midpoints underestimate dense air near the ground.
 // Bias toward the surface by a fraction of the shortest interval, calibrated
 // against 64-step day, dusk and ocean views. Keep the interval weights intact.
 if(steps==EARTH_ORBIT_GROUND_STEPS)sampleDistance+=.14*(end-start)/float(steps*steps);
 #endif
 vec3 p=origin+dir*sampleDistance,density=densities(p);
  vec3 tau=(betaR*density.x+vec3(.00444)*density.y+betaO*density.z)*stepSize;
  vec3 stepTrans=exp(-tau);
  vec2 airUv=airCoordinates(p);
  vec3 phaseSource=directLight(airUv)*(density.x*betaR*phaseR+density.y*vec3(.003996)*phaseM);
  phaseSource+=scatteredLight(airUv)*(density.x*betaR+density.y*vec3(.003996));
  scatter+=transmission*scatterIntegral(tau,stepTrans)*phaseSource*stepSize;
  transmission*=stepTrans;
 }
 // Keep the horizon bright, but taper the sky gain on rays into terrain.
 // Use accumulated extinction so a short path or thin mountain air stays clear.
 float down=smoothstep(.04,.55,-dot(normalize(origin+dir*end),dir));
 float loss=max(0.,1.-transmission.g);
 float orbitalView=smoothstep(100.,1400.,length(origin)-planetRadius);
 // The satellite imagery already contains blue haze. Reduce the added
 // chroma over sunlit ground while retaining the sky and grazing limb.
 float daylight=smoothstep(0.,.35,dot(normalize(origin+dir*end),sunDirection));
 float luminance=dot(scatter,vec3(.2126,.7152,.0722));
 scatter=mix(scatter,vec3(luminance),.56*orbitalView*down*daylight);
 // Short daylight paths into terrain need the surface gain even at low optical depth.
 float nearby=daylight*(1.-smoothstep(3.,18.,end));
 float gain=mix(8.,2.,mix(down*max(nearby,loss/(loss+.025)),1.,orbitalView));
 // Reduce added airlight over photographs without flattening the horizon.
 return scatter*gain*(1.-.55*down*landscapeWeight(end,daylight));
}
vec3 atmosphere(vec3 origin,vec3 dir,float limit,out vec3 transmission){
 vec2 interval=sphereInterval(origin,dir,atmosphereRadius);
 return integrateAir(origin,dir,max(0.,interval.x),min(limit,interval.y),ATMOSPHERE_STEPS,transmission);
}
// Night-exposed diffuse illumination. The lunar term follows the apparent
// phase, rises only above the local horizon, and lights the facing slope.
vec3 surfaceAmbient(vec3 up,vec3 normal,float day,vec3 daylight){
 float dark=1.-smoothstep(-.14,-.025,day);
 if(dark<=0.)return daylight;
 float altitude=dot(up,moonDirection),cosPhase=dot(moonDirection,sunDirection);
 float illuminated=clamp(.5-.5*cosPhase,0.,1.);
 float moon=illuminated*illuminated*smoothstep(-.012,.12,altitude);
 vec3 night=vec3(.008,.011,.017)+moon*(.013+.091*max(0.,dot(moonDirection,normal)))*vec3(.82,.92,1.);
 return mix(daylight,night*.40,dark);
}
// Both the resident globe and the streamed terrain use the same night exposure.
// The reference composite encodes display brightness, including saturated city cores.
float cityExposure(float value){return value/(1.+.75*value);}
vec3 citySurfaceEmission(vec3 albedo,float signal,float heightKm,float pixelMetres,float regional){
 float footprint=pow(max(0.,signal-.032),1.85);
 vec3 spill=albedo*vec3(.055,.046,.040)*footprint;
 spill+=regional*albedo*vec3(.11,.09,.065)*footprint*(.12+.88*smoothstep(6.,110.,pixelMetres));
 // Blend in logarithmic altitude so pulling back at a constant wheel rate
 // does not concentrate the entire change of exposure in a few frames.
 float orbit=smoothstep(log2(9.),log2(170.),log2(max(1.,heightKm)));
 // At regional scale the composite cannot resolve whole blocks. Use a
 // bounded amount of the observed surface contrast to break up flat cores.
 // Remove this modulation progressively as the surface itself becomes coarse.
 float surfaceDetail=1.-smoothstep(60.,380.,pixelMetres);
 float surfaceTone=smoothstep(.012,.28,dot(albedo,vec3(.2126,.7152,.0722)));
 float localContrast=mix(1.,mix(.48,1.12,surfaceTone),surfaceDetail);
 // Unresolved districts merge into a warm-white mean before the orbital composite.
 vec3 tint=mix(vec3(1.,.66,.37),vec3(.88,.72,.57),regional*(1.-orbit));
 vec3 city=tint*.46*footprint*localContrast;
 // Saturated composites already cover entire districts. Reserve headroom
 // for resolved streets, returning smoothly to normal orbital exposure.
 float district=regional*smoothstep(30.,110.,heightKm)*(1.-smoothstep(180.,460.,heightKm));
 return mix(spill,city*(1.-.34*district),orbit);
}
#ifdef EARTH_LOCAL_LIGHTS
// RGB carries the diffuse light. Alpha shares the city-scale blend with the road atlas.
vec4 districtEmission(float signal,float footprint,float depthKm,float viewCosine,float tanHalfFov){
 // For a long lens, base exposure on the distance giving the same span at 40 degrees.
 // Blend back to physical distance once the frame covers the whole city.
 float spanKm=2.*depthKm*tanHalfFov;
 float framedKm=min(depthKm,spanKm*1.375);
 float exposureKm=mix(framedKm,depthKm,smoothstep(20.,62.,framedKm));
 float distant=smoothstep(.55,6.5,exposureKm);
 // Lift faint measured streets without turning unlit ground into an emitter.
 float flux=signal*(signal+.13*(1.-smoothstep(.12,.5,signal)))*(.029+.095*distant+.057*smoothstep(8.,29.,exposureKm));
 // Keep the diffuse glow warm white. Only resolved lights carry local color.
 vec3 tone=mix(vec3(1.35,.89,.53),vec3(1.58,.80,.32),smoothstep(38.,165.,footprint));
 // Compensate for unresolved lights without overexposing grazing foreground pixels.
 float scale=min(footprint,2.*depthKm);
 float broad=smoothstep(60.,640.,scale);
 // Retain some city exposure while the vector atlas loads or changes level.
 float city=smoothstep(2.5,11.,exposureKm)*(1.-smoothstep(30.,90.,exposureKm));
 tone=mix(tone,vec3(1.1,.97,.86),city*smoothstep(.14,.49,signal));
 tone=mix(tone,vec3(1.32,.94,.56),broad*(.32+.68*smoothstep(.12,.62,signal)));
 // Orbital mipmaps average square-root intensities, dimming sparse cities most.
 float sparse=smoothstep(3000.,16700.,scale)*(1.-smoothstep(.16,.47,signal));
 float gain=1.+.44*city+.54*broad+1.05*smoothstep(2200.,8000.,scale)+3.1*sparse;
 // Oblique views compress many more lights into each pixel than nadir views.
 float oblique=1.-smoothstep(.25,.90,viewCosine);
 float aerial=smoothstep(.5,3.,depthKm)*(1.-distant);
 float orbital=smoothstep(35.,230.,depthKm)*(1.-smoothstep(1100.,4500.,depthKm));
 // A long lens resolves lights that merge into a single pixel in a wide orbital view.
 float resolved=smoothstep(.55,.9,viewCosine)*
                (1.-smoothstep(85.,320.,max(scale,spanKm)));
 tone=mix(tone,vec3(1.17,.965,.74),.88*orbital*(1.-resolved));
 gain*=1.+4.1*aerial*oblique+orbital*mix(4.,24.,oblique)*(1.-resolved)*smoothstep(.012,.075,signal);
 // Keep the diffuse satellite signal from clipping before adding mapped lights.
 gain*=1.-.30*city*smoothstep(.56,.80,signal);
 gain*=1.+resolved*smoothstep(64.,185.,depthKm)*orbital*mix(-.15,.16,smoothstep(.18,.46,signal));
 // Preserve dark gaps between the brightest clusters in regional views.
 float contrast=smoothstep(55.,140.,spanKm)*(1.-smoothstep(580.,2400.,spanKm));
 gain*=1.+contrast*(1.35*smoothstep(.14,.63,signal)-.325);
 // Both the sky fallback and the terrain see the same haze near the horizon.
 float veil=smoothstep(5.5,14.,depthKm)*(1.-smoothstep(3.,15.,length(cameraKm)-planetRadius));
 tone=mix(tone,dot(tone,vec3(.24,.67,.09))*vec3(.90,1.,1.08),.51*veil);
 return vec4(tone*flux*gain,city);
}
#endif
vec3 aerialPerspective(vec3 origin,vec3 dir,float distance,out vec3 transmission){
 // Below the top of the atmosphere the camera-to-surface segment needs
 // no sphere intersection. Increase samples with path length and relief.
 float heightChange=distance*abs(dot(normalize(origin+dir*(distance*.5)),dir));
 if(distance<20. && heightChange<.8) return integrateAir(origin,dir,0.,distance,1,transmission);
 if(distance<40. && heightChange<2.) return integrateAir(origin,dir,0.,distance,2,transmission);
 if(distance<100. && heightChange<4.) return integrateAir(origin,dir,0.,distance,4,transmission);
 return atmosphere(origin,dir,distance,transmission);
}
// Reduce the flat photographic fill at grazing angles so the sun lights facing slopes.
float photoDiffuse(float day,float incidence){
 return mix(incidence,1.,.45*smoothstep(-.02,.12,day));
}
// Satellite photographs are already display-referred. Undo our filmic curve
// before relighting so a unit-lit photo round-trips through displayColor.
vec3 photographicRadiance(vec3 displayLinear){
 vec3 a=max(vec3(.001),2.51-2.43*displayLinear),b=.03-.59*displayLinear;
 return (sqrt(b*b+.56*a*displayLinear)-b)/(2.*a);
}
// Inverting a display curve per channel turns tiny tints in clipped snow
// into huge differences in radiance. Under moonlight the photo supplies
// diffuse reflectance; reserve the inverse display transform for daylight.
vec3 photographicReflectance(vec3 linearPhoto,float sunElevation){
 vec3 reflectance=clamp(linearPhoto,0.,1.);
 float daylight=smoothstep(-.05,.14,sunElevation);
 if(daylight<=0.)return reflectance;
 vec3 radiance=photographicRadiance(reflectance);
 // The inverse curve becomes steep near white. In bright, pale highlights
 // recover the exposure using a shared gain, keeping the source channel ratios.
 float low=min(reflectance.r,min(reflectance.g,reflectance.b));
 float high=max(reflectance.r,max(reflectance.g,reflectance.b));
 float shoulder=smoothstep(.65,.92,low);
 radiance=mix(radiance,reflectance*(max(radiance.r,max(radiance.g,radiance.b))/max(high,.001)),shoulder);
 return mix(reflectance,radiance,daylight);
}
vec3 displayColor(vec3 color){
 color=max(color,vec3(0.));
 // Fitted filmic response, followed by exactly one linear-to-display conversion.
 color=clamp((color*(2.51*color+.03))/(color*(2.43*color+.59)+.14),0.,1.);
 return pow(color,vec3(1./2.2));
}
`;
export type SkyUniforms = ReturnType<typeof createUniforms>;
function createUniforms(THREE: typeof import("../three"), localLights: boolean | undefined, options: {surfaceFallback?: boolean; orbitWater?: boolean; orbitalCache?: boolean}) {
    return {
        ...(localLights ? {
            roadAtlas: { value: null as import("three").Texture | null },
            fallbackRoadUv: { value: new THREE.Vector4(0, 0, 0, 0) },
            fallbackRoadHeight: { value: 0 }
        } : {}),
        ...(options.orbitWater ? {globalWaterMask:{value:null as import("three").Texture | null},globalWaterStrength:{value:0}} : {}),
        aerialViewEnabled: { value: 0 },
        oceanReliefWeight: { value: 0 },
        ...(options.surfaceFallback
            ? {
                  fallbackSurface: { value: null as import("three").Texture | null },
                  fallbackPreview: { value: null as import("three").Texture | null },
                  fallbackPage: { value: new THREE.Vector4() },
                  fallbackLights: { value: null as import("three").Texture | null },
                  fallbackLightStrength: { value: 0 }, fallbackRegionalNight: { value: 0 }
              }
            : {}),
        sunRadius: { value: 0.00465 },
        moonRadius: { value: 0.00452 },
        lunarFrame: { value: new THREE.Matrix3() },
        lunarSurface: { value: null as import("three").Texture | null },
        lunarDetail: { value: 0 },
        siderealTurns: { value: 0 },
        moonDirection: { value: new THREE.Vector3() },
        transmittanceLut: { value: makeLut(THREE) },
        sunDirection: { value: new THREE.Vector3() },
        starAtlas: { value: null as import("three").DataTexture | null },
        useStarAtlas: { value: options.orbitalCache ? -1 : 0 },
        cameraKm: { value: new THREE.Vector3() },
        inverseProjection: { value: new THREE.Matrix4() },
        cameraRotation: { value: new THREE.Matrix3() }
    };
}

function create(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView | import("@xyzmaps/harp-mapview/orbit").OrbitView, options: {surfaceFallback?: boolean; orbitWater?: boolean; orbitalCache?: boolean; backdrop?: boolean; allowWebGPU?: boolean} = {}) {
    const { ephemeris, direction } = ephemerisModule;
    const lunarCenter = new THREE.Vector3();
    const localLights = options.surfaceFallback && map.renderer.capabilities.maxTextures >= 12;
    const uniforms = createUniforms(THREE, localLights, options);
    const cache = options.orbitalCache
        ? atmosphereCacheModule.createCache(THREE, map, uniforms, glsl)
        : undefined;
    const skyView = options.surfaceFallback
        ? skyViewModule.createSkyView(THREE, map, uniforms, glsl)
        : undefined;
    const aerial =
        skyView && map.renderer.capabilities.maxTextures >= 16
            ? aerialViewModule.create(THREE, map, uniforms, glsl)
            : undefined;
    const lunarShader = panoramaSamplingModule.glsl + lunarSurfaceModule.glsl(atlasHeight);
    const moonSurface = lunarSurfaceModule.createLunarSurface(THREE, map, uniforms);
    const material = new THREE.ShaderMaterial({
        uniforms,
        depthTest: true,
        depthWrite: false,
        defines: {
            ...(options.orbitWater ? {EARTH_WATER_ORBIT:1} : {}),
            ATMOSPHERE_STEPS: 24,
            ...(options.backdrop ? { EARTH_ORBIT_GROUND_STEPS: 14 } : {}),
            ...(localLights ? { EARTH_LOCAL_LIGHTS: 1 } : {}),
            ...(options.surfaceFallback ? { EARTH_SURFACE_FALLBACK: 1 } : {})
        },
        vertexShader: `varying vec2 ndc;void main(){ndc=position.xy;gl_Position=vec4(position.xy,1.,1.);}`,
        fragmentShader: `precision highp float;varying vec2 ndc;uniform mat4 inverseProjection;uniform mat3 cameraRotation;uniform float sunRadius,moonRadius,siderealTurns;uniform sampler2D starAtlas;uniform float useStarAtlas;${glsl}
 ${lunarShader}

 #ifdef EARTH_SURFACE_FALLBACK
 ${options.surfaceFallback ? skyViewModule.coordinates : ""}
 ${options.surfaceFallback ? oceanReliefModule.glsl : ""}
 ${waterOrbitModule.glsl}
 uniform sampler2D fallbackSurface, fallbackLights, fallbackPreview;
 uniform vec4 fallbackPage;
 uniform float fallbackLightStrength,fallbackRegionalNight;
 #ifdef EARTH_LOCAL_LIGHTS
 uniform vec4 fallbackRoadUv;
 uniform float fallbackRoadHeight;
 ${nightEmissionModule.detail}
 ${nightEmissionModule.roads}
 #endif
 #endif
 void main(){vec4 p=inverseProjection*vec4(ndc,1.,1.);vec3 dir=normalize(cameraRotation*p.xyz);
 vec2 ground=sphereInterval(cameraKm,dir,planetRadius);float end=ground.x>0.?ground.x:1e8;
 vec3 trans,color;
 // A miss returns (+infinity,-infinity); a forward intersection has two positive roots.
 bool hitsSurface=ground.x>0. && ground.y>=ground.x;
 #ifdef EARTH_SURFACE_FALLBACK
 if(skyViewEnabled>.5 && !hitsSurface)sampleSkyView(dir,color,trans);else
 #endif
 #ifdef EARTH_ORBIT_GROUND_STEPS
 if(hitsSurface && length(cameraKm)>planetRadius+1400.){
  float entry=sphereInterval(cameraKm,dir,atmosphereRadius).x;
  color=integrateAir(cameraKm,dir,entry,end,EARTH_ORBIT_GROUND_STEPS,trans);
 }else
 #endif
 color=atmosphere(cameraKm,dir,end,trans);
 #ifdef EARTH_SURFACE_FALLBACK
 // This pass runs at cleared depth after real terrain. Fill only uncovered
 // rays at sea level, including the polar caps, at the correct horizon.
 if(hitsSurface){
  vec3 point=cameraKm+dir*ground.x,up=normalize(point);
  vec2 uv=vec2(atan(up.y,up.x)/6.283185307+.5,asin(clamp(up.z,-1.,1.))/3.141592654+.5);
  vec3 albedo=pow(samplePanorama(fallbackSurface,uv).rgb,vec3(2.2));
  if(fallbackPage.w>0. && abs(up.z)<.99627208){
   float row=.5-log((1.+up.z)/(1.-up.z))*.07957747155;
   vec2 pageUv=vec2(fract(uv.x)*fallbackPage.x-fallbackPage.y,1.+fallbackPage.z-row*fallbackPage.x);
   vec2 edge=min(pageUv,1.-pageUv);
   float blend=fallbackPage.w*smoothstep(0.,.03,min(edge.x,edge.y));
   if(blend>0.)albedo=mix(albedo,pow(texture2D(fallbackPreview,pageUv).rgb,vec3(2.2)),blend);
  }
  float day=dot(up,sunDirection);
  albedo=photographicReflectance(oceanCartography(albedo,fallbackSurface,uv),day);
  vec3 lit=albedo*(surfaceAmbient(up,up,day,vec3(.025)+vec3(.28,.34,.43)*smoothstep(-.12,.18,day))+
      sunlight(point)*photoDiffuse(day,max(day,0.)));
  #ifdef EARTH_WATER_ORBIT
  lit+=orbitalGlint(up,-dir,uv,sunlight(point));
  #endif
  float night=1.-smoothstep(-.12,.025,day);
  if(night*fallbackLightStrength>0.){
   float signal=samplePanorama(fallbackLights,uv).r;
   #ifdef EARTH_LOCAL_LIGHTS
   signal=refineCitySignal(uv,up.z,signal);
   #else
   signal=cityExposure(signal);
   #endif
   float footprint=1000.*max(length(dFdx(point)),length(dFdy(point)));
   vec4 budget=vec4(-1.);
   #ifdef EARTH_LOCAL_LIGHTS
   if(nightRadiance>0. && fallbackRegionalNight>0.){
    float lightDepth=-ground.x*dot(dir,cameraRotation[2]);
    budget=districtEmission(signal,footprint,lightDepth,-dot(up,dir),inverseProjection[1][1]);
    lit*=1.-.9*night*fallbackLightStrength*smoothstep(1.3,12.,lightDepth);
   }
   #endif
   lit+=(budget.x>=0.?budget.rgb:citySurfaceEmission(albedo,signal,length(cameraKm)-planetRadius,
        footprint,fallbackRegionalNight))*night*fallbackLightStrength;
   #ifdef EARTH_LOCAL_LIGHTS
   if(fallbackRoadUv.z>0. && abs(up.z)<.99627208){
    // Approximate the missing terrain by the city's elevation to avoid road parallax.
    float hit=sphereInterval(cameraKm,dir,planetRadius+fallbackRoadHeight).x;
    vec3 roadUp=hit>0. && hit<=ground.x?normalize(cameraKm+dir*hit):up;
    float col=atan(roadUp.y,roadUp.x)/6.283185307+.5;
    float row=.5-log((1.+roadUp.z)/(1.-roadUp.z))*.07957747155;
    vec2 delta=vec2(fract(col-fallbackRoadUv.x+.5)-.5,row-fallbackRoadUv.y);
    addRoadLights(lit,delta*fallbackRoadUv.zw+.5,signal,night*fallbackLightStrength,
                  max(0.,length(cameraKm)-planetRadius),fallbackRegionalNight,hit>0. && hit<=ground.x?hit:ground.x,albedo,budget,footprint);
   }
   #endif
  }
  color+=lit*trans;
 }
 #ifdef EARTH_LOCAL_LIGHTS
 color+=cityAir(fallbackLights,fallbackLightStrength*fallbackRegionalNight,dir,end);
 #endif
 #endif
 float starPixel=max(1.e-6,max(length(dFdx(dir)),length(dFdy(dir))));
 if(!hitsSurface){
  float angle=atan(length(cross(dir,sunDirection)),dot(dir,sunDirection));
  float disc=1.-smoothstep(sunRadius*.978,sunRadius*1.022,angle);
  vec2 uv=vec2(fract(atan(dir.y,dir.x)/6.2831853+.5+siderealTurns),asin(clamp(dir.z,-1.,1.))/3.14159265+.5);
  vec3 star=vec3(0.);
  if(useStarAtlas<0.){
   vec2 grid=uv*vec2(2048.,1024.);
   float h=fract(sin(dot(floor(grid),vec2(12.9898,78.233)))*43758.5453);
   star=vec3(step(.998,h)*(1.-smoothstep(.05,.5,length(fract(grid)-.5))));
  }else if(useStarAtlas>0.){
   const float cellAngle=6.283185307/1024.;
   vec2 grid=uv*vec2(1024.,512.);
   vec3 record=floor(texture2D(starAtlas,uv).rgb*255.+.5);
   if(record.b>0.){
    vec2 offset=(record.rg-128.)/80.;
    vec2 delta=fract(grid)-.5;
    delta.x*=max(.01,sin((grid.y-delta.y+offset.y)*cellAngle));
    float brightness=mod(record.b,32.)/31.;
    float tint=floor(record.b/32.)/7.;
    float sigma=.57+min(.48,.00016/starPixel)+.12*brightness;
    vec2 radial=(delta-offset)*(cellAngle/(sigma*starPixel));
    vec3 spectrum=mix(vec3(.72,.84,1.),vec3(1.,.84,.57),tint);
    spectrum+=vec3(.12,.16,.18)*(1.-abs(2.*tint-1.));
    star=useStarAtlas*spectrum*brightness*(1.+brightness)*exp(-.5*dot(radial,radial));
   }
  }
  vec3 moonDir=moonDirection;
  vec3 lunarRay=(dir-moonDir)/moonRadius;float r2=dot(lunarRay,lunarRay);
  float moon=dot(dir,moonDir)>0.?1.-smoothstep(.92,1.,r2):0.;
  vec3 normal=normalize(lunarRay-moonDir*sqrt(max(0.,1.-r2)));
  float darkness=1.-smoothstep(.002,.08,dot(color,vec3(.21,.72,.07)));
  color+=trans*vec3((disc*14.+star*.38*darkness)*(1.-moon));
  if(moon>0.){
   color+=trans*moon*lunarRadiance(normal,dir);
  }
 }
 // gl_FragCoord may be mediump in WebGL. Keep the hash intermediates
 // bounded even on large framebuffers; NaN here turns daylight pixels black.
 highp vec2 pixel=floor(gl_FragCoord.xy);
 float noise=fract(52.9829189*fract(dot(pixel,vec2(.06711056,.00583715))))-.5;
 gl_FragColor=vec4(displayColor(color)+noise/255.,1.);}`
    });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    sky.frustumCulled = false;
    sky.renderOrder = 10000;
    map.scene.add(sky);
    let disposed = false;
    let starRequest: AbortController | undefined,
        starReadyAt: number | undefined,
        starRetry = 0,
        starEligibleSince: number | undefined,
        starWake: string | number | NodeJS.Timeout | undefined;
    function requestStars() {
        if (
            options.orbitalCache ||
            starRequest ||
            uniforms.starAtlas.value ||
            performance.now() < starRetry
        )
            return;
        const position = uniforms.cameraKm.value;
        const radius = position.length();
        if (radius < 6628.137 && position.dot(uniforms.sunDirection.value) > 0.01 * radius) {
            starEligibleSince = undefined;
            clearTimeout(starWake);
            return;
        }
        const now = performance.now();
        if (starEligibleSince === undefined) {
            starEligibleSince = now;
            starWake = setTimeout(() => map.update(), 550);
        }
        if (now - starEligibleSince < 500) return;
        starRequest = new AbortController();
        starAtlasModule
            .createStarAtlas(THREE, starRequest.signal, options.allowWebGPU)
            .then(texture => {
                if (disposed) return texture.dispose();
                uniforms.starAtlas.value = texture;
                starReadyAt = performance.now();
                uniforms.useStarAtlas.value = 0;
                map.update();
            })
            .catch(() => {
                uniforms.useStarAtlas.value = -1;
                starRetry = performance.now() + 60000;
                if (!disposed) map.update();
            })
            .finally(() => {
                starRequest = undefined;
            });
    }
    function setTime(utc: number) {
        const frame = ephemeris(utc);
        direction(uniforms.sunDirection.value, frame.sun, frame.sidereal);
        direction(lunarCenter, frame.moon, frame.sidereal).multiplyScalar(frame.moon.distance);
        lunarOrientationModule.lunarOrientation(
            utc,
            frame.sidereal,
            uniforms.lunarFrame.value
        );
        uniforms.sunRadius.value = frame.sun.radius;
        uniforms.siderealTurns.value = frame.sidereal / (2 * Math.PI);
    }
    setTime(Date.now());
    function update() {
        uniforms.cameraKm.value.copy(map.camera.position).multiplyScalar(0.001);
        // Apply parallax at the actual observer, from sea level through orbit.
        const direction = uniforms.moonDirection.value
            .copy(lunarCenter)
            .sub(uniforms.cameraKm.value);
        const distance = Math.max(1737.5, direction.length());
        direction.multiplyScalar(1 / distance);
        uniforms.moonRadius.value = Math.asin(1737.4 / distance);
        uniforms.inverseProjection.value.copy(map.camera.projectionMatrixInverse);
        uniforms.cameraRotation.value.setFromMatrix4(map.camera.matrixWorld);
        if (!options.orbitalCache) moonSurface.update();
        requestStars();
        if (starReadyAt !== undefined && uniforms.useStarAtlas.value < 1) {
            uniforms.useStarAtlas.value = Math.min(1, (performance.now() - starReadyAt) / 450);
            if (uniforms.useStarAtlas.value < 1) map.update();
        }
        cache?.update();
        skyView?.update();
        aerial?.update();
    }
    return {
        uniforms,
        cache,
        aerial,
        setTime,
        update,
        sky,
        openMoon() {
            moonSurface.open(() => lunarViewerModule.createLunarViewer(
                THREE, map, uniforms, "#define ATMOSPHERE_STEPS 1\n" + glsl + lunarShader
            ));
        },
        dispose() {
            disposed = true;
            clearTimeout(starWake);
            moonSurface.dispose();
            starRequest?.abort();
            uniforms.starAtlas.value?.dispose();
            cache?.dispose();
            skyView?.dispose();
            aerial?.dispose();
            map.scene.remove(sky);
            sky.geometry.dispose();
            material.dispose();
            uniforms.transmittanceLut.value.dispose();
        }
    };
}
export { create, glsl, makeLut };
