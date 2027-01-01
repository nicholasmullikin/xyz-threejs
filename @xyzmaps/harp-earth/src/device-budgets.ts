import type { WebGLRenderer } from "three";

interface DeviceHints {
    deviceMemory?: number;
    hardwareConcurrency?: number;
    connection?: { saveData?: boolean; effectiveType?: string };
}

export function constrainedMobile(
    device: DeviceHints | undefined = globalThis.navigator,
    coarse = globalThis.matchMedia?.("(pointer: coarse)").matches
) {
    const memory = device?.deviceMemory ?? 0;
    return !!coarse && memory > 0 && memory <= 2;
}

export function earthPixelRatio(nativeRatio: number, constrained = constrainedMobile()) {
    return constrained ? Math.min(1, nativeRatio) : nativeRatio;
}

// Browser-reported memory is coarse (GiB) and optional. The values below bound
// evictable caches. Visible terrain, render targets and driver allocations are
// accounted separately and can temporarily exceed these budgets.
function deviceBudgets(device?: DeviceHints) {
    const memory = device?.deviceMemory ?? 0;
    if (memory > 0 && memory <= 2) {
        return { terrainMiB: 80, visibleTiles: 65, rasterMiB: 32 };
    }
    if (memory > 0 && memory <= 4) {
        return { terrainMiB: 120, visibleTiles: 85, rasterMiB: 48 };
    }
    return { terrainMiB: 200, visibleTiles: 100, rasterMiB: 96 };
}
function softwareRasterizer(gl: WebGLRenderingContext | WebGL2RenderingContext) {
    if (gl.isContextLost()) return false;
    const surface = /swiftshader|llvmpipe|softpipe|lavapipe|software rasterizer|microsoft basic render driver/i;
    if (surface.test(String(gl.getParameter(gl.RENDERER)))) return true;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return !!debug && surface.test(String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)));
}
export function groundDefaults(
    device: DeviceHints | undefined,
    renderer: WebGLRenderer,
    coarse = globalThis.matchMedia?.("(pointer: coarse)").matches
) {
    const { isWebGL2, maxTextures } = renderer.capabilities;
    const link = device?.connection;
    const conserve = link?.saveData || maxTextures < 16 || softwareRasterizer(renderer.getContext());
    const detailed = !conserve && isWebGL2 && !coarse && deviceBudgets(device).rasterMiB > 48;
    return {
        reflection: conserve ? "shared" : detailed ? "coastal" : "waves",
        lamps: detailed && (!link?.effectiveType || link.effectiveType === "4g")
    };
}
function compressLocalImagery(device: DeviceHints | undefined, renderer: WebGLRenderer) {
    const link = device?.connection;
    return (device?.hardwareConcurrency ?? 0) >= 4 && !link?.saveData &&
        (!link?.effectiveType || link.effectiveType === "4g") &&
        !softwareRasterizer(renderer.getContext());
}
function softwarePixelRatio(width: number, height: number, nativeRatio: number) {
    return Math.min(nativeRatio, Math.sqrt(150000 / Math.max(1, width * height)));
}
export { deviceBudgets, compressLocalImagery, softwareRasterizer, softwarePixelRatio };
