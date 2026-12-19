import type { TileInternal } from "3d-tiles-renderer/src/base/TileInternal";
export interface SurveyTile extends Omit<TileInternal, "children" | "refine"> {
    refine: string; surveyRefine?: string; surveyFocusBand?: number; surveyWasDrawn?: boolean;
    __distanceFromCamera: number; __depthFromRenderedParent: number; __lastFrameVisited: number; __error: number;
    children: SurveyTile[];
    cached: {
        boundingVolume: { distanceToPoint(point: import("three").Vector3): number; getSphere(sphere: import("three").Sphere): void };
        scene?: import("three").Group; photoBounds?: import("three").Sphere; hasPhoto?: boolean;
        textures: import("three").Texture[]; bytesUsed: number;
    };
}
export interface SurveySource {id: string; title: string; credit: string; url: string; photo?: boolean; legacy?: boolean; continuous?: boolean; orthometric?: boolean}

import type { Group, Matrix4 } from "three";
import type { SurfacePages, Sky, Environment } from "./render-types";
import { TilesRenderer } from "3d-tiles-renderer";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { surveyErrorTarget } from "./survey-budget.ts";
import { surveyTransform } from "./survey-region.ts";
import { GLTFCesiumRTCExtension } from "3d-tiles-renderer/plugins";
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
// 3d-tiles-renderer 0.3 exposes these traversal hooks at runtime only.
interface Traversal {
    preprocessNode(tile: SurveyTile, dir: string, parent: { surveyRefine?: string; } | null): void;
    ensureChildrenArePreprocessed(tile: SurveyTile): void;
    setTileVisible(tile: SurveyTile, visible: boolean): void;
    setTileActive(tile: SurveyTile, active: boolean): void;
    calculateError(tile: SurveyTile): void;
    tileInView(tile: SurveyTile): boolean;
    cameraInfo: {position: import("three").Vector3; sseDenominator: number}[];
    activeTiles: Set<SurveyTile>;
    visibleTiles: Set<SurveyTile>;
    frameCount: number;
    stats: { downloading: number; parsing: number };
}
const SurveyBase = TilesRenderer as new (url: string) => TilesRenderer & Traversal;
export class SurveyRenderer extends SurveyBase {
    declare cameras: import("three").Camera[];
    declare lruCache: TilesRenderer["lruCache"] & {
        itemList: SurveyTile[]; markUsed(tile: SurveyTile): void; updateMemoryUsage(tile: SurveyTile): void;
        cachedBytes: number; maxBytesSize: number;
    };
    declare meanModelBytes: number;
    declare networkBytes: number;
    declare deferUntil: number;
    declare budget: ReturnType<typeof import("./survey-budget").surveyBudget>;
    declare progressive: boolean;
    declare focus: import("three").Vector3;
    declare focusWidth: number;
    declare surveyRadius: number;
    declare surveyWake?: () => void;
    declare branches?: Map<SurveyTile, SurveyTile[]>;
    constructor(url: string) {
        super(url);
        this.meanModelBytes = 512 * 1024;
        this.networkBytes = 0;
        for (const queue of [this.downloadQueue, this.parseQueue]) {
            const previous = queue.priorityCallback;
            queue.priorityCallback = (a: SurveyTile, b: SurveyTile) => {
                if (a.__used !== b.__used) return a.__used ? 1 : -1;
                if (a.__inFrustum !== b.__inFrustum) return a.__inFrustum ? 1 : -1;
                return (b.surveyFocusBand || 0) - (a.surveyFocusBand || 0) || previous(a, b);
            };
        }
        const cache = this.lruCache as unknown as { unloadPriorityCallback(a: SurveyTile, b: SurveyTile): number };
        const oldest = cache.unloadPriorityCallback;
        cache.unloadPriorityCallback = (a, b) => {
            // Both admission and eviction use this comparator. Favour visible,
            // nearby geometry once its directory has been discovered.
            if (a.__inFrustum !== b.__inFrustum) return a.__inFrustum ? -1 : 1;
            const score = (t: SurveyTile) =>
                (t.__hasUnrenderableContent ? -0.5 : 0) +
                Math.log2(1 + t.__distanceFromCamera / 160) +
                0.12 * t.__depthFromRenderedParent +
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
            return {
                ok: true,
                arrayBuffer: () => buffer,
                json: (): unknown => JSON.parse(new TextDecoder().decode(buffer))
            };
        } finally {
            this.budget.release(guess);
        }
    }
    preprocessNode(tile: SurveyTile, dir: string, parent: {surveyRefine?: string} | null = null) {
        const refine = tile.refine || parent?.surveyRefine || "REPLACE";
        super.preprocessNode(tile, dir, parent);
        tile.surveyRefine = refine;
        tile.refine = tile.__hasRenderableContent ? refine : "ADD";
    }
    // Release replacement dependencies outside the current view. On an
    // overlay the native globe is already a valid fallback on newly exposed
    // edges. Keep the complete hierarchy for the next camera position.
    ensureChildrenArePreprocessed(tile: SurveyTile) {
        super.ensureChildrenArePreprocessed(tile);
        if (
            !this.branches ||
            !this.cameraInfo[0] ||
            tile.children.length < 2 ||
            this.branches.has(tile)
        )
            return;
        const children = tile.children,
            nearby = children.filter((child) => this.tileInView(child));
        if (nearby.length !== children.length) {
            this.branches.set(tile, children);
            tile.children = nearby;
        }
    }
    update() {
        this.branches = new Map<SurveyTile, SurveyTile[]>();
        try {
            super.update();
        } finally {
            for (const [tile, children] of this.branches) tile.children = children;
            this.branches = undefined;
        }
        for (const tile of this.activeTiles) {
            if (tile.__lastFrameVisited === this.frameCount && tile.__used) continue;
            if (tile.__wasSetVisible) {
                this.setTileVisible(tile, false);
                tile.__wasSetVisible = false;
            }
            this.setTileActive(tile, false);
            tile.__wasSetActive = false;
            tile.__usedLastFrame = false;
        }
    }
    setTileVisible(tile: SurveyTile, visible: boolean) {
        super.setTileVisible(tile, visible);
        if (visible && this.progressive) tile.surveyWasDrawn = true;
    }
    calculateError(tile: SurveyTile) {
        super.calculateError(tile);
        if (this.focus) {
            // The central viewing footprint gets its first usable model before
            // a large ring of peripheral siblings. Coarse parents still follow
            // the source hierarchy within each projected-distance band.
            const distance = tile.cached.boundingVolume.distanceToPoint(this.focus);
            tile.surveyFocusBand = Math.floor(Math.log2(1 + distance / this.focusWidth));
        }
        // A coarse model already on screen is a valid replacement parent.
        // Keep traversing toward the native error target, while allowing the
        // ready parent to stay visible until its own children can cover it.
        if (this.progressive && tile.surveyWasDrawn && tile.cached.scene) {
            tile.__error = Math.min(tile.__error, (Number(this.errorTarget) + 1) * Number(this.errorThreshold));
        }
    }
    tileInView(tile: SurveyTile) {
        return (
            super.tileInView(tile) &&
            tile.cached.boundingVolume.distanceToPoint(this.cameraInfo[0].position) <
                this.surveyRadius
        );
    }
}
function materialBytes(scene: Group, maxSide: number) {
    const seen = new Set<ArrayBufferLike | import("three").Texture>();
    let bytes = 0;
    scene.traverse(object => {
            const obj = object as import("three").Mesh<import("three").BufferGeometry, import("three").MeshStandardMaterial | import("three").MeshStandardMaterial[]>;
        if (!obj.isMesh) return;
        for (const attr of Object.values(obj.geometry.attributes as Record<string, import("three").BufferAttribute | import("three").InterleavedBufferAttribute>).concat(
            obj.geometry.index || []
        )) {
            const buffer = (("isInterleavedBufferAttribute" in attr ? attr.data : attr).array as ArrayLike<number> & ArrayBufferView).buffer;
            if (buffer && !seen.has(buffer)) {
                bytes += buffer.byteLength;
                seen.add(buffer);
            }
        }
        for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
            const tex = mat.map;
            if (!tex || seen.has(tex)) continue;
            seen.add(tex);
            const original: unknown = tex.image;
            if (!photoTextures.photoImage(original)) continue;
            let image = original;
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
                    image = canvas;
                }
            }
            bytes += Math.ceil(
                image.width * image.height * 4 * (tex.generateMipmaps ? 4 / 3 : 1)
            );
        }
    });
    return bytes;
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
    const cache = tiles.lruCache as typeof tiles.lruCache & {
        minBytesSize: number; maxBytesSize: number; cachedBytes: number;
    };
    tiles.budget = budget;
    tiles.progressive = !!source.continuous;
    tiles.focus = new THREE.Vector3();
    const fallbackMeshes = tiles.progressive ? fallback.photoFallback(THREE, tiles) : undefined;
    tiles.surveyRadius = small ? 2600 : 4200;
    const fineError = small ? 13 : 8;
    tiles.errorTarget = source.continuous ? 50 : fineError;
    tiles.errorThreshold = 2.5;
    tiles.downloadQueue.maxJobs = small ? 2 : 3;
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
    loader.register(() => new GLTFCesiumRTCExtension() as import("three/examples/jsm/loaders/GLTFLoader").GLTFLoaderPlugin);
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
    for (const event of ["load-content", "load-model", "tile-visibility-change", "tiles-load-end"])
        tiles.addEventListener(event, wake);
    tiles.addEventListener("load-model", event => {
        const { scene, tile } = event as {scene: import("three").Group; tile: SurveyTile};
        tile.cached.boundingVolume.getSphere(sphere);
        if (photos) tile.cached.photoBounds = sphere.clone();
        const info = tiles.cameraInfo[0];
        const distance = sphere.center.distanceTo(info.position);
        const pixels = (2 * sphere.radius) / (Math.max(10, distance) * info.sseDenominator);
        const side = Math.min(
            small ? 384 : 512,
            Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, pixels))))
        );
        tile.cached.bytesUsed = materialBytes(scene, side);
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
                        "#include <output_fragment>",
                        "outgoingLight=surveyLight(diffuseColor.rgb,-1.);\n#include <output_fragment>"
                    );
                };
                if (roofStyle) {
                    m.onBeforeCompile = roofStyle.attach;
                    const extended = m as typeof m & {extensions?: {derivatives: boolean}};
                    extended.extensions = { ...extended.extensions, derivatives: true };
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
                            "#include <output_fragment>",
                            `
                        float weight=surveyVisibility*(1.-smoothstep(.72*surveyClip,surveyClip,length(surveyRelative)*1000.));
                        if(weight<1. && fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>weight)discard;
                        #include <output_fragment>
                    `
                        );
                };
                m.customProgramCacheKey = () => source.id;
                if (source.photo && m.map) {
                    tile.cached.hasPhoto = true;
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
            tiles.group.matrixWorld.copy(tiles.group.matrix);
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
