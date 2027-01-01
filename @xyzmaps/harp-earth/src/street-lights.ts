import { lampCoverage } from "./lamp-coverage.ts";
import { cityView } from "./night-view.ts";
import type { Sky, Environment } from "./render-types";
import * as streetLightMeshModule from "./street-light-mesh.ts";
import * as facadeSpillModule from "./facade-spill.ts";
const ZOOM = 13,
    GRID = 2 ** ZOOM;
function nearest(points: ReadonlyMap<number, Uint16Array>, mx: number, my: number, metres: number, limit: number, view: { x: number; y: number; sin: number; cos: number; height: number; focus: number; px: number; py: number; }) {
    const list = [];
    for (const [id, record] of points) {
        const x = id % GRID,
            y = Math.floor(id / GRID);
        for (let i = 0; i < record.length; i += 2) {
            const u = (x + (record[i] + 0.5) / 65536) / GRID,
                v = (y + (record[i + 1] + 0.5) / 65536) / GRID;
            const dx = u - mx - Math.round(u - mx),
                dy = v - my;
            const r2 = (dx * dx + dy * dy) * metres * metres;
            if (r2 >= 1770 ** 2) continue;
            let rank = r2;
            if (view) {
                const forward = metres * (dx * view.x + dy * view.y);
                const side = metres * (dx * view.y - dy * view.x);
                const depth = forward * view.sin + view.height * view.cos;
                const vertical = forward * view.cos - view.height * view.sin;
                // Penalize distance outside the flat-ground frustum without clipping hillside lights.
                const outside = Math.max(
                    0,
                    Math.abs(side) * view.px - depth,
                    Math.abs(vertical) * view.py - depth
                );
                rank = (forward - view.focus) ** 2 + side * side + 384 * outside * outside;
            }
            list.push({ mx: u, my: v, r2, rank, record, index: i, id, weight: 1 });
        }
    }
    if (list.length >= limit) {
        list.sort((a, b) => a.rank - b.rank);
        list.length = limit;
    }
    return list;
}
function streetLights(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView, sky: Sky, env: Environment, height: ReturnType<typeof import("./elevation").createElevation>["terrainHeight"], small: boolean, cityDetail: boolean) {
    const instanced =
        map.renderer.capabilities.isWebGL2 || map.renderer.extensions.has("ANGLE_instanced_arrays");
    const spill = cityDetail && !small && map.renderer.capabilities.isWebGL2 && map.renderer.capabilities.maxTextures >= 16
        ? facadeSpillModule.facadeSpill(THREE) : undefined;
    const coverage = spill && env.uniforms.nightRadiance?.value === 1 ? lampCoverage(THREE) : undefined;
    let loadedAt: number | undefined;
    const capacity = small ? 380 : 850;
    const stats = {
        enabled: false,
        supported: instanced,
        fixtures: 0,
        records: 0,
        bytes: 0,
        failures: 0
    };
    const uniforms = { fade: { value: 0 }, viewportHeight: { value: 1 } };
    const records = new Map<number, Uint16Array>(),
        up = new THREE.Vector3(),
        size = new THREE.Vector2();
    let API: typeof import("./street-light-catalog") | undefined,
        pending: Promise<void> | undefined,
        read: ReturnType<typeof import("./street-light-catalog").mappedLamps> | undefined,
        mesh: ReturnType<typeof streetLightMeshModule.streetLightMesh> | undefined,
        timer: ReturnType<typeof setTimeout> | undefined,
        drawTimer: string | number | NodeJS.Timeout | undefined,
        abort: AbortController | undefined,
        lastPlan = "",
        lastDraw = "",
        revision = 0,
        disposed = false,
        retry = 0;
    function releaseRecords() {
        read = undefined;
        records.clear();
        stats.records = stats.bytes = 0;
    }
    function stop(zoomedOut = false) {
        clearTimeout(timer);
        clearTimeout(drawTimer);
        drawTimer = undefined;
        timer = undefined;
        abort?.abort();
        abort = undefined;
        // A quick zoom reversal can reuse the last neighborhood. A new plan
        // cancels this timer and drops records outside its own footprint.
        if (zoomedOut && !small && records.size) timer = setTimeout(releaseRecords, 3000);
        else releaseRecords();
        coverage?.clear();
        loadedAt = undefined;
        spill?.clear();
        mesh?.dispose();
        mesh = undefined;
        lastDraw = lastPlan = "";
        stats.fixtures = 0;
        retry = 0;
    }
    function retryLater() {
        if (!stats.enabled || disposed) return;
        abort?.abort();
        // PMTiles caches rejected header promises. Retry with a fresh reader.
        read = undefined;
        stats.failures++;
        retry = performance.now() + 30000;
        lastPlan = "";
        timer = setTimeout(() => map.update(), 30010);
    }
    function plan(keys: number[], key: string) {
        clearTimeout(timer);
        abort?.abort();
        const task = new AbortController();
        abort = task;
        lastPlan = key;
        const needed = new Set(keys);
        for (const id of records.keys()) if (!needed.has(id)) records.delete(id);
        timer = setTimeout(async () => {
            try {
                read ??= API!.mappedLamps();
                const missing = keys.filter((id) => !records.has(id));
                let i = 0;
                await Promise.all(
                    Array.from({ length: Math.min(2, missing.length) }, async () => {
                        while (i < missing.length && !task.signal.aborted) {
                            const id = missing[i++],
                                data = await read!(id % GRID, Math.floor(id / GRID), task.signal);
                            if (task.signal.aborted) return;
                            records.set(id, data);
                            revision++;
                            map.update();
                        }
                    })
                );
            } catch {
                if (!task.signal.aborted) retryLater();
            }
        }, 180);
    }
    let nextGroundRefresh = 0;
    function update(mode: string, streetMask: ReturnType<typeof import("./roads").createRoads>["streetMask"] | undefined, roadRevision: number) {
        if (!stats.enabled) return;
        const pos = map.camera.position;
        const day = up.copy(pos).normalize().dot(sky.uniforms.sunDirection.value);
        const night = mode === "a" && !document.hidden && env.uniforms.lightsEnabled.value > 0 && day <= 0.025;
        const city = night ? cityView(map) : undefined;
        const depth = city?.depth ?? map.targetDistance;
        if (!night || depth > 4100) {
            if (lastPlan || mesh || retry || (!night && records.size)) stop(night);
            return;
        }
        if (!API) {
            if (!pending && performance.now() >= retry)
                pending = import(
                    /* webpackChunkName:"earth-street-lights" */ "./street-light-catalog.ts"
                )
                    .then(m => {
                        API = m;
                        if (!disposed) map.update();
                    })
                    .catch(retryLater)
                    .finally(() => {
                        pending = undefined;
                    });
            return;
        }
        const geo = map.projection.unprojectPoint(pos),
            lat = (geo.latitude * Math.PI) / 180;
        if (Math.abs(geo.latitude) > 85) {
            if (lastPlan || mesh) stop();
            return;
        }
        const meters = 40075016.68558 * Math.cos(lat),
            mx = (geo.longitude + 180) / 360,
            my = (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2;
        const x = Math.floor(mx * GRID),
            y = Math.floor(my * GRID);
        // Fetch only records intersecting the local light radius, including across ±180°.
        const half = 1770 / meters,
            keys = [];
        const radius = Math.min(2, Math.ceil(half * GRID));
        for (let ty = Math.max(0, y - radius); ty <= Math.min(GRID - 1, y + radius); ty++)
            for (let tx = x - radius; tx <= x + radius; tx++) {
                if (
                    tx + 1 < (mx - half) * GRID ||
                    tx > (mx + half) * GRID ||
                    ty + 1 < (my - half) * GRID ||
                    ty > (my + half) * GRID
                )
                    continue;
                keys.push(ty * GRID + (((tx % GRID) + GRID) % GRID));
            }
        const key = keys.join(",");
        if (key !== lastPlan && performance.now() >= retry) plan(keys, key);
        uniforms.fade.value =
            (1 - THREE.MathUtils.smoothstep(day, -0.15, 0.025)) *
            (1 - THREE.MathUtils.smoothstep(depth, 2600, 4100));
        uniforms.viewportHeight.value = map.renderer.getDrawingBufferSize(size).y;
        const ground = keys.map(id =>
            height.revisionForTile(id % GRID, Math.floor(id / GRID), ZOOM)
        );
        const matrix = map.camera.projectionMatrix.elements;
        const draw = [
            revision,
            spill && streetMask && roadRevision,
            Math.floor(mx * GRID * 48),
            Math.floor(my * GRID * 48),
            Math.round(map.heading / 4),
            Math.round(map.tilt / 2),
            Math.round(depth / 50),
            matrix[0],
            matrix[5],
            ground
        ].join("/");
        if (coverage) {
            if (stats.fixtures && loadedAt === undefined) loadedAt = performance.now();
            const blend = loadedAt === undefined ? 0 : THREE.MathUtils.smoothstep(performance.now()-loadedAt, 0, 450);
            if (stats.fixtures && blend < 1) map.update();
            uniforms.fade.value *= blend;
            coverage.update(mx, my, meters, up, uniforms.fade.value);
        }
        const spillFade = uniforms.fade.value * (1 - THREE.MathUtils.smoothstep(depth, 1250, 1800));
        spill?.update(mx, my, meters, up, spillFade);
        if (lastDraw === draw) return;
        if (performance.now() < nextGroundRefresh) {
            if (!drawTimer)
                drawTimer = setTimeout(
                    () => {
                        drawTimer = undefined;
                        if (!disposed) map.update();
                    },
                    nextGroundRefresh - performance.now() + 1
                );
            return;
        }
        nextGroundRefresh = performance.now() + 220;
        const heading = THREE.MathUtils.degToRad(map.heading);
        const angle = THREE.MathUtils.degToRad(map.tilt);
        const selected = nearest(records, mx, my, meters, capacity, {
            x: Math.sin(heading),
            y: -Math.cos(heading),
            sin: Math.sin(angle),
            cos: Math.cos(angle),
            height: map.targetDistance * Math.cos(angle),
            focus: Math.min(1000, depth) * Math.sin(angle),
            px: matrix[0],
            py: matrix[5]
        });
        if (coverage) {
            // Ease out both at the spatial limit and where the draw budget cuts off a dense street.
            const cutoff = selected.length === capacity ? selected[selected.length-1].rank : Infinity;
            for (const point of selected) {
                point.weight = 1 - THREE.MathUtils.smoothstep(point.r2, 1420**2, 1770**2);
                if (cutoff > 0 && Number.isFinite(cutoff))
                    point.weight *= 1 - THREE.MathUtils.smoothstep(point.rank / cutoff, .55, 1);
            }
            if (!selected.length) loadedAt = undefined;
            coverage.fill(selected, mx, my, meters);
            coverage.update(mx, my, meters, up, uniforms.fade.value);
            if (selected.length && !stats.fixtures) map.update();
        }
        if (spill && (selected.length || streetMask) && depth < 1850) {
            const focus = city ? map.projection.unprojectPoint(
                pos.clone().lerp(map.worldTarget, Math.min(1000, depth) / map.targetDistance)
            ) : map.target;
            spill.fill(selected, focus, meters, streetMask);
            spill.update(mx, my, meters, up, spillFade);
        } else spill?.clear();
        if (selected.length || mesh) {
            mesh ??= streetLightMeshModule.streetLightMesh(
                THREE,
                map,
                height,
                capacity,
                uniforms, !!coverage
            );
            mesh.update(
                selected,
                { latitude: geo.latitude, longitude: geo.longitude, altitude: 0 },
                new Map<number, number | string>(keys.map((id, i) => [id, ground[i]]))
            );
        }
        stats.fixtures = selected.length;
        stats.records = records.size;
        stats.bytes = 0;
        for (const data of records.values()) stats.bytes += data.byteLength;
        lastDraw = draw;
    }
    function visibility() {
        if (document.hidden) stop();
        else if (stats.enabled) map.update();
    }
    function setEnabled(value: boolean) {
        stats.enabled = !!value && instanced;
        document.removeEventListener("visibilitychange", visibility);
        if (stats.enabled) document.addEventListener("visibilitychange", visibility);
        else stop();
        if (!disposed) map.update();
    }
    return {
        stats,
        spill: spill?.uniforms,
        coverage: coverage?.uniforms,
        update,
        setEnabled,
        dispose() {
            disposed = true;
            setEnabled(false);
        }
    };
}
export { nearest, streetLights };
