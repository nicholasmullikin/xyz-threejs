import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";
import * as THREE from "@xyzmaps/harp-earth/three";
import type { EarthRuntime } from "@xyzmaps/harp-earth";
import type { MapView } from "@xyzmaps/harp-mapview";
import { OrbitView } from "@xyzmaps/harp-mapview/orbit";
import { attachBackdrop } from "./demo-backdrop";
import {
    beginOrbit, cameraPose, createOrbitView, earthPixelRatio, softwarePixelRatio, softwareRasterizer
} from "@xyzmaps/harp-earth/orbit";
import { benchmarkPose } from "./benchmark-flight";
import { openingFlight } from "./opening-flight";

export async function main() {
    const params = new URLSearchParams(location.search);
    const pose = cameraPose(params.get("view"));
    const backdrop = parent !== window && params.get("backdrop") === "1";
    const canvas = document.getElementById("mapCanvas") as HTMLCanvasElement;
    const navigation = () => import(/* webpackChunkName: "earth-map" */ "./navigation");
    const initial = pose ? await navigation() : undefined;
    let active: (MapView & { earth?: EarthRuntime }) | undefined = initial?.createEarthMap(canvas, backdrop);
    const map = active ?? createOrbitView(canvas);
    if (backdrop) {
        const style = document.createElement("style");
        style.textContent = "body > :not(#mapCanvas):not(#earth-start){display:none!important}";
        document.head.appendChild(style);
    }
    const sun = params.get("sun");
    const fixedSun = sun !== null && Number.isFinite(Number(sun)) && Number(sun) >= 0 && Number(sun) <= 24;
    let flight = pose ? undefined : openingFlight(map, fixedSun);
    if (pose) map.lookAt(pose);
    const token = params.get("mapbox_token") || "";
    const closeOpening = pose && pose.distance < 2200;
    if (closeOpening) map.canvas.style.opacity = "0";
    const orbit = !pose ? beginOrbit(map, token, backdrop) : undefined;
    const setSunHour = (hour: number) => (active?.earth ?? orbit)?.setSunHour(hour);
    if (flight) setSunHour(fixedSun ? Number(sun) : flight.initialHour);
    const controls = active && initial?.navigation(active);
    let setControls: ReturnType<typeof attachBackdrop> | undefined;
    const load = async () => {
        const module = initial ?? await navigation();
        if (map.disposed) return;
        if (map instanceof OrbitView) {
            active = module.createEarthMap(canvas, backdrop, map);
            const navigationControls = module.navigation(active);
            flight?.enableInput();
            setControls?.(navigationControls);
        }
        const { addDetail } = await module.detail();
        if (active && !map.disposed) await addDetail(active, params, token, orbit, backdrop);
    };
    let software = softwareRasterizer(map.renderer.getContext());
    let pixels = 1100000;
    const resize = () => {
        map.pixelRatio = software
            ? softwarePixelRatio(innerWidth, innerHeight, devicePixelRatio)
            : earthPixelRatio(devicePixelRatio);
        if (backdrop) map.pixelRatio = Math.min(map.pixelRatio, 1, Math.sqrt(pixels / (innerWidth * innerHeight)));
        map.resize(innerWidth, innerHeight);
    };
    // Chromium can restore a failed hardware context with SwiftShader.
    const rendererRestored = () => {
        software = softwareRasterizer(map.renderer.getContext());
        resize();
    };
    map.canvas.addEventListener("webglcontextrestored", rendererRestored);
    addEventListener("resize", resize);
    resize();
    const pagehide = (event: PageTransitionEvent) => {
        if (!event.persisted) map.dispose();
    };
    const pageshow = () => map.update();
    addEventListener("pagehide", pagehide);
    addEventListener("pageshow", pageshow);
    map.addEventListener(MapViewEventNames.Dispose, () => {
        removeEventListener("resize", resize);
        map.canvas.removeEventListener("webglcontextrestored", rendererRestored);
        removeEventListener("pagehide", pagehide);
        removeEventListener("pageshow", pageshow);
        flight?.stop();
    });
    const deferred = backdrop && !!orbit;
    const detail = deferred ? undefined : load().catch(error => {
        map.dispose();
        throw error;
    });
    // Shared camera links need the real terrain before the first reveal.
    if (pose) {
        await detail;
        if (map.disposed) return;
        map.lookAt(pose);
        if (closeOpening) require("./opening-ground.ts").revealGround(map, active!.getDataSourceByName("terrain"), pose);
    }
    // Same-origin hosts can explicitly request a single measurement window.
    const engine = () => active?.earth ?? orbit;
    let firstGlobeMs: number | null = null, texturedMs: number | null = null;
    const milestones = () => {
        if (canvas.style.opacity === "0") return;
        firstGlobeMs ??= Math.round(performance.now());
        if (flight?.playing || !engine()?.textured) return;
        texturedMs = Math.round(performance.now());
        map.removeEventListener(MapViewEventNames.AfterRender, milestones);
    };
    map.addEventListener(MapViewEventNames.AfterRender, milestones);
    const startBenchmark = (event: Event) => {
        const accept: unknown = (event as CustomEvent<unknown>).detail;
        if (typeof accept !== "function") return;
        const guided = event.type === "earth-benchmark-flight";
        const view = active;
        if (guided && (backdrop || !view?.earth || flight?.playing || canvas.style.opacity === "0")) return;
        const finish = engine()?.performance.startBenchmark(() => !!flight?.playing || firstGlobeMs === null);
        if (!finish) return;
        const saved = guided && view && {
            target: view.target.clone(), distance: view.targetDistance, heading: view.heading, tilt: view.tilt
        };
        accept(() => {
            const result = finish();
            if (saved && view && !view.disposed) view.lookAt(saved);
            if (!result) return;
            const opening = performance.getEntriesByName("earth-opening-sphere")[0];
            return { ...result, firstGlobeMs: opening ? Math.round(opening.startTime) : firstGlobeMs, texturedMs };
        }, saved ? (ms: number) => view?.lookAt(benchmarkPose(ms)) : undefined);
    };
    for (const type of ["earth-benchmark", "earth-benchmark-flight"]) {
        window.addEventListener(type, startBenchmark);
        map.addEventListener(MapViewEventNames.Dispose, () => window.removeEventListener(type, startBenchmark));
    }
    window.frameElement?.dispatchEvent(new Event("earth-benchmark-ready"));
    if (!backdrop) flight?.play(setSunHour);
    if (backdrop) {
        setControls = attachBackdrop(map, controls, () => flight?.stop(), () => {
            if (pose) map.lookAt(pose);
            else {
                flight = openingFlight(map, fixedSun);
                if (active) flight.enableInput();
                if (!fixedSun) setSunHour(flight.initialHour);
            }
        }, (delta: number) => flight?.advance(delta, setSunHour), (active?.earth ?? orbit)!.performance,
        (budget: number) => {
            pixels = Math.min(1100000, budget);
            resize();
        }, deferred ? load : undefined);
    }
    const surface = document.getElementById("earth-start");
    if (surface) {
        const reveal = () => {
            if (map.canvas.style.opacity === "0") return;
            surface.remove();
            map.removeEventListener(MapViewEventNames.AfterRender, reveal);
        };
        map.addEventListener(MapViewEventNames.AfterRender, reveal);
        map.update();
    }
    if (!backdrop && orbit) {
        const draw = () => {
            if (active || map.disposed) return;
            map.renderSync();
            requestAnimationFrame(draw);
        };
        draw();
    }
    if (detail) await detail;
    if (map.disposed) return;
    window.dispatchEvent(new CustomEvent("earth-ready", { detail: { get map() { return active ?? map; }, THREE, performance: (active?.earth ?? orbit)?.performance } }));
    return active ?? map;
}
