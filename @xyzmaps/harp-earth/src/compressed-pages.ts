import { textureData } from "./render-types.ts";
import type { EncodeRequest, EncodeResponse, EncodedBlocks } from "./bc7-worker";
import * as workerUrlModule from "./worker-url.ts";
import { drawCompressed } from "./page-snapshot.ts";

const capacity = 4;
const codecs: Record<string, {extension: string; format: "RGBA_BPTC_Format" | "RGB_ETC2_Format"; blockBytes: number}> = {
    bc7: { extension: "EXT_texture_compression_bptc", format: "RGBA_BPTC_Format", blockBytes: 16 },
    etc2: { extension: "WEBGL_compressed_texture_etc", format: "RGB_ETC2_Format", blockBytes: 8 }
};
function makeTexture(THREE: typeof import("../three"), codec: string, result: EncodedBlocks) {
    const { width, height, bytes } = result;
    if (width !== height || (width !== 256 && width !== 512) || !(bytes instanceof Uint8Array))
        return;
    const levels = [];
    let offset = 0;
    for (let size = width; size >= 1; size = Math.floor(size / 2)) {
        const length = codecs[codec].blockBytes * Math.ceil(size / 4) ** 2;
        levels.push({ width: size, height: size, data: bytes.subarray(offset, offset + length) });
        offset += length;
    }
    if (offset !== bytes.byteLength) return;
    const texture = new THREE.CompressedTexture(levels as unknown as ImageData[], width, height, THREE[codecs[codec].format]);
    textureData(texture).blockBytes = offset;
    textureData(texture).pageCodec = codec;
    texture.flipY = false;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
}
function createCompressedPages(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, preference = "bc7") {
    if (typeof Worker !== "function" || typeof WebAssembly !== "object") return;
    const choices = preference === "auto" ? ["bc7", "etc2"] : [preference];
    const codec = choices.find(
        type => Object.hasOwn(codecs, type) && map.renderer.extensions.has(codecs[type].extension)
    );
    if (!codec) return;
    const pending = new Map<number, { resolve: (value: import("three").CompressedTexture | ImageBitmap | undefined) => void; signal: AbortSignal; abort: () => void; timer: ReturnType<typeof setTimeout> }>();
    let worker: Worker | undefined,
        nextId = 0,
        disabled = false;
    function finish(id: number, value?: ImageBitmap | import("three").CompressedTexture) {
        const job = pending.get(id);
        if (!job) return;
        clearTimeout(job.timer);
        job.signal.removeEventListener("abort", job.abort);
        pending.delete(id);
        job.resolve(value);
    }
    function stop() {
        disabled = true;
        worker?.terminate();
        worker = undefined;
        for (const id of pending.keys()) finish(id);
    }
    function receive({ data }: MessageEvent<EncodeResponse>) {
        const job = pending.get(data?.id);
        if (!job || job.signal.aborted) {
            data?.result?.image?.close();
            if (job) finish(data.id);
            return;
        }
        if (data.error) {
            stop();
            return;
        }
        try {
            const result = data.result;
            finish(data.id, result?.image || (result && makeTexture(THREE, codec!, result)));
        } catch {
            stop();
        }
    }
    return {
        codec,
        capacity,
        prepare(blob: Blob, signal: AbortSignal) {
            // An aborted job retains its worker credit until acknowledged, so a
            // fast pan cannot leave a hidden CPU/decode backlog.
            if (disabled || signal.aborted || (!worker && blob.size <= 8000) || pending.size >= capacity) return;
            if (!worker) {
                try {
                    worker = new Worker(workerUrlModule.earthWorkerUrl("earth-bc7"));
                } catch {
                    stop();
                    return;
                }
                worker.onerror = worker.onmessageerror = stop;
                worker.onmessage = receive;
            }
            return new Promise<import("three").CompressedTexture | ImageBitmap | undefined>(resolve => {
                const id = ++nextId;
                function abort() {
                    resolve(undefined);
                    try {
                        worker?.postMessage({ id, cancel: true } satisfies EncodeRequest);
                    } catch {
                        stop();
                    }
                }
                const timer = setTimeout(stop, 6000);
                pending.set(id, { resolve, signal, abort, timer });
                signal.addEventListener("abort", abort, { once: true });
                try {
                    worker!.postMessage({ id, codec, blob } satisfies EncodeRequest);
                } catch {
                    stop();
                }
            });
        },
        dispose: stop
    };
}
export { createCompressedPages, drawCompressed, makeTexture };
