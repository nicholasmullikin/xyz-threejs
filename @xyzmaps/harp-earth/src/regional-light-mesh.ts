export interface LightJob { x: number; y: number; z?: number; near?: boolean }
type LightData = {points: Float32Array; appearance: Float32Array};
import { fixtureShader, type FixtureUniforms } from "./lamp-coverage.ts";
import { regional } from "./night-emission.ts";
import { districtTint, lampColor } from "./lamp-color.ts";
import type { Tile } from "@xyzmaps/harp-mapview";
import type { Environment } from "./render-types";
// One depth-tested point batch per vector tile. Keep shared tiles alive across
// atlas moves, and let entering/leaving batches crossfade independently.
function regionalLightMesh(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, environment: Environment, height: ReturnType<typeof import("./elevation").createElevation>["terrainHeight"], fixtures?: FixtureUniforms) {
    const cells = new Map<string, ReturnType<typeof create>>(),
        world = new THREE.Vector3();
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
                // Retain the fractional projected center as the rasterized point
                // moves between pixels. The guard pixel includes its filter footprint.
                screenDisc=vec3(viewport.xy+(gl_Position.xy/gl_Position.w*.5+.5)*viewport.zw,2./diameterPx);
                gl_PointSize=diameterPx+2.;
                float area=min(natural,size);
                strength=weight*area*area/(diameterPx*diameterPx);
                if(street){
                    float above=dot(mat3(viewMatrix)*tileUp,-normalize(mv.xyz));
                    strength*=mix(1.,.65,smoothstep(.1,.85,above));
                }
                ${fixtures ? `if(kind>1.5)strength*=1.-.94*resolvedFixtures((modelMatrix*vec4(position,1.)).xyz);` : ""}
                float nearFade=smoothstep(12.,80.,-mv.z)*mix(.30,1.,smoothstep(200.,2400.,-mv.z));
                if(kind>.5 && kind<1.5){
                    float visible=quadrant<.5?facadeCoverage.x:quadrant<1.5?facadeCoverage.y:quadrant<2.5?facadeCoverage.z:facadeCoverage.w;
                    float km=length(mv.xyz)*.001;
                    float windows=buildingBlend*(1.-smoothstep(3.,13.,km));
                    float geometry=1.-smoothstep(8.,13.,km);
                    nearFade=smoothstep(180.,850.,-mv.z)*(1.-visible*geometry*windows);
                }
                strength*=nearFade*(1.-smoothstep(25000.,48000.,-mv.z));
                float zone=appearance.y;
                if(kind>.5 && kind<1.5){
                    // Outward wall normal in the local east/north frame. Wall
                    // light is diffuse, but weak from above or behind the wall.
                    float lon=(uv.x-.5)*6.2831853, lat=(uv.y-.5)*3.14159265;
                    vec3 east=vec3(-sin(lon),cos(lon),0.);
                    vec3 north=vec3(-sin(lat)*cos(lon),-sin(lat)*sin(lon),cos(lat));
                    vec3 normal=east*cos(appearance.x)+north*sin(appearance.x);
                    float facing=dot(mat3(viewMatrix)*normal,normalize(-mv.xyz));
                    strength*=mix(.28,1.,smoothstep(-.25,.7,facing));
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
        update(darkness: number, rendered?: ReadonlyMap<number, Tile>) {
            if (!cells.size) return;
            const now = performance.now(),
                step = Math.min(100, Math.max(0, now - last)) / 500;
            last = now;
            const checkGround = now >= groundAt;
            if (checkGround) groundAt = now + 350;
            coverage.clear();
            if (rendered)
                for (const tile of rendered.values()) {
                    const key = tile.tileKey;
                    if (key.level !== 14) continue;
                    for (const mesh of tile.objects as import("./building-material").BuildingMesh[]) {
                        const fade = mesh.visible ? mesh.material?.uniforms?.tileFade?.value ?? 0 : 0;
                        if (fade > 0) coverage.set(key.row * 16384 + key.column, fade);
                    }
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
            for (const [key, c] of cells) remove(key, c);
        }
    };
}
export default { regionalLightMesh };
