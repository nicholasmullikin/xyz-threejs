export interface LightJob { x: number; y: number; z?: number; near?: boolean }
type LightData = {points: Float32Array; appearance: Float32Array};
import { fixtureShader, type FixtureUniforms } from "./lamp-coverage.ts";
import { regional } from "./night-emission.ts";
import { districtTint, lampColor } from "./lamp-color.ts";
import { streetLightMesh } from "./street-light-mesh.ts";
import type { Tile } from "@xyzmaps/harp-mapview";
import type { Environment, SurfacePages } from "./render-types";
import { surfaceMaterial } from "./surface-material.ts";
// One depth-tested point batch per vector tile. Keep shared tiles alive across
// atlas moves, and let entering/leaving batches crossfade independently.
function regionalLightMesh(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, environment: Environment, height: ReturnType<typeof import("./elevation").createElevation>["terrainHeight"], fixtures?: FixtureUniforms, pages?: SurfacePages) {
    const cells = new Map<string, ReturnType<typeof create>>(),
        world = new THREE.Vector3();
    const lots = new Map<Uint16Array, ReturnType<typeof lot>>();
    const ground = pages && surfaceMaterial(THREE, pages, 5);
    const viewportHeight = { value: 1 };
    function lot(tile: Tile, record: Uint16Array) {
        const {column: x, row: y} = tile.tileKey;
        const fade = { value: 0 };
        const count = Math.min(1536, record.length / 3);
        const batch = streetLightMesh(THREE, map, height, count, { fade, viewportHeight, ...fixtures }, "site", ground && { surface: ground, key: tile.tileKey });
        const points = Array.from({ length: count }, (_, i) => {
            const index = 3 * Math.floor((i + .5) * record.length / (3 * count));
            const mx = (x + (record[index] + .5) / 65536) / 16384;
            const my = (y + (record[index+1] + .5) / 65536) / 16384;
            return { mx, my, record, index, id: 0, weight: record[index+2] };
        });
        let revision: number | undefined;
        function refresh() {
            const v = height.revisionForTile(x, y, 14);
            if (v === revision) return;
            const dirty = revision === undefined ? undefined : height.dirtyCells?.(tile.tileKey, revision);
            batch.update(points, tile.geoBox.center, new Map([[0, v]]), dirty);
            revision = v;
        }
        return { fade, refresh, dispose: batch.dispose, wanted: true, progress: 0 };
    }
    function create(cell: import("./math").PageAddress, tile: LightData) {
        const n = 2 ** cell.z,
            points = tile.points;
        const positions = [],
            styles = [],
            uvs = [],
            quadrants = [],
            tones = [];
        // Group coarse points by their covering z13 tile once. A moving patch
        // can contain both arriving and retiring tiles outside the new 3x3 grid.
        const children = new Map<number, number[]>();
        const anchor = new THREE.Vector3();
        const geo = (x: number, y: number, h: number) => ({
            latitude: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
            longitude: x * 360 - 180,
            altitude: h
        });
        map.projection.projectPoint(geo((cell.x + 0.5) / n, (cell.y + 0.5) / n, 0), anchor);

        for (let i = 0; i < points.length; i += 4) {
            const x = (cell.x + points[i]) / n,
                y = (cell.y + points[i + 1]) / n;
            if (cell.z < 13) {
                const key = Math.floor(y * 8192) * 8192 + Math.floor(x * 8192);
                const indices = children.get(key);
                if (indices) indices.push(i / 4);
                else children.set(key, [i / 4]);
            }
            const coordinate = geo(x, y, height.atMercator(x, y) + points[i + 2]);
            map.projection.projectPoint(coordinate, world).sub(anchor);
            positions.push(world.x, world.y, world.z);
            styles.push(points[i + 3]);
            uvs.push(x, 0.5 + coordinate.latitude / 180);
            quadrants.push(Math.floor(points[i] * 2) + 2 * Math.floor(points[i + 1] * 2));
            const h =
                Math.imul(Math.round(x * 1e8), 1597334677) ^
                Math.imul(Math.round(y * 1e8), 3812015801);
            tones.push(((h ^ (h >>> 16)) >>> 0) / 4294967296, districtTint(x, y));
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute("kind", new THREE.Float32BufferAttribute(styles, 1));
        geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setAttribute("quadrant", new THREE.Float32BufferAttribute(quadrants, 1));
        geometry.setAttribute("tone", new THREE.Float32BufferAttribute(tones, 2));
        geometry.setAttribute("appearance", new THREE.Float32BufferAttribute(tile.appearance, 3));
        const fineFade = children.size
            ? new THREE.BufferAttribute(new Float32Array(points.length / 4), 1)
            : undefined;
        if (fineFade) geometry.setAttribute("fineFade", fineFade);
        function updateFineCoverage() {
            if (!fineFade) return;
            for (const [key, indices] of children) {
                const value = Math.fround(fineCoverage.get(key) ?? 0);
                if (fineFade.array[indices[0]] === value) continue;
                for (const index of indices) fineFade.array[index] = value;
                fineFade.needsUpdate = true;
            }
        }
        const coverageFade = new THREE.Vector4(), viewport = new THREE.Vector4(), fade = { value: 0 };
        const measured = environment.uniforms.nightRadiance?.value === 1;
        const mat = new THREE.ShaderMaterial({
            defines: cell.z < 13 ? { REGIONAL_COARSE: 1 } : {},
            uniforms: {
                ...(measured ? environment.uniforms : {}),
                ...fixtures,
                tileUp: { value: anchor.clone().normalize() },
                lights: environment.uniforms.nightMap,
                buildingBlend: environment.uniforms.buildingLightBlend,
                facadeCoverage: { value: coverageFade },
                fade,
                viewport: { value: viewport },
                pixelRatio: { value: 1 },
                dusk: { value: 0 }
            },
            vertexShader: `
            #include <common>
            #include <logdepthbuf_pars_vertex>
            attribute vec3 appearance;attribute float kind,quadrant;attribute vec2 tone;uniform vec4 viewport;uniform float pixelRatio,buildingBlend;
            uniform vec4 facadeCoverage;uniform float fade;
            uniform vec3 tileUp;
            #ifdef REGIONAL_COARSE
            attribute float fineFade;
            #endif
            varying vec3 color; varying highp vec3 screenDisc;
            varying float strength;varying vec2 locationUv;
            ${lampColor}
            ${fixtures ? fixtureShader : ""}
            void main(){
                vec4 mv=modelViewMatrix*vec4(position,1.);
                gl_Position=projectionMatrix*mv;
                #include <logdepthbuf_vertex>
                float metresPerPixel=max(.01,-2.*mv.z/(viewport.w*projectionMatrix[1][1]));
                // Effective glow diameter of an unresolved group of fixtures.
                float diameter=kind<.5?32.:kind<1.5?27.:18.;
                float natural=diameter/metresPerPixel;
                // Spread a group over a larger footprint before raising its peak.
                float weight=appearance.z;
                float size=clamp(natural,2.5*pixelRatio,5.*pixelRatio);
                // Unresolved roadway groups include a wider, dimmer pool.
                bool street=kind<.5 || kind>1.5;
                float diameterPx=min(9.*pixelRatio,size*sqrt(weight)*(street?1.40:1.));
                float range=max(.1,length(mv.xyz));
                float above=dot(mat3(viewMatrix)*tileUp,-mv.xyz)/range;
                float nearRoad=${measured ? "street?buildingBlend*(1.-smoothstep(1700.,5650.,range)):0." : "0."};
                float groupWidth=diameterPx;
                float focal=.5*viewport.w*projectionMatrix[1][1];
                bool traffic=kind>2.5;
                float ideal=focal*(traffic ? .0036 : .0046);
                float angular=clamp(ideal,4.,16.);
                diameterPx=mix(diameterPx,angular,nearRoad);
                ${measured ? `#ifdef REGIONAL_COARSE
                diameterPx=mix(groupWidth,clamp(.0028*focal,2.35,3.5),.72);
                #else
                if(!street)diameterPx=mix(.72*groupWidth,clamp(.0021*focal,2.8,9.5),.58)*(.93+.14*tone.x);
                #endif` : ""}
                // Retain the fractional projected center as the rasterized point
                // moves between pixels. The guard pixel includes its filter footprint.
                screenDisc=vec3(viewport.xy+(gl_Position.xy/gl_Position.w*.5+.5)*viewport.zw,2./diameterPx);
                gl_PointSize=diameterPx+2.;
                float area=min(natural,size);
                strength=weight*area*area/(groupWidth*groupWidth);
                if(street){
                    strength*=mix(1.,.65,smoothstep(.1,.85,above));
                }
                ${fixtures ? `if(kind>1.5 && !traffic)strength*=1.-.94*resolvedFixtures((modelMatrix*vec4(position,1.)).xyz);` : ""}
                float nearFade=smoothstep(12.,80.,-mv.z)*mix(.30,1.,smoothstep(200.,2400.,-mv.z));
                if(kind>.5 && kind<1.5){
                    float visible=quadrant<.5?facadeCoverage.x:quadrant<1.5?facadeCoverage.y:quadrant<2.5?facadeCoverage.z:facadeCoverage.w;
                    // Keep the proxy underneath the handoff from individual windows to frontage lights.
                    float windows=buildingBlend*(1.-smoothstep(${measured ? "2450.,6200." : "3000.,13000."},range));
                    nearFade=smoothstep(180.,850.,-mv.z)*(1.-visible*windows*(1.-smoothstep(8000.,13000.,range)));
                }
                strength*=nearFade*(1.-smoothstep(25000.,48000.,-mv.z));
                float zone=appearance.y;
                float alignment=0.;
                if(!street || traffic){
                    // Outward wall normal in the local east/north frame. Wall
                    // light is diffuse, but weak from above or behind the wall.
                    float lon=(uv.x-.5)*6.2831853, lat=(uv.y-.5)*3.14159265;
                    vec3 east=vec3(-sin(lon),cos(lon),0.);
                    vec3 north=vec3(-sin(lat)*cos(lon),-sin(lat)*sin(lon),cos(lat));
                    vec3 normal=east*cos(appearance.x)+north*sin(appearance.x);
                    alignment=dot(mat3(viewMatrix)*normal,normalize(-mv.xyz));
                    if(!traffic)strength*=mix(.28,1.,smoothstep(-.25,.7,alignment));
                }
                #ifdef REGIONAL_COARSE
                // The two ramps can run simultaneously on a zoom change.
                strength*=min(fade,1.-fineFade);
                #else
                strength*=fade;
                #endif
                color=lampColor(tone.y+(zone==2. ? .12 : 0.),tone.x);
                if(!street) color=zone==3.?vec3(1.,.81,.56):vec3(.76,.84,1.);
                if(zone==4. && kind>.5) color*=.5;
                // Closely spaced bridge groups overlap at motorway interchanges.
                if(kind<.5) color*=.72;
                color*=mix(.70,1.18,tone.x);
                if(traffic){
                    // From overhead most of the beam is hidden. At grazing
                    // angles approaching and receding traffic separate.
                    color=mix(vec3(.74,.105,.025),vec3(1.,.95,.83),smoothstep(-.16,.16,alignment));
                    strength*=mix(1.45,1.95,smoothstep(-.16,.16,alignment));
                    strength*=nearRoad*(.12+7.6*smoothstep(.45,.99,abs(alignment)))*(.25+1.63*tone.x*tone.x);
                    strength*=mix(.26,1.,smoothstep(480.,1500.,focal));
                    if(strength<.002)gl_Position=vec4(2.,2.,2.,1.);
                }else {
                    float resolved=nearRoad*(kind<.5 ? .09 : 1.);
                    strength*=1.+resolved*(2.3+6.4*tone.x);
                }
                ${measured ? `
                // The minimum filter footprint must not multiply the flux on small screens.
                float coverage=min(1.,ideal/angular);
                float district=buildingBlend*smoothstep(3800.,7000.,range)*(1.-smoothstep(13000.,27000.,range));
                if(street){
                    strength*=mix(1.,coverage*coverage,nearRoad)*(traffic?1.65:.77);
                    if(!traffic){
                        color=mix(color,mix(vec3(1.,.68,.38),vec3(.75,.97,1.),smoothstep(.15,.71,tone.y+.37*tone.x)),.68*nearRoad);
                        strength*=1.+.96*district;
                    }
                }else{
                    #ifndef REGIONAL_COARSE
                    float activity=fract(16.37*tone.x+.13);
                    float block=smoothstep(.42,.94,tone.x);
                    strength*=(.27+.38*block+.81*activity*activity)*mix(1.,.89/weight,.40);
                    strength*=mix(.53,1.,smoothstep(900.,2050.,focal));
                    strength*=1.+.72*smoothstep(3100.,5900.,range)*(1.-smoothstep(6100.,10400.,range));
                    strength*=1.-.37*smoothstep(5800.,12200.,range);
                    if(zone==2.||zone==3.)strength*=1.45;
                    #endif
                    color=mix(color,mix(vec3(1.,.57,.22),vec3(.68,.98,1.),tone.y),.5);
                    strength*=1.+1.12*district;
                }
                if(!traffic)color=mix(color,vec3(.87,1.,.84),.76*district);
                // A street-level eye cannot see an entire city's unresolved points end-on.
                float grazing=(1.-smoothstep(.006,.068,above))*(1.-smoothstep(70.,355.,above*range));
                strength*=1.-.98*grazing*smoothstep(1100.,3100.,range);
                strength*=(1.+.39*smoothstep(4000.,15000.,above*range))*(1.-.68*smoothstep(14500.,29000.,range));
                #ifdef REGIONAL_COARSE
                strength*=mix(1.,groupWidth*groupWidth/(diameterPx*diameterPx),.28);
                color=mix(color,vec3(.85,.94,1.),.46);
                #endif` : ""}
                locationUv=uv;
            }`,
            fragmentShader: `
            #include <logdepthbuf_pars_fragment>
            varying float strength;varying vec2 locationUv;
            uniform sampler2D lights;uniform float dusk; varying vec3 color; varying highp vec3 screenDisc;
            ${measured ? regional : ""}
            float profile(vec2 p){
                float r2=dot(p,p);
                float skirt=max(0.,1.-r2);
                return skirt*skirt*(.45+.75*skirt*skirt);
            }
            void main(){
                vec2 p=(gl_FragCoord.xy-screenDisc.xy)*screenDisc.z;
                vec2 offset=vec2(.25*screenDisc.z);
                float light=.25*(profile(p+offset)+profile(p-offset)+
                    profile(p+vec2(offset.x,-offset.y))+profile(p+vec2(-offset.x,offset.y)));
                if(light<=0.)discard;
                #include <logdepthbuf_fragment>
                float raw=texture2D(lights,locationUv).r;
                float urban=smoothstep(.045,.42,raw);
                ${measured ? `if(nightPilotBlend>0.) {
                    float signal=measuredSignal(locationUv,.45*urban,nightDetailFade);
                    urban=smoothstep(.025,.47,signal);
                }` : ""}
                gl_FragColor=vec4(color*light*urban*strength*dusk,1.);
            }`,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        });
        const mesh = new THREE.Points(geometry, mat);
        mesh.onBeforeRender = (renderer: import("three").WebGLRenderer) => {
            renderer.getCurrentViewport(viewport);
        };
        Object.assign(mesh, { anchor });
        mesh.frustumCulled = false;
        mesh.renderOrder = 10;
        map.mapAnchors.add(mesh);
        let revision = height.revisionForTile(cell.x, cell.y, cell.z);
        function refreshGround() {
            const current = height.revisionForTile(cell.x, cell.y, cell.z);
            if (current === revision) return;
            revision = current;
            const attribute = geometry.getAttribute("position") as import("three").BufferAttribute;
            for (let i = 0; i < points.length; i += 4) {
                const x = (cell.x + points[i]) / n,
                    y = (cell.y + points[i + 1]) / n;
                const h = height.atMercator(x, y) + points[i + 2];
                map.projection.projectPoint(geo(x, y, h), world).sub(anchor);
                attribute.setXYZ(i / 4, world.x, world.y, world.z);
            }
            attribute.needsUpdate = true;
        }
        return { mesh, wanted: true, refreshGround, updateFineCoverage, cell, coverageFade, fade };
    }
    function remove(key: string, c: ReturnType<typeof create>) {
        map.mapAnchors.remove(c.mesh);
        c.mesh.removeFromParent();
        c.mesh.geometry.dispose();
        c.mesh.material.dispose();
        cells.delete(key);
    }
    const fineCoverage = new Map<number, number>();
    function cellKey(job: LightJob, z: number) {
        const level = job.z ?? z,
            n = 2 ** level;
        return [level, ((job.x % n) + n) % n, job.y].join("/");
    }
    const coverage = new Map<number, number>();
    let last = 0,
        groundAt = 0;
    return {
        select(jobs: LightJob[], z: number) {
            const selected = new Set(jobs.map((job) => cellKey(job, z)));
            for (const [key, c] of cells) c.wanted = selected.has(key);
        },
        accept(job: LightJob, result: LightData, z: number) {
            if (!result.points?.length) return;
            const key = cellKey(job, z),
                level = job.z ?? z,
                n = 2 ** level;
            if (!cells.has(key))
                cells.set(key, create({ z: level, x: ((job.x % n) + n) % n, y: job.y }, result));
            cells.get(key)!.wanted = true;
        },
        update(darkness: number, rendered?: ReadonlyMap<number, Tile>, facilities = false) {
            if (!cells.size && !facilities && !lots.size) return;
            const now = performance.now(),
                step = Math.min(100, Math.max(0, now - last)) / 500;
            last = now;
            const checkGround = now >= groundAt;
            if (checkGround) groundAt = now + 350;
            coverage.clear();
            for (const batch of lots.values()) batch.wanted = false;
            if (rendered)
                for (const tile of rendered.values()) {
                    const key = tile.tileKey;
                    if (key.level !== 14) continue;
                    const sitePoles = (tile as Tile & { sitePoles?: Uint16Array }).sitePoles;
                    if (facilities && sitePoles?.length && environment.uniforms.buildingLightBlend.value > 0) {
                        const batch = lots.get(sitePoles);
                        if (batch) batch.wanted = true;
                        else lots.set(sitePoles, lot(tile, sitePoles));
                    }
                    for (const mesh of tile.objects as import("./building-material").BuildingMesh[]) {
                        const fade = mesh.visible ? mesh.material?.uniforms?.tileFade?.value ?? 0 : 0;
                        if (fade > 0) coverage.set(key.row * 16384 + key.column, fade);
                    }
                }

            if (lots.size) viewportHeight.value = map.canvas.height;
            for (const [record, batch] of lots) {
                batch.progress = Math.max(0, Math.min(1, batch.progress + (batch.wanted ? step : -step)));
                batch.fade.value = batch.progress * darkness * environment.uniforms.buildingLightBlend.value;
                if (!batch.wanted && !batch.progress) {
                    batch.dispose();
                    lots.delete(record);
                } else if (batch.progress !== Number(batch.wanted)) map.update();
                // A changed ground mesh can bury an entire parking lot in one frame.
                if (batch.wanted) batch.refresh();
            }
            fineCoverage.clear();
            for (const [key, c] of cells) {
                c.fade.value = Math.max(0, Math.min(1, c.fade.value + (c.wanted ? step : -step)));
                if (!c.wanted && c.fade.value === 0) remove(key, c);
                else if (c.fade.value !== Number(c.wanted)) map.update();
                if (c.cell.z === 13) fineCoverage.set(c.cell.y * 8192 + c.cell.x, c.fade.value);
            }
            for (const c of cells.values()) {
                c.updateFineCoverage();
                if (checkGround && c.wanted) c.refreshGround();
                const u = c.mesh.material.uniforms;
                // A regional z13 cell overlaps four independently streaming facade tiles.
                for (let i = 0; i < 4; i++) {
                    const key = (2 * c.cell.y + (i >> 1)) * 16384 + 2 * c.cell.x + (i & 1);
                    const current = c.coverageFade.getComponent(i),
                        goal = c.cell.z === 13 ? coverage.get(key) || 0 : 0;
                    const next =
                        current +
                        Math.sign(goal - current) * Math.min(step, Math.abs(goal - current));
                    c.coverageFade.setComponent(i, next);
                    if (next !== goal) map.update();
                }

                u.pixelRatio.value = map.renderer.getPixelRatio();
                u.dusk.value = darkness;
            }
        },
        clear() {
            for (const batch of lots.values()) batch.dispose();
            lots.clear();
            for (const [key, c] of cells) remove(key, c);
        }
    };
}
export default { regionalLightMesh };
