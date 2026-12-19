export interface LightJob { x: number; y: number; z?: number; near?: boolean }
type LightData = {points: Float32Array; appearance: Float32Array};
import type { Tile } from "@xyzmaps/harp-mapview";
import type { Environment } from "./render-types";
// One depth-tested point batch per vector tile. Keep shared tiles alive across
// atlas moves, and let entering/leaving batches crossfade independently.
function regionalLightMesh(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, environment: Environment, height: ReturnType<typeof import("./elevation").createElevation>["terrainHeight"]) {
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
            const coordinate = geo(x, y, height.atMercator(x, y) + points[i + 2]);
            map.projection.projectPoint(coordinate, world).sub(anchor);
            positions.push(world.x, world.y, world.z);
            styles.push(points[i + 3]);
            uvs.push(x, 0.5 + coordinate.latitude / 180);
            quadrants.push(Math.floor(points[i] * 2) + 2 * Math.floor(points[i + 1] * 2));
            const h =
                Math.imul(Math.round(x * 1e8), 1597334677) ^
                Math.imul(Math.round(y * 1e8), 3812015801);
            tones.push(((h ^ (h >>> 16)) >>> 0) / 4294967296);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute("kind", new THREE.Float32BufferAttribute(styles, 1));
        geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setAttribute("quadrant", new THREE.Float32BufferAttribute(quadrants, 1));
        geometry.setAttribute("tone", new THREE.Float32BufferAttribute(tones, 1));
        geometry.setAttribute("appearance", new THREE.Float32BufferAttribute(tile.appearance, 2));
        const coverageFade = new THREE.Vector4();
        const mat = new THREE.ShaderMaterial({
            defines: cell.z < 13 ? { REGIONAL_COARSE: 1 } : {},
            uniforms: {
                lights: environment.uniforms.nightMap,
                buildingBlend: environment.uniforms.buildingLightBlend,
                facadeCoverage: { value: coverageFade },
                fade: { value: 0 },
                viewport: { value: new THREE.Vector4() },
                nearOrigin: { value: nearOrigin },
                nearFadeGrid: { value: nearFadeGrid },
                pixelRatio: { value: 1 },
                dusk: { value: 0 }
            },
            vertexShader: `
            #include <common>
            #include <logdepthbuf_pars_vertex>
            attribute vec2 appearance;attribute float kind,quadrant,tone;uniform vec4 viewport;uniform float pixelRatio,buildingBlend;
            uniform vec4 facadeCoverage;
            #ifdef REGIONAL_COARSE
            uniform vec2 nearOrigin; uniform float nearFadeGrid[9];
            #endif
            varying float tint,zone; varying highp vec3 screenDisc;
            varying float strength,type;varying vec2 locationUv;
            void main(){
                vec4 mv=modelViewMatrix*vec4(position,1.);
                gl_Position=projectionMatrix*mv;
                #include <logdepthbuf_vertex>
                float metresPerPixel=max(.01,-2.*mv.z/(viewport.w*projectionMatrix[1][1]));
                // Effective glow diameter of an unresolved group of fixtures.
                float diameter=kind<.5?32.:kind<1.5?27.:18.;
                float natural=diameter/metresPerPixel;
                float diameterPx=clamp(natural,2.5*pixelRatio,5.*pixelRatio);
                // Retain the fractional projected center as the rasterized point
                // moves between pixels. The guard pixel includes its filter footprint.
                screenDisc=vec3(viewport.xy+(gl_Position.xy/gl_Position.w*.5+.5)*viewport.zw,2./diameterPx);
                gl_PointSize=diameterPx+2.;
                strength=min(1.,natural*natural/(diameterPx*diameterPx));
                float nearFade=smoothstep(12.,80.,-mv.z)*mix(.30,1.,smoothstep(200.,2400.,-mv.z));
                if(kind>.5 && kind<1.5){
                    float visible=quadrant<.5?facadeCoverage.x:quadrant<1.5?facadeCoverage.y:quadrant<2.5?facadeCoverage.z:facadeCoverage.w;
                    float km=length(mv.xyz)*.001;
                    float windows=buildingBlend*(1.-smoothstep(3.,13.,km));
                    float geometry=1.-smoothstep(8.,13.,km);
                    nearFade=smoothstep(180.,850.,-mv.z)*(1.-visible*geometry*windows);
                }
                strength*=nearFade*(1.-smoothstep(25000.,48000.,-mv.z));
                zone=appearance.y;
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
                float s=sin((uv.y-.5)*3.14159265);
                vec2 fine=floor(vec2(uv.x,.5-log((1.+s)/(1.-s))/12.5663706)*8192.)-nearOrigin;
                fine.x=mod(fine.x+4096.,8192.)-4096.;
                float id=fine.x+3.*fine.y;
                if(min(fine.x,fine.y)>=0. && max(fine.x,fine.y)<3.){
                    for(int i=0;i<9;i++)if(float(i)==id)strength*=1.-nearFadeGrid[i];
                }
                #endif
                tint=tone;
                type=kind;locationUv=uv;
            }`,
            fragmentShader: `
            #include <logdepthbuf_pars_fragment>
            varying float strength,type;varying vec2 locationUv;
            uniform sampler2D lights;uniform float fade,dusk; varying float tint,zone; varying highp vec3 screenDisc;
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
                float urban=smoothstep(.045,.42,texture2D(lights,locationUv).r);
                vec3 color=type<.5?vec3(.98,.78,.50):type<1.5?vec3(.76,.84,1.):vec3(1.,.64,.33);
                if(type>.5 && type<1.5 && zone==3.) color=vec3(1.,.81,.56);
                if(type>1.5 && zone==2.) color=mix(color,vec3(1.,.91,.76),.44);
                if(zone==4. && type>.5) color*=.5;
                color=mix(color,vec3(1.,.87,.70),tint*.36)*mix(.70,1.18,tint);
                gl_FragColor=vec4(color*light*urban*strength*fade*dusk,1.);
            }`,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        });
        const mesh = new THREE.Points(geometry, mat);
        mesh.onBeforeRender = (renderer: import("three").WebGLRenderer) => {
            renderer.getCurrentViewport(mat.uniforms.viewport.value);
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
        return { mesh, wanted: true, refreshGround, cell, coverageFade };
    }
    function remove(key: string, c: ReturnType<typeof create>) {
        map.mapAnchors.remove(c.mesh);
        c.mesh.removeFromParent();
        c.mesh.geometry.dispose();
        c.mesh.material.dispose();
        cells.delete(key);
    }
    const nearOrigin = new THREE.Vector2(),
        nearFadeGrid = new Float32Array(9);
    let nearJobs: LightJob[] = [];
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
            nearJobs = jobs.filter((j) => j.near);
            if (nearJobs.length) nearOrigin.set(nearJobs[0].x, nearJobs[0].y);
            nearFadeGrid.fill(0);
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
                        const fade = mesh.visible && mesh.material?.uniforms?.tileFade?.value;
                        if (fade > 0) coverage.set(key.row * 16384 + key.column, fade);
                    }
                }

            for (const [key, c] of cells) {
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
                u.fade.value = Math.max(0, Math.min(1, u.fade.value + (c.wanted ? step : -step)));
                if (!c.wanted && u.fade.value === 0) remove(key, c);
                else if (u.fade.value !== Number(c.wanted)) map.update();
            }
            nearJobs.forEach((job, i) => {
                nearFadeGrid[i] =
                    cells.get(cellKey(job, 13))?.mesh.material.uniforms.fade.value || 0;
            });
        },
        clear() {
            for (const [key, c] of cells) remove(key, c);
        }
    };
}
export default { regionalLightMesh };
