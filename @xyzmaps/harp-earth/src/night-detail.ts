import type { Sky } from "./render-types";
import { createNightPilot } from "./night-pilot.ts";
// A global Black Marble overview remains available while one overlapping,
// native-resolution window is fetched for a close night view.
function pageFor(latitude: number, longitude: number) {
    const u = (longitude + 180) / 360;
    const col = ((Math.round(u * 16) % 16) + 16) % 16;
    const row = Math.max(1, Math.min(7, Math.round(((90 - latitude) / 180) * 8)));
    return { key: col + "-" + row, x: col / 16, y: 1 - row / 8 };
}
function scalarFormat(THREE: typeof import("../three"), renderer: import("three").WebGLRenderer, texture: import("three").Texture) {
    // The shaders read only red. WebGL 1 expands LUMINANCE to RGB on sampling.
    texture.format = renderer.capabilities.isWebGL2 ? THREE.RedFormat : THREE.LuminanceFormat;
    texture.needsUpdate = true;
}
function createNightDetail(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView | import("@xyzmaps/harp-mapview/orbit").OrbitView, sky: Sky, loader: ReturnType<typeof import("./textures").createTextureLoader>, uniforms: import("./environment").EnvironmentUniforms, status: import("./environment").EnvironmentStatus) {
    type NightPage = {key: string; x: number; y: number; texture: import("three").Texture};
    let displayed: NightPage | undefined,
        next: NightPage | undefined,
        pending: string | undefined,
        cancel: (() => void) | undefined,
        desired: string | undefined,
        eligibleAt = 0,
        retryAt = 0,
        wake: string | number | NodeJS.Timeout | undefined,
        last = 0;
    const pilot = createNightPilot(THREE, map, loader, uniforms, status, scalarFormat);
    const up = new THREE.Vector3();
    function scheduleWake(deadline: number) {
        clearTimeout(wake);
        wake = setTimeout(() => map.update(), Math.max(0, Math.ceil(deadline - performance.now())));
    }
    function update(mode: string, now: number) {
        const target = map.target;
        let page: ReturnType<typeof pageFor> | undefined;
        if (mode === "a" && uniforms.lightsEnabled.value && map.zoomLevel >= 7 && target) {
            const lat = (target.latitude * Math.PI) / 180,
                lon = (target.longitude * Math.PI) / 180;
            up.set(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat));
            if (up.dot(sky.uniforms.sunDirection.value) < 0.18)
                page = pageFor(target.latitude, target.longitude);
        }
        if (desired !== page?.key) {
            desired = page?.key;
            eligibleAt = now + 160;
            retryAt = 0;
            clearTimeout(wake);
            if (page && page.key !== displayed?.key) scheduleWake(eligibleAt);
            if (pending !== desired) {
                cancel?.();
                cancel = undefined;
                pending = undefined;
            }
            if (next && next.key !== desired) {
                next.texture.dispose();
                next = undefined;
            }
        }
        if (
            page &&
            page.key !== displayed?.key &&
            !next &&
            !pending &&
            now >= Math.max(eligibleAt, retryAt)
        ) {
            const key = page.key;
            pending = key;
            status.nightPageRequests++;
            cancel = loader.load(
                "resources/earth/night/" + key + ".webp",
                (texture) => {
                    if (desired !== key) {
                        texture.dispose();
                        return;
                    }
                    pending = undefined;
                    cancel = undefined;
                    scalarFormat(THREE, map.renderer, texture);
                    next = { ...page, texture };
                    map.update();
                },
                undefined,
                () => {
                    pending = undefined;
                    cancel = undefined;
                    if (desired !== key) return;
                    retryAt = performance.now() + 30000;
                    scheduleWake(retryAt);
                },
                { bitmap: true }
            );
        }
        const blend = uniforms.nightDetailFade;
        const step = Math.min(1, Math.max(0, now - last) / 350);
        last = now;
        const zoomFraction = Math.min(1, Math.max(0, map.zoomLevel - 7));
        const resolutionWeight = zoomFraction * zoomFraction * (3 - 2 * zoomFraction);
        const goal = displayed && desired ? resolutionWeight : 0;
        blend.value += Math.sign(goal - blend.value) * Math.min(step, Math.abs(goal - blend.value));
        // Both pages contain the same native pixels in their intersection. Narrow
        // to that region before the swap, then expand without a second sampler.
        const overlap = uniforms.nightOverlap.value;
        const switching = displayed && next && (overlap.z === 0 || (overlap.x === next.x && overlap.y === next.y));
        if (switching && next) {
            overlap.set(next.x, next.y, Math.min(1, overlap.z + step));
        } else {
            overlap.z = Math.max(0, overlap.z - step);
        }
        if (displayed && displayed.key !== desired && (blend.value === 0 || (switching && overlap.z === 1))) {
            overlap.set(displayed.x, displayed.y, blend.value === 0 ? 0 : 1);
            displayed.texture.dispose();
            displayed = undefined;
            uniforms.nightDetailMap.value = null;
        }
        if (!displayed && next) {
            displayed = next;
            next = undefined;
            uniforms.nightDetailMap.value = displayed.texture;
            uniforms.nightCenter.value.set(displayed.x, displayed.y);
            map.update();
        }
        pilot.update(displayed?.texture, page ? target : undefined, now);
        status.nightPage = displayed?.key;
        if (blend.value !== goal || overlap.z > 0 || next) map.update();
    }
    return {
        update,
        dispose() {
            pilot.dispose();
            desired = undefined;
            clearTimeout(wake);
            cancel?.();
            next?.texture.dispose();
            displayed?.texture.dispose();
        }
    };
}
export { pageFor, scalarFormat, createNightDetail };
