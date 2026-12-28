interface TimerExtension {
    GPU_DISJOINT_EXT: number;
    TIME_ELAPSED_EXT: number;
    QUERY_RESULT_AVAILABLE_EXT: number;
    QUERY_RESULT_EXT: number;
    createQueryEXT(): WebGLQuery | null;
    beginQueryEXT(target: number, query: WebGLQuery): void;
    endQueryEXT(target: number): void;
    getQueryObjectEXT(query: WebGLQuery, param: number): number;
    deleteQueryEXT(query: WebGLQuery): void;
}
interface TimerAPI {
    create(): WebGLQuery | null;
    begin(query: WebGLQuery): void;
    end(): void;
    available(query: WebGLQuery): boolean;
    result(query: WebGLQuery): number;
    remove(query: WebGLQuery): void;
    disjoint(): boolean;
}
import type { MapViewEventNames } from "@xyzmaps/harp-mapview";
import { benchmark } from "./benchmark.ts";
import { constrainedMobile } from "./device-budgets.ts";
import * as frameCadenceModule from "./frame-cadence.ts";
/* Bounded, asynchronous timing. No synchronous GPU readback or polling loop. */
function createProfiler(map: import("@xyzmaps/harp-mapview").MapView | import("@xyzmaps/harp-mapview/orbit").OrbitView) {
    const renderer = map.renderer,
        gl = renderer.getContext();
    const cpu: Record<string, number[]> = {},
        gpu: Record<string, number[]> = {},
        completed = new Map<number, number>();
    let pending: {query: WebGLQuery; name: string; frame: number}[] = [],
        api: TimerAPI | undefined,
        disposed = false,
        frame = 0,
        gpuSample = 0,
        started = 0,
        depth = 0;
    let session: ReturnType<typeof benchmark> | undefined;
    let firstFrame = 0;
    function initialize() {
        const ext = gl.getExtension(
            renderer.capabilities.isWebGL2
                ? "EXT_disjoint_timer_query_webgl2"
                : "EXT_disjoint_timer_query"
        ) as TimerExtension | null;
        api = !ext
            ? undefined
            : renderer.capabilities.isWebGL2 && "createQuery" in gl
              ? {
                    create: () => gl.createQuery(),
                    begin: (q: WebGLQuery) => gl.beginQuery(ext.TIME_ELAPSED_EXT, q),
                    end: () => gl.endQuery(ext.TIME_ELAPSED_EXT),
                    available: (q: WebGLQuery) => !!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE),
                    result: (q: WebGLQuery) => Number(gl.getQueryParameter(q, gl.QUERY_RESULT)),
                    remove: (q: WebGLQuery) => gl.deleteQuery(q),
                    disjoint: () => !!gl.getParameter(ext.GPU_DISJOINT_EXT)
                }
              : {
                    create: () => ext.createQueryEXT(),
                    begin: (q: WebGLQuery) => ext.beginQueryEXT(ext.TIME_ELAPSED_EXT, q),
                    end: () => ext.endQueryEXT(ext.TIME_ELAPSED_EXT),
                    available: (q: WebGLQuery) => !!ext.getQueryObjectEXT(q, ext.QUERY_RESULT_AVAILABLE_EXT),
                    result: (q: WebGLQuery) => ext.getQueryObjectEXT(q, ext.QUERY_RESULT_EXT),
                    remove: (q: WebGLQuery) => ext.deleteQueryEXT(q),
                    disjoint: () => !!gl.getParameter(ext.GPU_DISJOINT_EXT)
                };
    }
    const record = (target: Record<string, number[]>, name: string, ms: number) => {
        if (!Number.isFinite(ms) || ms < 0) return;
        const values = (target[name] ||= []);
        values.push(ms);
        if (values.length > 60) values.shift();
    };
    function poll() {
        if (!api || gl.isContextLost()) return;
        if (api.disjoint()) {
            for (const item of pending) api.remove(item.query);
            pending = [];
            completed.clear();
            for (const name of Object.keys(gpu)) delete gpu[name];
            return;
        }
        const timer = api;
        pending = pending.filter(item => {
            if (!timer.available(item.query)) return true;
            const ms = timer.result(item.query) / 1e6;
            record(gpu, item.name, ms);
            if (item.frame >= firstFrame) session?.gpu(item.name, ms);
            completed.set(item.frame, (completed.get(item.frame) || 0) + ms);
            timer.remove(item.query);
            return false;
        });
        for (const [id, total] of completed) {
            if (pending.some(item => item.frame === id)) continue;
            record(gpu, "frame", total);
            if (id >= firstFrame) session?.gpu("frame", total);
            gpuSample++;
            completed.delete(id);
        }
    }
    const original = renderer.render;
    function render(scene: import("three").Object3D, camera: import("three").Camera) {
        if (session && scene === map.scene) session.scene();
        if (disposed || depth || (!session && frame % 6 !== 0)) return original.call(renderer, scene, camera);
        const pass: unknown = scene.userData.earthPass;
        const name = typeof pass === "string" && pass ? pass : "scene";
        const query =
            api && frame % 6 === 0 && pending.length < 24 && !gl.isContextLost()
                ? api.create()
                : undefined;
        const start = performance.now();
        depth++;
        if (query) api!.begin(query);
        try {
            return original.call(renderer, scene, camera);
        } finally {
            if (query) {
                api!.end();
                pending.push({ query, name, frame });
            }
            depth--;
            const ms = performance.now() - start;
            if (frame % 6 === 0) record(cpu, name, ms);
            session?.cpu(name, ms);
        }
    }
    const begin = () => {
        poll();
        frame++;
        started = performance.now();
    };
    const end = () => {
        if (!session && frame % 6 !== 0) return;
        const ms = performance.now() - started;
        if (frame % 6 === 0) record(cpu, "frame", ms);
        session?.frame(ms);
    };
    const lost = () => {
        pending = [];
        api = undefined;
        completed.clear();
        for (const name of Object.keys(gpu)) delete gpu[name];
    };
    initialize();
    renderer.render = render;
    map.addEventListener("render" as MapViewEventNames, begin);
    map.addEventListener("didrender" as MapViewEventNames, end);
    map.canvas.addEventListener("webglcontextlost", lost);
    map.canvas.addEventListener("webglcontextrestored", initialize);
    function summary(target: Record<string, number[]>) {
        return Object.fromEntries(
            Object.entries(target).map(([name, values]) => {
                const ordered = [...values].sort((a, b) => a - b);
                return [
                    name,
                    {
                        samples: values.length,
                        mean: values.reduce((a, b) => a + b, 0) / values.length,
                        median: ordered[Math.floor(ordered.length / 2)],
                        p95: ordered[Math.floor(ordered.length * 0.95)]
                    }
                ];
            })
        );
    }
    return {
        startBenchmark(startup: () => boolean) {
            if (disposed || session) return;
            const current = session = benchmark(map, startup);
            firstFrame = frame + 1;
            return () => {
                if (session !== current) return;
                session = undefined;
                current.dispose();
                return current.result();
            };
        },
        snapshot: () => ({
            gpuSupported: !!api,
            pending: pending.length,
            cpu: summary(cpu),
            gpu: summary(gpu)
        }),
        reset() {
            if (api && !gl.isContextLost()) for (const item of pending) api.remove(item.query);
            pending = [];
            completed.clear();
            for (const target of [cpu, gpu])
                for (const name of Object.keys(target)) delete target[name];
        },
        get gpuSupported() {
            return !!api;
        },
        get gpuSample() {
            return gpuSample;
        },
        get gpuOverloaded() {
            const times = gpu.frame;
            return times?.length >= 3 && times.slice(-3).every((ms: number) => ms > 60);
        },
        gpuFrameMs() {
            const values = gpu.frame;
            return values?.length >= 4 ? values[values.length - 1] : undefined;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            session?.dispose();
            session = undefined;
            if (renderer.render === render) renderer.render = original;
            map.removeEventListener("render" as MapViewEventNames, begin);
            map.removeEventListener("didrender" as MapViewEventNames, end);
            map.canvas.removeEventListener("webglcontextlost", lost);
            map.canvas.removeEventListener("webglcontextrestored", initialize);
            if (api && !gl.isContextLost()) for (const item of pending) api.remove(item.query);
            pending = [];
            completed.clear();
        }
    };
}
const levels = [
    { pixels: 1200000, idleFps: 6, activeFps: 30, cloudPixels: 130000, cloudSteps: 24 },
    { pixels: 900000, idleFps: 4, activeFps: 24, cloudPixels: 80000, cloudSteps: 20 },
    { pixels: 700000, idleFps: 3, activeFps: 15, cloudPixels: 50000, cloudSteps: 16 }
];
function createQualityController() {
    let level = 0,
        started: number | undefined,
        changed = -Infinity,
        lastSample: number | undefined,
        cpuLoad = 0,
        slowCpu = 0,
        slowGpu = 0,
        fast = 0;
    return {
        get current() {
            return levels[level];
        },
        get level() {
            return level;
        },
        observe({ now, cpuMs, gpuMs, gpuSample, ready, active }: {now: number; cpuMs: number; gpuMs: number | undefined; gpuSample?: number; ready: boolean; active: boolean}) {
            if (!ready) {
                started = undefined;
                return false;
            }
            if (started === undefined) started = now;
            // Exclude initial uploads and shader compilation; require sustained pressure.
            if (now - started! < 3000) return false;
            cpuLoad = cpuLoad ? cpuLoad * 0.85 + cpuMs / 14 * 0.15 : cpuMs / 14;
            slowCpu = cpuLoad > 1 ? slowCpu + 1 : 0;
            // A GPU query covers every sixth draw and can stay pending for several more.
            const gpuLoad = gpuMs === undefined ? 0 : gpuMs / (active ? 20 : 8);
            if (gpuLoad <= 1) slowGpu = 0;
            else if (gpuSample === undefined || gpuSample !== lastSample) slowGpu++;
            lastSample = gpuSample;
            fast = Math.max(cpuLoad, gpuLoad) < 0.45 ? fast + 1 : 0;
            let next = level;
            if ((slowCpu >= 8 || slowGpu >= 3) && now - changed > 5000)
                next = Math.min(level + 1, levels.length - 1);
            if (fast >= 90 && now - changed > 30000) next = Math.max(level - 1, 0);
            if (next === level) return false;
            level = next;
            changed = now;
            slowCpu = slowGpu = fast = 0;
            return true;
        },
        suspend() {
            started = undefined;
            slowCpu = slowGpu = fast = 0;
            cpuLoad = 0;
        }
    };
}
// Adjust only the scene render target while navigating. The native canvas,
// terrain LOD and CSS controls retain their settled resolution. Count distinct
// asynchronous GPU samples, so a single slow frame cannot cause a downgrade.
function createNavigationQuality(map: import("@xyzmaps/harp-mapview").MapView, profiler: ReturnType<typeof createProfiler>) {
    const scales = [1, 0.8, 0.65, 0.5];
    // On slow phones a gesture can finish before the first timing window fills.
    const initialLevel = constrainedMobile() ? scales.length - 1 : 0;
    let level = initialLevel,
        lastSample = -1,
        lastTiming = -Infinity,
        lastChange = -Infinity,
        slow = 0,
        fast = 0,
        previousMovement = -Infinity;
    const cadence = frameCadenceModule.createFrameCadence();
    let raf: number | undefined, previousTick: number | undefined, lastFrame: number | undefined;
    function stopCadence() {
        if (raf !== undefined) cancelAnimationFrame(raf);
        raf = previousTick = lastFrame = undefined;
        level = cadence.reset(level);
    }
    function tick(now: number) {
        raf = undefined;
        if (!map.cameraIsMoving || document.hidden) {
            stopCadence();
            return;
        }
        // A user pausing between input events is not a slow renderer.
        if (previousTick !== undefined && lastFrame !== map.frameNumber)
            level = cadence.observe(now, now - previousTick, level, scales.length - 1);
        previousTick = now;
        lastFrame = map.frameNumber;
        raf = requestAnimationFrame(tick);
    }
    function observe(now: number) {
        if (!map.cameraIsMoving || document.hidden) {
            if (raf !== undefined) stopCadence();
            if (map.dynamicPixelRatio !== undefined) map.dynamicPixelRatio = undefined;
            slow = fast = 0;
            return;
        }
        if (now - previousMovement > 15000) level = initialLevel;
        previousMovement = now;
        const ms = profiler.gpuFrameMs();
        // A supported timer can stop delivering results or repeatedly report disjoint.
        if (ms === undefined || (profiler.gpuSample === lastSample && now - lastTiming > 1500)) {
            slow = fast = 0;
            if (raf === undefined) raf = requestAnimationFrame(tick);
        } else if (profiler.gpuSample !== lastSample) {
            if (raf !== undefined) stopCadence();
            lastTiming = now;
            lastSample = profiler.gpuSample;
            slow = ms > 21 ? slow + 1 : 0;
            fast = ms < 9 ? fast + 1 : 0;
            let next = level;
            // Three slow timings can span seconds on a low-power GPU. Include
            // completed draws from immediately before the gesture.
            if (now - lastChange > 650) {
                if (profiler.gpuOverloaded) next = Math.min(scales.length - 1, level + 2);
                else if (slow >= 3) next = Math.min(scales.length - 1, level + 1);
            }
            if (fast >= 12 && now - lastChange > 2500) next = Math.max(0, level - 1);
            if (next !== level) {
                level = next;
                lastChange = now;
                slow = fast = 0;
            }
        }
        const ratio = level
            ? Math.min(map.pixelRatio, Math.max(0.5, map.pixelRatio * scales[level]))
            : undefined;
        if (ratio !== map.dynamicPixelRatio) map.dynamicPixelRatio = ratio;
    }
    return { observe, dispose: stopCadence };
}
export { createProfiler, createQualityController, createNavigationQuality };
