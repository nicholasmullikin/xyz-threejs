import * as THREE from "@xyzmaps/harp-earth/three";
import type { EarthRuntime } from "@xyzmaps/harp-earth";
import { MapView, MapViewEventNames } from "@xyzmaps/harp-mapview";
import { MapControls, MapControlsUI } from "@xyzmaps/harp-map-controls";
import {
    beginOrbit, cameraPose, createEarthMap, softwarePixelRatio, softwareRasterizer
} from "@xyzmaps/harp-earth/startup";
import { openingFlight } from "./opening-flight";

export async function main() {
    const params = new URLSearchParams(location.search);
    const pose = cameraPose(params.get("view"));
    const backdrop = parent !== window && params.get("backdrop") === "1";
    const canvas = document.getElementById("mapCanvas") as HTMLCanvasElement;
    const map: MapView & { earth?: EarthRuntime } = createEarthMap(canvas, backdrop);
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
    const setSunHour = (hour: number) => (map.earth ?? orbit)?.setSunHour(hour);
    if (flight) setSunHour(fixedSun ? Number(sun) : flight.initialHour);
    const load = async () => {
        const { addDetail } = await import(/* webpackChunkName: "earth-detail" */ "./detail");
        await addDetail(map, params, token, orbit, backdrop);
    };
    const controls = new MapControls(map, false);
    controls.maxTiltAngle = 89;
    controls.continuousWheelZoom = true;
    controls.zoomLevelDeltaOnMouseWheel = 0.32;
    controls.zoomInertiaDampingDuration = 0.15;
    const ui = new MapControlsUI(controls);
    ui.domElement.id = "earth-navigation";
    const navigationLabels = ["Zoom in", "Zoom out", "Reset north", "Toggle tilt"];
    ui.domElement.querySelectorAll("button").forEach((button, index) => {
        button.setAttribute("aria-label", navigationLabels[index]);
        button.title = navigationLabels[index];
    });
    map.canvas.parentElement!.appendChild(ui.domElement);
    let software = softwareRasterizer(map.renderer.getContext());
    let pixels = 1100000;
    const resize = () => {
        map.pixelRatio = software
            ? softwarePixelRatio(innerWidth, innerHeight, devicePixelRatio)
            : devicePixelRatio;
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
        controls.dispose();
        ui.domElement.remove();
    });
    const deferred = backdrop && !!orbit;
    const detail = deferred ? undefined : load();
    // Shared camera links need the real terrain before the first reveal.
    if (pose) {
        await detail;
        if (map.disposed) return;
        map.lookAt(pose);
        if (closeOpening) require("./opening-ground").revealGround(map, map.getDataSourceByName("terrain"), pose);
    }
    if (!backdrop) flight?.play(setSunHour);
    if (backdrop) {
        require("./demo-backdrop").attachBackdrop(map, controls, () => {
            if (pose) map.lookAt(pose);
            else {
                flight?.stop();
                flight = openingFlight(map, fixedSun);
                if (!fixedSun) setSunHour(flight.initialHour);
            }
        }, (delta: number) => flight?.advance(delta, setSunHour), (map.earth ?? orbit)!.performance,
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
    if (detail) await detail;
    if (map.disposed) return;
    window.dispatchEvent(new CustomEvent("earth-ready", { detail: { map, THREE, performance: (map.earth ?? orbit)?.performance } }));
    return map;
}
