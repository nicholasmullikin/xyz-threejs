import { textureData } from "./render-types.ts";
import type { SurfaceRequest, SurfaceResponse } from "./surface-worker";
import type { CompressedTexture, Texture } from "three";
import { earthWorkerUrl } from "./worker-url.ts";
import { drawCompressed } from "./page-snapshot.ts";
import { rasterBlob, httpError } from "./raster-request.ts";

interface LoadOptions {
    bitmap?: boolean;
    stallMs?: number;
    stageSurface?: boolean;
    compress?: {
        prepare(blob: Blob, signal: AbortSignal): Promise<CompressedTexture | ImageBitmap | undefined> | undefined;
    };
}

// WebGL ignores UNPACK_FLIP_Y_WEBGL for ImageBitmap. Decode in upload
// orientation, keeping Canvas2D fade snapshots in geographic north-up order.
const bitmaps = new WeakMap<Texture, ImageBitmap>();
function releaseBitmap(texture: Texture) {
    const image = bitmaps.get(texture);
    if (!image) return;
    image.close();
    bitmaps.delete(texture);
    texture.removeEventListener("dispose", onDispose);
}
function onDispose(event: {target: Texture}) {
    releaseBitmap(event.target);
}
function drawRaster(
    ctx: CanvasRenderingContext2D, texture: Texture,
    sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number
) {
    if ("isCompressedTexture" in texture && texture.isCompressedTexture) return drawCompressed(ctx, texture, sx, sy, sw, sh, dx, dy, dw, dh);
    const image = texture.image as ImageBitmap | HTMLImageElement | HTMLCanvasElement;
    if (!bitmaps.has(texture)) {
        ctx.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
        return;
    }
    ctx.save();
    ctx.translate(dx, dy + dh);
    ctx.scale(1, -1);
    ctx.drawImage(image, sx, image.height - sy - sh, sw, sh, 0, 0, dw, dh);
    ctx.restore();
}
async function stageSurface(blob: Blob, signal: AbortSignal) {
    if (typeof OffscreenCanvas === "undefined" || typeof Worker === "undefined") return;
    let worker: Worker | undefined, timeout: ReturnType<typeof setTimeout> | undefined;
    let fallback: ((event?: Event) => void) | undefined, image: ImageBitmap | null | undefined;
    try {
        const surface = new Worker(earthWorkerUrl("earth-surface"));
        worker = surface;
        image = await new Promise<ImageBitmap | null | undefined>(resolve => {
            fallback = event => {
                event?.preventDefault();
                resolve(undefined);
            };
            signal.addEventListener("abort", fallback, { once: true });
            surface.onerror = surface.onmessageerror = fallback;
            surface.onmessage = (event: MessageEvent<SurfaceResponse>) => resolve(event.data);
            timeout = setTimeout(() => fallback?.(), 2500);
            surface.postMessage(blob satisfies SurfaceRequest);
        });
        if (!image || signal.aborted) return;
        // Chromium can invalidate the worker's GPU mailbox on termination.
        // Give the page its own copy for later fades and context restoration.
        const canvas = new OffscreenCanvas(image.width, image.height);
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;
        ctx.drawImage(image, 0, 0);
        return canvas.transferToImageBitmap();
    } catch {
        // A blocked worker must not prevent the ordinary bitmap decode.
    } finally {
        image?.close();
        if (fallback) signal.removeEventListener("abort", fallback);
        clearTimeout(timeout);
        worker?.terminate();
    }
}
/** Abortable image loading. Texture ownership transfers to the successful caller. */
function createTextureLoader(THREE: typeof import("../three")) {
    const requests = new Set<() => void>();
    let disposed = false;
    return {
        load(
            url: string,
            onLoad: (texture: Texture) => void,
            onProgress?: (event: ProgressEvent) => void,
            onError: (error: unknown) => void = () => {},
            options: LoadOptions = {}
        ) {
            if (disposed) return;
            const controller = new AbortController();
            let pending: HTMLImageElement | undefined;
            const { bitmap = false, stallMs = bitmap ? 15000 : 0 } = options;
            let objectUrl: string | undefined,
                encodedBytes = 0,
                timer: ReturnType<typeof setTimeout> | undefined,
                phase = "transfer";
            let receivedBytes = 0,
                lastProgress = performance.now();
            const finish = () => {
                clearTimeout(timer);
                requests.delete(cancel);
                if (objectUrl) {
                    URL.revokeObjectURL(objectUrl);
                    objectUrl = undefined;
                }
            };
            const cancel = () => {
                if (controller.signal.aborted) return;
                controller.abort();
                if (pending) {
                    pending.onerror?.(new Event("error"));
                    pending.onload = null;
                    pending.onerror = null;
                    pending.src = "";
                }
                finish();
            };
            requests.add(cancel);
            function checkProgress() {
                const remaining = stallMs - (performance.now() - lastProgress);
                if (remaining > 0) {
                    timer = setTimeout(checkProgress, remaining);
                    return;
                }
                cancel();
                if (!disposed)
                    onError(
                        Object.assign(new Error(`Texture ${phase} stalled`), { stalled: phase })
                    );
            }
            if (stallMs) timer = setTimeout(checkProgress, stallMs);
            const download = stallMs
                ? rasterBlob(url, controller.signal, event => {
                      if (!event || event.loaded > receivedBytes) {
                          lastProgress = performance.now();
                          receivedBytes = event?.loaded ?? 0;
                      }
                      if (event && onProgress) onProgress(event);
                  })
                : fetch(url, { signal: controller.signal }).then(response => {
                      if (!response.ok) throw httpError(response.status, response.headers);
                      return response.blob();
                  });
            download
                .then(async blob => {
                    if (disposed || controller.signal.aborted) return;
                    encodedBytes = blob.size;
                    lastProgress = performance.now();
                    phase = "decode";
                    if (options.compress) {
                        const compressed = await options.compress.prepare(blob, controller.signal);
                        if (compressed) return compressed;
                        if (disposed || controller.signal.aborted) return;
                    }
                    if (options.stageSurface) {
                        const surface = await stageSurface(blob, controller.signal);
                        if (surface) return surface;
                        if (disposed || controller.signal.aborted) return;
                    }
                    if (bitmap && typeof createImageBitmap === "function") {
                        try {
                            return await createImageBitmap(blob, {
                                imageOrientation: "flipY",
                                premultiplyAlpha: "none",
                                colorSpaceConversion: "none"
                            });
                        } catch {
                            if (disposed || controller.signal.aborted) return;
                            // Browsers and codecs can implement different bitmap
                            // options. The HTML decoder retains the original path.
                        }
                    }
                    return new Promise<HTMLImageElement>((resolve, reject) => {
                        const image = (pending = new Image());
                        image.onload = () => resolve(image);
                        image.onerror = () => reject(Error("Texture image decoding failed"));
                        objectUrl = URL.createObjectURL(blob);
                        image.src = objectUrl;
                    });
                })
                .then(image => {
                    if (!image) return;
                    if (disposed || controller.signal.aborted) {
                        if ("isCompressedTexture" in image) image.dispose();
                        else if ("close" in image) image.close();
                        return;
                    }
                    const texture = "isCompressedTexture" in image ? image : new THREE.Texture(image);
                    if ("close" in image) {
                        texture.flipY = false;
                        bitmaps.set(texture, image);
                        texture.addEventListener("dispose", onDispose);
                    }
                    textureData(texture).encodedBytes = encodedBytes;
                    texture.needsUpdate = true;
                    onLoad(texture);
                })
                .catch((error: unknown) => {
                    if (!disposed && !controller.signal.aborted && !(error instanceof Error && error.name === "AbortError"))
                        onError(error);
                })
                .finally(finish);
            return cancel;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const cancel of requests) cancel();
            requests.clear();
        }
    };
}
// Conservative RGBA8 residency, including mip levels. The driver may allocate more.
function estimatedBytes(texture: Pick<Texture, "image" | "generateMipmaps"> & Partial<Pick<Texture, "userData">>): number {
    const blockBytes = texture.userData ? textureData({ userData: texture.userData }).blockBytes : undefined;
    if (blockBytes) return blockBytes;
    const image = texture.image as { width: number; height: number } | undefined;
    let width = image?.width || 0,
        height = image?.height || 0,
        bytes = 0;
    if (!width || !height) return 0;
    bytes = width * height * 4;
    while (texture.generateMipmaps && (width > 1 || height > 1)) {
        width = Math.max(1, Math.floor(width / 2));
        height = Math.max(1, Math.floor(height / 2));
        bytes += width * height * 4;
    }
    return bytes;
}
export { createTextureLoader, estimatedBytes, releaseBitmap, drawRaster };
