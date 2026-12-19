// Both the sky volume and the water reflection probe consume linear radiance.
const skyglow = `
vec3 cloudSkyglow(vec3 up,float day,float height,float vertical,float opacity){
 #if __VERSION__ >= 300
 float darkness=lightsEnabled*(1.-smoothstep(-.22,-.06,day));
 if(darkness>0.){
  vec2 uv=vec2(atan(up.y,up.x)/6.283185307+.5,asin(clamp(up.z,-1.,1.))/3.141592654+.5);
  // Ground light spreads with height and must cross the deck to reach its top.
  float city=textureLod(nightMap,uv,clamp(height*.12,0.,2.)).r;
  #ifdef EARTH_LOCAL_LIGHTS
  if(nightDetailFade>0.){
   vec2 page=nightPageUv(uv,nightCenter);
   float coverage=nightPageWeight(page)*nightDetailFade;
   if(nightOverlap.z>0.)coverage*=mix(1.,nightPageWeight(nightPageUv(uv,nightOverlap.xy)),nightOverlap.z);
   if(nightPilotBlend>0.)page.y*=.5;
   float local=textureLod(nightDetailMap,page,clamp(.26*height,.35,2.5)).r;
   city=mix(city,local,coverage*.87);
  }
  #endif
  float top=1.-smoothstep(-.65,.12,vertical);
  float scatter=mix(1.,.62*(1.-.91*opacity),top)/(1.+.34*height);
  return vec3(.080,.042,.023)*(city*city*darkness*scatter);
 }
 #endif
 return vec3(0.);
}
`;
const glsl = `
${skyglow}
float cloudPhase(float cosine,float asymmetry){
 float g2=asymmetry*asymmetry;
 return (1.-g2)/pow(1.+g2-2.*asymmetry*clamp(cosine,-1.,1.),1.5);
}
// The solar transmittance table includes the shadow of the spherical Earth.
// After sunset the existing extinction probes can instead sample moonlight.
vec3 cloudLightDirection(float dayAtHorizon){
 return dayAtHorizon < -.065 ? moonDirection : sunDirection;
}
vec3 cloudRadiance(vec3 p,vec3 viewRay,vec3 lightDirection,float localDensity,float nearDensity,float tau,float opacity){
 vec3 up=normalize(p);
 float height=max(0.,length(p)-planetRadius);
 float day=dot(up,sunDirection),horizon=sqrt(2.*height/planetRadius);
 float moonPhase=.5-.5*dot(moonDirection,sunDirection);
 float moon=moonPhase*moonPhase*smoothstep(-.005,.10,dot(up,moonDirection)+horizon)
           *(1.-smoothstep(-.14,-.065,day+horizon));
 vec2 air=airCoordinates(p);
 vec3 irradiance=directLight(air)+vec3(.011,.014,.019)*moon;
 // The daylight-facing shoulders transmit more light than the interiors.
 // Use extinction from the view integration and the existing first light tap
 // for this estimate, so it costs no additional density samples.
 float relief=clamp(.65+.65*(localDensity-nearDensity),.32,1.);
 float cosine=dot(viewRay,lightDirection);
 float phase=.82*cloudPhase(cosine,.68)+.18*cloudPhase(cosine,-.24);
 // Along the view axis we already know the optical depth of the entire
 // visible column. Integrating scattering to the Sun gives tau*T/(1-T)
 // through the column and (1+T)/2 for light returning toward the camera.
 // Blend that exact collinear result into the off-axis light probes.
 float transmission=clamp(1.-opacity,.0001,1.);
 float through=-log(transmission)*transmission/max(.0001,opacity);
 float returning=.5*(1.+transmission);
 float alongLight=mix(returning,through,step(0.,cosine));
 float aligned=smoothstep(.78,.995,abs(cosine))*smoothstep(.04,.45,opacity);
 float direct=mix(exp(-tau),alongLight,.88*aligned);
 float single=direct*(.45*relief+.23*phase);
 // Higher-order scattering loses directionality and travels farther. Scale
 // it by the material at the scattering point, independent of view-ray length.
 float interior=1.-exp(-2.2*localDensity);
 float multiple=exp(-.30*tau)*(.11+.31*interior);
 float openSky=mix(.96,.30,interior)*mix(.76,1.,smoothstep(.5,8.,height));
 // Looking up into an opaque base, sky fill crosses the cloud behind the
 // scattering surface. Looking down on a cap, the exposed surface sees sky.
 float vertical=dot(viewRay,up);
 float overhead=mix(returning,through,step(0.,vertical));
 openSky*=mix(1.,overhead,.82*smoothstep(.18,.90,abs(vertical)));
 float twilight=smoothstep(-.18,.03,day+horizon);
 vec3 sky=scatteredLight(air)*2.5+vec3(.032,.052,.09)*twilight;
 return irradiance*(single+multiple)+sky*openSky
       +cloudSkyglow(up,day,height,vertical,opacity)
       +vec3(.00055,.00085,.0014)+moon*vec3(.0014,.0021,.0034);
}
`;
function lightSource(uniforms: Pick<import("./environment").EnvironmentUniforms, "lightsEnabled" | "nightMap" | "nightDetailMap">) {
    return uniforms.lightsEnabled.value && (uniforms.nightDetailMap.value || uniforms.nightMap.value);
}
// Follow the 350 ms page fade at roughly 30 Hz while the camera is stationary.
// The shader still samples the exact weights. Only reuse decisions are quantized.
function lightStep(uniforms: {
    lightsEnabled: {value: number};
    nightDetailMap: {value: object | null};
    nightDetailFade: {value: number};
    nightOverlap: {value: {z: number}};
}) {
    if (!uniforms.lightsEnabled.value || !uniforms.nightDetailMap.value) return 0;
    const fade = Math.floor(12 * uniforms.nightDetailFade.value);
    const overlap = Math.floor(12 * uniforms.nightOverlap.value.z);
    return fade * 13 + overlap;
}
export { glsl, skyglow, lightSource, lightStep };
