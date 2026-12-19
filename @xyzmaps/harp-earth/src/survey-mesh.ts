import { type Tile, LRUCache, DownloadPriorityQueue, PriorityQueue } from "3d-tiles-renderer/core";
export interface SurveyTile extends Tile {
    surveyRefine?: Tile["refine"]; surveyFocusBand?: number;
    internal: Tile["internal"] & { depthFromRenderedParent: number; hasRenderableContent: boolean; hasUnrenderableContent: boolean };
    children: SurveyTile[];
    engineData: {
        boundingVolume: { distanceToPoint(point: import("three").Vector3): number; getSphere(sphere: import("three").Sphere): void };
        scene?: import("three").Group; photoBounds?: import("three").Sphere; hasPhoto?: boolean;
        textures: import("three").Texture[];
    };
}
export interface SurveySource {id: string; title: string; credit: string; url: string; photo?: boolean; legacy?: boolean; continuous?: boolean; orthometric?: boolean}

import type { Matrix4 } from "three";
import type { SurfacePages, Sky, Environment } from "./render-types";
import { TilesRenderer } from "3d-tiles-renderer";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { surveyErrorTarget } from "./survey-budget.ts";
import { surveyTransform } from "./survey-region.ts";
import { GLTFCesiumRTCExtension } from "3d-tiles-renderer/src/three/plugins/gltf/GLTFCesiumRTCExtension.js";
import * as styles from "./survey-buildings.ts";
import * as legacy from "./survey-legacy.ts";
import * as lighting from "./survey-light.ts";
import * as photoTextures from "./survey-textures.ts";
import * as fallback from "./survey-fallback.ts";
import geoid from "./survey-geoid.json";

function geoidHeight(lat: number, lon: number) {
    const grid = geoid.find(
        g =>
            lon >= g.west &&
            lon <= g.west + g.step * (g.nx - 1) &&
            lat >= g.south &&
            lat <= g.south + g.step * (g.samples.length / g.nx - 1)
    );
    if (!grid) return 0;
    const { west, south, step, nx, samples } = grid;
    const ix = Math.max(0, Math.min(nx - 1.00001, (lon - west) / step));
    const iy = Math.max(0, Math.min(samples.length / nx - 1.00001, (lat - south) / step));
    const x = Math.floor(ix),
        y = Math.floor(iy),
        u = ix - x,
        v = iy - y,
        i = x + y * nx;
    return (
        ((1 - u) * (1 - v) * samples[i] +
            u * (1 - v) * samples[i + 1] +
            (1 - u) * v * samples[i + nx] +
            u * v * samples[i + nx + 1]) *
        0.1
    );
}

