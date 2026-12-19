import type { Texture } from "three";
import type { GLTF, GLTFParser } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { SurveyRenderer, SurveyTile } from "./survey-mesh";
type PhotoImage = ImageBitmap | HTMLCanvasElement | HTMLImageElement | OffscreenCanvas;
function photoImage(value: unknown): value is PhotoImage {
    return (typeof ImageBitmap !== "undefined" && value instanceof ImageBitmap) ||
        (typeof HTMLCanvasElement !== "undefined" && value instanceof HTMLCanvasElement) ||
        (typeof HTMLImageElement !== "undefined" && value instanceof HTMLImageElement) ||
        (typeof OffscreenCanvas !== "undefined" && value instanceof OffscreenCanvas);
}
export function resizeTextures(scene: import("three").Object3D, maxSide: number) {
    const seen = new Set<import("three").Texture>();
    scene.traverse(object => {
        const obj = object as import("three").Mesh<import("three").BufferGeometry, import("three").MeshStandardMaterial | import("three").MeshStandardMaterial[]>;
        if (!obj.isMesh) return;
        for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
            const tex = mat.map;
            if (!tex || seen.has(tex)) continue;
            seen.add(tex);
            const original: unknown = tex.image;
            if (!photoImage(original)) continue;
            const image = original;
            if (Math.max(image.width, image.height) > maxSide) {
                const scale = maxSide / Math.max(image.width, image.height),
                    canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(image.width * scale));
                canvas.height = Math.max(1, Math.round(image.height * scale));
                const ctx = canvas.getContext("2d");
                if (ctx) {
                    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
                    // Tile loaders can share the original source across textures and tiles.
                    tex.source = new (tex.source.constructor as typeof import("three").Source)(canvas);
                    tex.needsUpdate = true;
                }
            }
        }
    });
}
function embeddedImage(json: unknown, id: number) {
    if (!Number.isInteger(id) || id < 0 || !json || typeof json !== "object" || !("textures" in json) || !Array.isArray(json.textures) ||
        !("images" in json) || !Array.isArray(json.images)) return;
    const texture: unknown = json.textures[id];
    if (!texture || typeof texture !== "object" || !("source" in texture) ||
        typeof texture.source !== "number" || !Number.isInteger(texture.source) || texture.source < 0) return;
    const image: unknown = json.images[texture.source];
    if (!image || typeof image !== "object" || !("bufferView" in image) ||
        typeof image.bufferView !== "number" || !Number.isInteger(image.bufferView) || image.bufferView < 0) return;
    const mimeType = "mimeType" in image ? image.mimeType : undefined;
    if (mimeType !== undefined && typeof mimeType !== "string") return;
    return { bufferView: image.bufferView, mimeType };
}
function closeImage(image: unknown) {
    if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) image.close();
}
// Keep a bounded set of original embedded photographs. A tile first seen in
// the distance can recover its source texels when the camera approaches.
function surveyTextures(small: boolean, tiles: SurveyRenderer, stats: import("./survey").SurveyStats, wake: () => void) {
    const MIB = 1024 * 1024,
        sourceLimit = (small ? 6 : 18) * MIB,
        extraLimit = (small ? 5 : 18) * MIB;
    const blobs = new Map<Texture, { blob: Blob; w: number; h: number }>(),
        upgrades = new Map<Texture, { tile: SurveyTile; base: PhotoImage; backupBytes: number; extra: number; lastVisible?: number }>();
    let sourceBytes = 0,
        extraBytes = 0,
        busy = false,
        disposed = false,
        baseBytes = 0;
    const memory = (w: number, h: number, tex: Texture) => Math.ceil(w * h * 4 * (tex.generateMipmaps ? 4 / 3 : 1));
    function report() {
        stats.photoSourceBytes = sourceBytes;
        stats.photoExtraBytes = extraBytes;
        stats.photoBackupBytes = baseBytes;
    }
    function forget(tex: Texture) {
        const record = blobs.get(tex);
        if (!record) return;
        sourceBytes -= record.blob.size;
        blobs.delete(tex);
        report();
    }
    function release(event: {target: Texture}) {
        const tex = event.target;
        tex.removeEventListener("dispose", release);
        forget(tex);
        const previous = upgrades.get(tex);
        if (previous) {
            extraBytes -= previous.extra;
            baseBytes -= previous.backupBytes;
            closeImage(previous.base);
            upgrades.delete(tex);
        }
        report();
    }
    function register(parser: GLTFParser) {
        return {
            name: "EARTH_survey_embedded_images",
            async afterRoot(result: GLTF) {
                const pending = [],
                    textures = new Set<import("three").Texture>();
                result.scene.traverse(object => {
            const o = object as import("three").Mesh<import("three").BufferGeometry, import("three").MeshStandardMaterial | import("three").MeshStandardMaterial[]>;
                    if (o.material)
                        for (const mat of Array.isArray(o.material) ? o.material : [o.material]) if (mat.map) textures.add(mat.map);
                });
                for (const tex of textures) {
                    const id = parser.associations.get(tex)?.textures;
                    const image = id === undefined ? undefined : embeddedImage(parser.json, id);
                    const src: unknown = tex.image;
                    if (!image || !photoImage(src) || Math.max(src.width, src.height) <= 256) continue;
                    pending.push(
                        parser.getDependency("bufferView", image.bufferView).then((buffer: unknown) => {
                            if (disposed || !(buffer instanceof ArrayBuffer) || buffer.byteLength > sourceLimit / 2) return;
                            while (blobs.size && sourceBytes + buffer.byteLength > sourceLimit)
                                forget(blobs.keys().next().value!);
                            const blob = new Blob([buffer], { type: image.mimeType });
                            blobs.set(tex, { blob, w: src.width, h: src.height });
                            sourceBytes += blob.size;
                            tex.addEventListener("dispose", release);
                            report();
                        })
                    );
                }
                await Promise.all(pending);
            }
        };
    }
    function replaceImage(tex: Texture, image: PhotoImage) {
        // WebGL2 uses immutable storage, so growing texSubImage2D would fail.
        tex.removeEventListener("dispose", release);
        tex.dispose();
        tex.source = new (tex.source.constructor as typeof import("three").Source)(image);
        tex.addEventListener("dispose", release);
        tex.needsUpdate = true;
    }
    function reduce(tex: Texture, state: {base: PhotoImage; tile: SurveyTile; extra: number; backupBytes: number}) {
        const image: unknown = tex.image;
        replaceImage(tex, state.base);
        closeImage(image);
        extraBytes -= state.extra;
        baseBytes -= state.backupBytes;
        tiles.resourceTracker.release(state.tile, state);
        upgrades.delete(tex);
        report();
    }
    function update() {
        const now = performance.now();
        if (disposed || busy || !blobs.size || now < tiles.deferUntil) return;
        // Release enhancements belonging to hidden replacement parents before
        // admitting new close-up textures. The cheap base remains drawable.
        for (const [tex, state] of upgrades) {
            if (tiles.visibleTiles.has(state.tile)) state.lastVisible = now;
            else if (now - state.lastVisible! > 550) reduce(tex, state);
        }
        const info = tiles.cameraInfo[0],
            axis = tiles.cameras[0].matrixWorld.elements;
        let best;
        for (const tile of tiles.visibleTiles) {
            if (tile.children?.length && tile.traversal.error > Number(tiles.errorTarget) * 1.6) continue;
            const maps = tile.engineData.textures,
                sphere = tile.engineData.photoBounds;
            if (!maps?.length || !sphere) continue;
            const dx = sphere.center.x - info.position.x,
                dy = sphere.center.y - info.position.y,
                dz = sphere.center.z - info.position.z;
            const distance = Math.max(10, Math.hypot(dx, dy, dz));
            const depth = -(axis[8] * dx + axis[9] * dy + axis[10] * dz);
            const offAxis = Math.max(
                0,
                Math.sqrt(Math.max(0, distance * distance - depth * depth)) - sphere.radius
            );
            const target = Math.min(
                small ? 768 : 1536,
                (2 * sphere.radius) / (distance * info.sseDenominator)
            );
            for (const tex of maps) {
                const record = blobs.get(tex),
                    old: unknown = tex.image;
                if (!record || !photoImage(old)) continue;
                const current = Math.max(old.width, old.height),
                    original = Math.max(record.w, record.h);
                const wanted = Math.min(original, 2 ** Math.ceil(Math.log2(Math.max(1, target))));
                if (wanted < current * 1.75) continue;
                // Stream a single mip at a time. One oversized tile must not
                // prevent adjacent visible textures from making any progress.
                const scale = Math.min(wanted, current * 2) / original,
                    w = Math.max(1, Math.round(record.w * scale)),
                    h = Math.max(1, Math.round(record.h * scale));
                const extra = memory(w, h, tex) - memory(old.width, old.height, tex);
                if (
                    extraBytes + extra > extraLimit ||
                    tiles.lruCache.cachedBytes + extra > tiles.lruCache.maxBytesSize
                )
                    continue;
                const score = Math.min(target, original) / current / (1 + (4 * offAxis) / distance);
                if (!best || score > best.score)
                    best = { tex, record, tile, old, w, h, extra, score };
            }
        }
        if (!best) return;
        const { tex, record, tile, old, w, h, extra } = best;
        busy = true;
        createImageBitmap(record.blob, {
            resizeWidth: w,
            resizeHeight: h,
            resizeQuality: "high",
            colorSpaceConversion: "none",
            premultiplyAlpha: "none"
        })
            .then(image => {
                if (
                    disposed ||
                    !tiles.visibleTiles.has(tile) ||
                    blobs.get(tex) !== record ||
                    tex.image !== old
                ) {
                    image.close();
                    return;
                }
                replaceImage(tex, image);
                let state = upgrades.get(tex);
                if (!state) {
                    state = { tile, base: old, backupBytes: old.width * old.height * 4, extra: 0 };
                    baseBytes += state.backupBytes;
                    upgrades.set(tex, state);
                } else closeImage(old);
                extraBytes += extra;
                state.extra += extra;
                state.lastVisible = performance.now();
                tiles.resourceTracker.release(tile, state);
                tiles.resourceTracker.track(tile, state, { bytes: state.extra });
                stats.photoPromotions = (stats.photoPromotions || 0) + 1;
                report();
            })
            .catch(() => forget(tex))
            .finally(() => {
                busy = false;
                if (!disposed) wake();
            });
    }
    function dispose() {
        disposed = true;
        for (const tex of new Set([...blobs.keys(), ...upgrades.keys()]))
            tex.removeEventListener("dispose", release);
        for (const state of upgrades.values()) closeImage(state.base);
        blobs.clear();
        upgrades.clear();
        sourceBytes = extraBytes = baseBytes = 0;
        report();
    }
    return { register, update, dispose };
}
export { surveyTextures, photoImage };
