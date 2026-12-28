// The window mask is shared with the daylight material. Group offices by
// floor and neighboring rooms, and integrate panes into their area mean as
// the camera pulls away. Coordinates remain fixed while the sun moves.
const facadeLights = `
float facadeHash(vec2 cell){
    vec3 h=fract(vec3(cell.xyx)*vec3(.1031,.11369,.13787));
    h+=dot(h,h.yzx+19.19);
    return fract((h.x+h.y)*h.z);
}
// Return the exposed glass after the sash and transom. Work in pane
// coordinates so the frames keep their proportions across facade types.
float facadeSash(vec2 uv,vec2 footprint,float office){
    float vertical=1.-smoothstep(.012,.025+footprint.x,abs(uv.x-.5));
    float transom=1.-smoothstep(.012,.025+footprint.y,abs(uv.y-mix(.58,.77,office)));
    vec2 visible=1.-smoothstep(vec2(.025),vec2(.16),footprint);
    return (1.-vertical*visible.x*.84)*(1.-transom*visible.y*.82);
}
// Use the same blinds for sunlight reflected by a room and light escaping at night.
vec3 facadeRoom(vec2 cell,float seed,float office,vec2 paneUv,vec2 footprint){
    vec2 grid=floor(cell),offset=vec2(seed*97.,seed*149.);
    float wing=facadeHash(floor(grid/vec2(mix(2.,5.,office),1.))+offset);
    float room=facadeHash(grid+offset);
    float shade=smoothstep(room-.04-footprint.y,room+.04+footprint.y,paneUv.y)*smoothstep(.4,.78,wing);
    return vec3(wing,room,shade);
}
vec3 facadeLamps(vec2 cell,float seed,float office,float pane,float paneArea,float resolved,vec3 up,vec3 sun,vec2 paneUv,vec2 footprint,vec3 wallEye){
    // The eastward component distinguishes dusk from dawn at the same solar elevation.
    vec2 east=vec2(-up.y,up.x)/max(.0001,length(up.xy));
    float evening=smoothstep(-.25,.62,-dot(sun.xy,east));
    float occupied=mix(.12+.42*evening,.07+.35*evening,office);
    float threshold=mix(.82,.43,occupied)+.11*(seed-.5);
    // Fit the pane mean including blinds. A subpixel wall must lose the
    // individual room's colour as well as its brightness.
    float tail=1.-threshold;
    float mean=mix(.72*tail-.069,1.32*tail*tail-.005,office);
    vec3 distant=mix(vec3(1.,.67,.39),vec3(.85,.81,.80),office)*(mean*paneArea);
    // A suite can still span several pixels when every pane is unresolved.
    vec2 rooms=vec2(mix(2.,4.,office),1.+step(.56,seed));
    vec2 width=footprint*mix(vec2(.53,.58),vec2(.88,.77),office)/rooms;
    float weight=(1.-resolved)*(1.-smoothstep(.16,.53,max(width.x,width.y)));
    if(weight>0.){
        vec2 suite=cell/rooms;
        suite.x+=floor(suite.y)*.618;
        vec2 f=fract(suite);
        vec2 edge=4.*f*(1.-f);
        float group=facadeHash(floor(suite)+vec2(83.,53.)*seed);
        distant*=1.+weight*edge.x*edge.y*(group*group*1.35-.45);
    }
    // At grazing angles adjacent offices merge before the floors do.
    float floors=office*(1.-resolved)*(1.-smoothstep(.24,.80,footprint.y));
    if(resolved+floors<=0.)return distant;
    float floorLight=facadeHash(vec2(floor(cell.y),seed*69.));
    if(floors>0.){
        float share=clamp((.63*floorLight+.37-threshold)/.37,0.,1.);
        float row=smoothstep(-.5*footprint.y,.5*footprint.y,min(paneUv.y,1.-paneUv.y));
        vec3 band=vec3(.85,.81,.80)*(paneArea*row*share*(.72+.16*share));
        distant=mix(distant,band,floors);
    }
    if(resolved<=0.)return distant;
    vec3 state=facadeRoom(cell,seed,office,paneUv,footprint);
    float wing=state.x,room=state.y;
    float roomGroup=mix(.75*wing+.25*room,.63*floorLight+.37*wing,office);
    float on=smoothstep(threshold-.035,threshold+.035,roomGroup)*mix(.66,1.,room);
    vec3 warm=mix(vec3(1.,.39,.14),vec3(1.,.72,.44),wing);
    vec3 lamp=mix(warm,vec3(.81,.86,.91),office*(.42+.43*floorLight));
    // A partly lowered shade softens the upper part of a room. As the pane
    // shrinks, fade the interior into its mean rather than aliasing the edge.
    float blind=1.-.68*state.z;
    float interior=blind*mix(.70,1.18,clamp(.65*paneUv.y+.35*paneUv.x,0.,1.));
    #ifndef EARTH_MOBILE_BUILDINGS
    // Project through the pane onto the first wall, floor or ceiling of a shallow room.
    float closeUp=1.-smoothstep(.045,.13,max(footprint.x,footprint.y));
    if(closeUp*on*pane>0.){
        vec2 p=paneUv-.5;
        vec2 ray=-wallEye.xy/max(.18,wallEye.z);
        vec2 hit=(vec2(.86,.76)-sign(ray)*p)/max(abs(ray),vec2(.001));
        float depth=min(.92+.66*room,min(hit.x,hit.y));
        vec2 wall=p+ray*depth;
        float aa=.035+max(footprint.x,footprint.y);
        float floorShade=1.-smoothstep(-.76,-.76+aa,wall.y);
        float side=smoothstep(.86-aa,.86,abs(wall.x));
        vec2 light=(wall-vec2(wing-.5,.22))*vec2(1.6,1.35);
        float bounce=.74+.82/(1.+4.*dot(light,light))-mix(.24*side,.43,floorShade);
        interior*=mix(1.,bounce,closeUp*(1.-state.z));
    }
    #endif
    float average=.94*(1.-.68*(1.-room)*smoothstep(.4,.78,wing));
    on*=mix(average,interior,1.-smoothstep(.08,.4,max(footprint.x,footprint.y)));
    return mix(distant,lamp*(pane*on),resolved);
}
`;
export { facadeLights };