// Directory-only levels have no geometry to replace. Visiting every sibling
// under a nationwide empty ancestor can consume the entire cache in JSON.
// 3d-tiles-renderer 0.5 exposes these traversal hooks at runtime only.
interface ViewError { inView: boolean; error: number; distanceFromCamera: number }
interface Traversal {
    preprocessNode(tile: SurveyTile, dir: string, parent: { surveyRefine?: Tile["refine"]; } | null): void;
    calculateTileViewError(tile: SurveyTile, target: ViewError): void;
    cameraInfo: {position: import("three").Vector3; sseDenominator: number}[];
    visibleTiles: Set<SurveyTile>;
    stats: { downloading: number; parsing: number };
}
const SurveyBase = TilesRenderer as new (url: string) => TilesRenderer & Traversal;
export class SurveyRenderer extends SurveyBase {
    declare cameras: import("three").Camera[];
    readonly models = new Set<SurveyTile>();
    declare meanModelBytes: number;
    declare networkBytes: number;
    declare deferUntil: number;
    declare budget: ReturnType<typeof import("./survey-budget").surveyBudget>;
    declare focus: import("three").Vector3;
    declare focusWidth: number;
    declare surveyRadius: number;
    declare surveyWake?: () => void;
    constructor(url: string) {
        super(url);
        // r187 experiment uses 3D Tiles 0.5, whose default queues and cache are shared.
        const priority = this.downloadQueue.priorityCallback;
        const eviction = this.lruCache.unloadPriorityCallback;
        this.lruCache = new LRUCache();
        this.lruCache.unloadPriorityCallback = eviction;
        this.downloadQueue = new DownloadPriorityQueue();
        this.parseQueue = new PriorityQueue();
        this.loadSiblings = false;
        this.addEventListener("dispose-model", ({tile}) => this.models.delete(tile as SurveyTile));
        this.meanModelBytes = 512 * 1024;
        this.networkBytes = 0;
        for (const queue of [this.downloadQueue, this.parseQueue]) {
            queue.priorityCallback = (a: SurveyTile, b: SurveyTile) => {
                if (a.traversal.used !== b.traversal.used) return a.traversal.used ? 1 : -1;
                if (a.traversal.inFrustum !== b.traversal.inFrustum) return a.traversal.inFrustum ? 1 : -1;
                return (b.surveyFocusBand || 0) - (a.surveyFocusBand || 0) || priority(a, b);
            };
        }
        const cache = this.lruCache as unknown as { unloadPriorityCallback(a: SurveyTile, b: SurveyTile): number };
        const oldest = cache.unloadPriorityCallback;
        cache.unloadPriorityCallback = (a, b) => {
            // Both admission and eviction use this comparator. Favour visible,
            // nearby geometry once its directory has been discovered.
            if (a.traversal.inFrustum !== b.traversal.inFrustum) return a.traversal.inFrustum ? -1 : 1;
            const score = (t: SurveyTile) =>
                (t.internal.hasUnrenderableContent ? -0.5 : 0) +
                Math.log2(1 + t.traversal.distanceFromCamera / 160) +
                0.12 * t.internal.depthFromRenderedParent +
                (t.surveyFocusBand || 0);
            const delta = score(a) - score(b);
            return delta || oldest(a, b);
        };
    }
    async fetchData(url: string, options: RequestInit | undefined) {
        const signal = options?.signal;
        const directory = /\.json(?:[?#]|$)/i.test(url);
        const guess = directory ? 32768 : this.meanModelBytes;
        // Wait inside the renderer's priority queue. Declining a traversal's
        // request can leave a replacement parent waiting for an unloaded child.
        while (true) {
            signal?.throwIfAborted();
            if (!(this.deferUntil > performance.now()) && this.budget.reserve(guess)) break;
            const delay = Math.max(
                50,
                this.deferUntil - performance.now() || 0,
                this.budget.delay(guess)
            );
            await new Promise<void>((resolve, reject) => {
                const done = () => {
                    signal?.removeEventListener("abort", cancel);
                    resolve();
                };
                const timer = setTimeout(done, Math.min(1000, delay));
                function cancel() {
                    clearTimeout(timer);
                    reject(signal?.reason);
                }
                signal?.addEventListener("abort", cancel, { once: true });
            });
        }
        try {
            const response = await fetch(url, options);
            if (!response.ok) return response;
            const buffer = await response.arrayBuffer();
            this.networkBytes += buffer.byteLength;
            this.budget.pay(buffer.byteLength);
            if (!directory)
                this.meanModelBytes = Math.max(
                    65536,
                    Math.min(3 * 1024 * 1024, 0.75 * this.meanModelBytes + 0.25 * buffer.byteLength)
                );
            return new Response(buffer, { headers: response.headers });
        } finally {
            this.budget.release(guess);
        }
    }
    preprocessNode(tile: SurveyTile, dir: string, parent: {surveyRefine?: Tile["refine"]} | null = null) {
        const refine = tile.refine || parent?.surveyRefine || "REPLACE";
        super.preprocessNode(tile, dir, parent);
        tile.surveyRefine = refine;
        tile.refine = tile.internal.hasRenderableContent ? refine : "ADD";
    }
    calculateTileViewError(tile: SurveyTile, target: ViewError) {
        super.calculateTileViewError(tile, target);
        if (target.distanceFromCamera >= this.surveyRadius) target.inView = false;
        if (this.focus) {
            // The central viewing footprint gets its first usable model before
            // a large ring of peripheral siblings. Coarse parents still follow
            // the source hierarchy within each projected-distance band.
            const distance = tile.engineData.boundingVolume.distanceToPoint(this.focus);
            tile.surveyFocusBand = Math.floor(Math.log2(1 + distance / this.focusWidth));
        }
    }
}
function resizeTextures(scene: import("three").Object3D, maxSide: number) {
    const seen = new Set<import("three").Texture>();
    scene.traverse(object => {
        const obj = object as import("three").Mesh<import("three").BufferGeometry, import("three").MeshStandardMaterial | import("three").MeshStandardMaterial[]>;
        if (!obj.isMesh) return;
        for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
            const tex = mat.map;
            if (!tex || seen.has(tex)) continue;
            seen.add(tex);
            const original: unknown = tex.image;
            if (!photoTextures.photoImage(original)) continue;
            const image = original;
            if (Math.max(image.width, image.height) > maxSide) {
                const scale = maxSide / Math.max(image.width, image.height),
                    canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(image.width * scale));
                canvas.height = Math.max(1, Math.round(image.height * scale));
                const ctx = canvas.getContext("2d");
                if (ctx) {
                    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
                    tex.image = canvas;
                    tex.needsUpdate = true;
                    if ("close" in image) image.close();
                }
            }
        }
    });
}
export function createSurveyMesh(
    THREE: typeof import("../three"),
    map: import("@xyzmaps/harp-mapview").MapView,
    source: SurveySource,
    small: boolean,
    stats: import("./survey").SurveyStats,
    surfacePages: SurfacePages,
    sky: Sky,
    environment: Environment,
    budget: { available(): number; reserve(size: number): boolean; release(size: number): void; pay(size: number): void; delay(size: number): number; }
) {
    const sun = sky.uniforms.sunDirection;
    const tiles = new SurveyRenderer(new URL(source.url, location.href).href);
    const cache = tiles.lruCache;
    tiles.budget = budget;
    tiles.focus = new THREE.Vector3();
    const fallbackMeshes = source.continuous ? fallback.photoFallback(THREE, tiles) : undefined;
    tiles.surveyRadius = small ? 2600 : 4200;
    const fineError = small ? 13 : 8;
    tiles.errorTarget = source.continuous ? 50 : fineError;
    tiles.loadAncestors = !!source.continuous;
    tiles.downloadQueue.maxJobsPerOrigin = small ? 2 : 3;
    tiles.parseQueue.maxJobs = 1;
    tiles.lruCache.minSize = small ? 55 : 85;
    tiles.lruCache.maxSize = small ? 220 : 420;
    cache.minBytesSize = (small ? 40 : 72) * 1024 * 1024;
    cache.maxBytesSize = (small ? 84 : 155) * 1024 * 1024;
    const abort = new AbortController();
    tiles.fetchOptions = { signal: abort.signal };
    const draco = new DRACOLoader().setDecoderPath("resources/earth/draco/").setWorkerLimit(1);
    const loader = new GLTFLoader(tiles.manager)
        .setDRACOLoader(draco)
        .setMeshoptDecoder(MeshoptDecoder);
    const photos =
        source.photo && typeof createImageBitmap === "function"
            ? photoTextures.surveyTextures(small, tiles, stats, wake)
            : undefined;
    if (photos) loader.register(photos.register);
    if (source.legacy) {
        const parse = loader.parse.bind(loader);
        loader.parse = (data, path, onLoad, onError) => {
            try {
                parse(typeof data === "string" ? data : legacy.upgradePhotoGlb(data), path, onLoad, onError);
            } catch (error) {
                if (!onError) throw error;
                onError(new ErrorEvent("error", { error, message: String(error) }));
            }
        };
    }
    loader.register(() => new GLTFCesiumRTCExtension() as import("three/examples/jsm/loaders/GLTFLoader.js").GLTFLoaderPlugin);
    tiles.manager.addHandler(/\.gltf$/i, loader);
    const camera = new THREE.PerspectiveCamera(),
        resolution = new THREE.Vector2();
    tiles.setCamera(camera);
    tiles.group.matrixAutoUpdate = false;
    map.scene.add(tiles.group);
    let disposed = false,
        previousLat = Infinity,
        previousLon = Infinity,
        transform: Matrix4;
    let needsTraversal = true;
    const lastCamera = new THREE.Matrix4(),
        lastProjection = new THREE.Matrix4(),
        lastSize = new THREE.Vector2(),
        sphere = new THREE.Sphere();
    const visibility = { value: 1 },
        clipRange = { value: 3000 },
        eye = new THREE.Vector3(),
        inverse = new THREE.Matrix4();
    function wake() {
        needsTraversal = true;
        if (!disposed) map.update();
    }
    tiles.surveyWake = wake;
    for (const event of ["needs-update", "load-model", "tile-visibility-change", "tiles-load-end"])
        tiles.addEventListener(event, wake);
    tiles.addEventListener("load-model", event => {
        const scene = event.scene, tile = event.tile as SurveyTile;
        tile.engineData.boundingVolume.getSphere(sphere);
        if (photos) tile.engineData.photoBounds = sphere.clone();
        const info = tiles.cameraInfo[0];
        const distance = sphere.center.distanceTo(info.position);
        const pixels = (2 * sphere.radius) / (Math.max(10, distance) * info.sseDenominator);
        const side = Math.min(
            small ? 384 : 512,
            Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, pixels))))
        );
        resizeTextures(scene, side);
        tiles.models.add(tile);
        const roofStyle = source.continuous
            ? undefined
            : styles.surveyRoofStyle(
                  THREE,
                  map,
                  tiles.ellipsoid.getPositionToCartographic(sphere.center, {}) as {lat: number; lon: number; height: number},
                  surfacePages,
                  sun,
                  source.photo
              );
        scene.renderOrder = -10;
        scene.traverse(object => {
            const mesh = object as import("three").Mesh<import("three").BufferGeometry, import("three").MeshStandardMaterial | import("three").MeshStandardMaterial[]>;
            mesh.renderOrder = -10;
            if (!mesh.isMesh) return;
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            if (roofStyle) {
                mesh.onBeforeRender = roofStyle.bind;
                mesh.onAfterRender = roofStyle.release;
            }
            for (const m of materials) {
                const data = m.userData as { earthSurvey?: boolean };
                if (data.earthSurvey) continue;
                data.earthSurvey = true;
                if (source.photo && !m.map && m.opacity === 0) {
                    m.visible = false;
                    continue;
                }
                m.stencilWrite = true;
                m.stencilRef = 64;
                m.stencilWriteMask = 64;
                m.stencilZPass = THREE.ReplaceStencilOp;
                m.stencilFunc = THREE.AlwaysStencilFunc;
                m.onBeforeCompile = (shader: { fragmentShader: string; }) => {
                    shader.fragmentShader = shader.fragmentShader.replace(
                        "#include <opaque_fragment>",
                        "outgoingLight=surveyLight(diffuseColor.rgb,-1.);\n#include <opaque_fragment>"
                    );
                };
                if (roofStyle) {
                    m.onBeforeCompile = roofStyle.attach;
                }
                const applyStyle = m.onBeforeCompile;
                m.onBeforeCompile = (shader, renderer) => {
                    applyStyle(shader, renderer);
                    lighting.attachSurveyLight(shader, sky, environment);
                    shader.uniforms.surveyVisibility = visibility;
                    shader.uniforms.surveyClip = clipRange;
                    shader.fragmentShader =
                        "uniform float surveyVisibility,surveyClip;\n" +
                        shader.fragmentShader.replace(
                            "#include <opaque_fragment>",
                            `
                        float weight=surveyVisibility*(1.-smoothstep(.72*surveyClip,surveyClip,length(surveyRelative)*1000.));
                        if(weight<1. && fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>weight)discard;
                        #include <opaque_fragment>
                    `
                        );
                };
                m.customProgramCacheKey = () => source.id;
                if (source.photo && m.map) {
                    tile.engineData.hasPhoto = true;
                    m.transparent = false;
                    m.opacity = 1;
                }
                if (!source.photo && !m.map) m.color?.setHex(0xcdbea8);
            }
        });
    });
    let lastTraversalTime = 0,
        settleTimer: string | number | NodeJS.Timeout | undefined,
        qualityTimer: string | number | NodeJS.Timeout | undefined,
        firstContent = 0;
    const lastEye = new THREE.Vector3(),
        lastRotation = new THREE.Quaternion();
    const masksTerrain = source.continuous &&
        lighting.createSurveyTerrainMask(THREE, map.camera, tiles.group, visibility, clipRange, resolution);
    return {
        masksTerrain(point: import("three").Vector3) {
            return !disposed && !!stats.visible && !!masksTerrain && masksTerrain(point);
        },
        update(day: number) {
            const lastVisibility = visibility.value;
            visibility.value =
                (source.continuous ? THREE.MathUtils.smoothstep(day, -0.075, 0.105) : 1) *
                THREE.MathUtils.smoothstep(map.zoomLevel, 12.4, 13.1);
            if (Math.abs(lastVisibility - visibility.value) > 0.001) needsTraversal = true;
            clipRange.value = tiles.surveyRadius = Math.min(
                small ? 3000 : 4500,
                Math.max(1700, 4.8 * map.targetDistance)
            );
            const now = performance.now();
            if (source.continuous && tiles.visibleTiles.size && tiles.errorTarget !== fineError) {
                firstContent ||= now;
                const age = now - firstContent;
                const goal = surveyErrorTarget(tiles, age, fineError);
                if (tiles.errorTarget !== goal) {
                    tiles.errorTarget = goal;
                    needsTraversal = true;
                    clearTimeout(qualityTimer);
                    qualityTimer = undefined;
                }
                if (!qualityTimer && goal !== fineError)
                    qualityTimer = setTimeout(
                        () => {
                            qualityTimer = undefined;
                            wake();
                        },
                        (goal === 50 ? 1900 : 5200) - age + 10
                    );
            }
            if (lastTraversalTime) {
                const dt = Math.max(0.016, Math.min(0.25, (now - lastTraversalTime) / 1000));
                if (
                    lastEye.distanceTo(map.camera.position) >
                        Math.max(12, 0.26 * map.targetDistance * dt) ||
                    lastRotation.angleTo(map.camera.quaternion) > 0.9 * dt
                ) {
                    tiles.deferUntil = now + 135;
                    clearTimeout(settleTimer);
                    settleTimer = setTimeout(wake, 140);
                }
            }
            lastTraversalTime = now;
            lastEye.copy(map.camera.position);
            lastRotation.copy(map.camera.quaternion);
            map.renderer.getDrawingBufferSize(resolution);
            if (
                !needsTraversal &&
                lastCamera.equals(map.camera.matrixWorld) &&
                lastProjection.equals(map.camera.projectionMatrix) &&
                lastSize.equals(resolution)
            )
                return;
            needsTraversal = false;
            lastCamera.copy(map.camera.matrixWorld);
            lastProjection.copy(map.camera.projectionMatrix);
            lastSize.copy(resolution);
            const { latitude: lat, longitude: lon } = map.target;
            if (Math.abs(lat - previousLat) + Math.abs(lon - previousLon) > 0.008) {
                transform = surveyTransform(
                    THREE,
                    lat,
                    lon,
                    source.orthometric ? 0 : geoidHeight(lat, lon)
                );
                previousLat = lat;
                previousLon = lon;
            }
            // Select in a rigid ECEF frame. Keep the surveyed camera position
            // exact, then restore the ellipsoid differential for drawing.
            eye.copy(map.camera.position).applyMatrix4(inverse.copy(transform).invert());
            map.projection.projectPoint(map.target, tiles.focus).applyMatrix4(inverse);
            tiles.focusWidth = Math.max(50, map.targetDistance * 0.33);
            tiles.group.matrix.makeTranslation(-eye.x, -eye.y, -eye.z);
            tiles.group.updateMatrixWorld(true);
            const setDrawTransform = () => {
                tiles.group.matrix.copy(transform);
                const el = tiles.group.matrix.elements,
                    p = map.camera.position;
                el[12] -= p.x;
                el[13] -= p.y;
                el[14] -= p.z;
                tiles.group.updateMatrixWorld(true);
            };
            camera.quaternion.copy(map.camera.quaternion);
            camera.projectionMatrix.copy(map.camera.projectionMatrix);
            camera.projectionMatrixInverse.copy(map.camera.projectionMatrixInverse);
            camera.updateMatrixWorld(true);
            map.renderer.getDrawingBufferSize(resolution);
            tiles.setResolution(camera, resolution.x, resolution.y);

            fallbackMeshes?.clear();
            tiles.update();
            stats.fallbackMeshes = fallbackMeshes?.update(map.targetDistance, camera) || 0;
            setDrawTransform();
            photos?.update();
            stats.visible = tiles.visibleTiles.size + stats.fallbackMeshes;
            stats.bytes = cache.cachedBytes;
            stats.transferred = tiles.networkBytes;
            stats.pending = tiles.stats.downloading + tiles.stats.parsing;
        },
        dispose() {
            disposed = true;
            fallbackMeshes?.clear();
            clearTimeout(settleTimer);
            clearTimeout(qualityTimer);
            tiles.surveyWake = undefined;
            abort.abort();
            tiles.group.removeFromParent();
            photos?.dispose();
            tiles.dispose();
            draco.dispose();
        }
    };
}
