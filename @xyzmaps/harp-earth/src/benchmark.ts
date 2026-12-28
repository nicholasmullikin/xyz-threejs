import type { MapView } from "@xyzmaps/harp-mapview";
import type { OrbitView } from "@xyzmaps/harp-mapview/orbit";

// Estimate source bytes, not driver allocation, alignment or generated mipmaps.
export function uploadBytes(name: string, args: unknown[]) {
    const compressed = name.startsWith("compressed");
    const sub = name.includes("Sub");
    const volume = name.endsWith("3D");
    const i = sub ? (volume ? 5 : 4) : 3;
    if (compressed) {
        const index = i + Number(volume) + 3;
        const data = args[index];
        if (typeof data === "number") return data;
        if (!ArrayBuffer.isView(data)) return 0;
        return Number(args[index + 2]) || data.byteLength - Number(args[index + 1] || 0);
    }
    const image = !volume && args.length === (sub ? 7 : 6);
    const formatIndex = image ? i : i + 2 + Number(volume) + Number(!sub);
    const data = args[formatIndex + 2] as { width?: number; height?: number } | undefined;
    if (data == null) return 0; // texImage with null only allocates storage.
    const width = image ? data.width : Number(args[i]);
    const height = image ? data.height : Number(args[i + 1]);
    const pixels = (width || 0) * (height || 0) * (volume ? Number(args[i + 2]) : 1);
    const format = args[formatIndex],
        type = args[formatIndex + 1];
    const channels =
        format === 0x1908 || format === 0x8d99
            ? 4
            : format === 0x1907 || format === 0x8d98
              ? 3
              : format === 0x8227 || format === 0x8228 || format === 0x190a
                ? 2
                : 1;
    const stride =
        type === 0x1401 || type === 0x1400
            ? channels
            : type === 0x140b || type === 0x1402 || type === 0x1403
              ? 2 * channels
              : type === 0x1406 || type === 0x1404 || type === 0x1405
                ? 4 * channels
                : type === 0x8033 || type === 0x8034 || type === 0x8363
                  ? 2
                  : 4;
    return pixels * stride;
}

const round = (n: number) => Math.round(n * 100) / 100;
const mean = (values: number[]) =>
    values.length ? round(values.reduce((a, b) => a + b, 0) / values.length) : null;

export function benchmark(map: MapView | OrbitView, startup: () => boolean) {
    const gl = map.renderer.getContext();
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    const linking = new Map<WebGLProgram, number>();
    const linkTimes: number[] = [];
    const restore: (() => void)[] = [];
    let uploadMs = 0,
        uploads = 0,
        bytes = 0,
        compileMs = 0,
        shaders = 0;
    // Observe calls on this context only. Never force compilation or GPU completion.
    for (const key of [
        "compileShader",
        "linkProgram",
        "deleteProgram",
        "texImage2D",
        "texSubImage2D",
        "texImage3D",
        "texSubImage3D",
        "compressedTexImage2D",
        "compressedTexSubImage2D",
        "compressedTexImage3D",
        "compressedTexSubImage3D"
    ]) {
        const original: unknown = Reflect.get(gl, key);
        if (typeof original !== "function") continue;
        const own = Object.getOwnPropertyDescriptor(gl, key);
        const wrapped = (...args: unknown[]) => {
            const start = performance.now();
            const value: unknown = Reflect.apply(original, gl, args);
            const ms = performance.now() - start;
            if (key === "deleteProgram") {
                linking.delete(args[0] as WebGLProgram);
            } else if (key === "compileShader" || key === "linkProgram") {
                compileMs += ms;
                if (key === "compileShader") shaders++;
                else if (parallel) linking.set(args[0] as WebGLProgram, start);
            } else {
                const size = uploadBytes(key, args);
                if (size > 0) {
                    uploadMs += ms;
                    uploads++;
                    bytes += size;
                }
            }
            return value;
        };
        if (!Reflect.set(gl, key, wrapped)) continue;
        restore.push(() => {
            if (Reflect.get(gl, key) !== wrapped) return;
            if (own) Object.defineProperty(gl, key, own);
            else Reflect.deleteProperty(gl, key);
        });
    }
    const start = performance.now();
    let last = start,
        frames = 0,
        tiles = 0,
        triangles = 0,
        width = 0,
        height = 0;
    const cpu: number[] = [],
        gpu: number[] = [],
        clouds: number[] = [],
        resolve: number[] = [];
    const phases = { startup: [] as number[], moving: [] as number[], stationary: [] as number[] };
    const cloudCpu: number[] = [],
        resolveCpu: number[] = [];
    const previous = map.camera.matrixWorld.clone();
    return {
        scene() {
            const target = map.renderer.getRenderTarget();
            width = target?.width ?? gl.drawingBufferWidth;
            height = target?.height ?? gl.drawingBufferHeight;
        },
        cpu(name: string, ms: number) {
            if (name === "cloudVolume") cloudCpu.push(ms);
            if (name === "cloudResolve") resolveCpu.push(ms);
        },
        gpu(name: string, ms: number) {
            if (name === "frame") gpu.push(ms);
            if (name === "cloudVolume") clouds.push(ms);
            if (name === "cloudResolve") resolve.push(ms);
        },
        frame(ms: number) {
            const now = performance.now();
            // Completion is an upper bound at frame cadence. LINK_STATUS could stall the pipeline.
            if (parallel)
                for (const [program, submitted] of linking) {
                    if (gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
                        linkTimes.push(now - submitted);
                        linking.delete(program);
                    }
                }
            const view = "mapView" in map ? map.mapView : map;
            const moving = view?.cameraIsMoving || !previous.equals(map.camera.matrixWorld);
            previous.copy(map.camera.matrixWorld);
            const phase = startup() ? "startup" : moving ? "moving" : "stationary";
            if (frames) phases[phase].push(now - last);
            last = now;
            frames++;
            cpu.push(ms);
            triangles += map.renderer.info.render.triangles;
            if (view)
                for (const source of view.visibleTileSet.dataSourceTileList)
                    tiles += source.renderedTiles.size;
        },
        dispose() {
            for (const undo of restore) undo();
        },
        result() {
            const elapsed = performance.now() - start;
            const gaps = Object.values(phases)
                .flat()
                .sort((a, b) => a - b);
            const percentile = (fraction: number) =>
                gaps.length ? round(gaps[Math.ceil(fraction * gaps.length) - 1]) : null;
            return {
                renderP50Ms: percentile(0.5),
                renderP90Ms: percentile(0.9),
                renderP95Ms: percentile(0.95),
                renderP99Ms: percentile(0.99),
                renderMaxMs: percentile(1),
                cloudCpuMs: mean(cloudCpu),
                resolveCpuMs: mean(resolveCpu),
                frames,
                renderFps: round((1000 * frames) / Math.max(1, elapsed)),
                cpuMs: mean(cpu),
                gpuMs: mean(gpu),
                gpuSamples: gpu.length,
                cloudGpuMs: mean(clouds),
                resolveGpuMs: mean(resolve),
                startupMs: mean(phases.startup),
                movingMs: mean(phases.moving),
                stationaryMs: mean(phases.stationary),
                uploadMs: round(uploadMs),
                uploads,
                uploadBytes: bytes,
                shaderMs: round(compileMs),
                linkReadyMs: mean(linkTimes),
                shaders,
                tiles: frames ? Math.round(tiles / frames) : null,
                triangles: frames ? Math.round(triangles / frames) : null,
                width: width || null,
                height: height || null
            };
        }
    };
}
