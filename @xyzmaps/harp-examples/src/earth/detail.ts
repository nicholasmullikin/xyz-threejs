import * as THREE from "@xyzmaps/harp-earth/three";
import { MapView, MapViewEventNames } from "@xyzmaps/harp-mapview";
import {
    attachEarth, EarthTerrainDataSource, imagerySources, loadWorldTerrain,
    supportsWorldTerrain, terrainPackUrl
} from "@xyzmaps/harp-earth";
import type { beginOrbit } from "@xyzmaps/harp-earth/startup";

export async function addDetail(map: MapView, params: URLSearchParams, token: string,
    orbit: ReturnType<typeof beginOrbit> | undefined, backdrop: boolean) {
    const pack = terrainPackUrl(params.get("terrain_pack"), location.href);
    const open = supportsWorldTerrain()
        ? await loadWorldTerrain().catch(() => undefined) : undefined;
    const imagery = imagerySources[params.get("imagery") ?? ""];
    if (imagery?.prepare) {
        try {
            await imagery.prepare();
        } catch {
            const notice = document.createElement("p");
            notice.setAttribute("role", "status");
            notice.style.cssText = "position:absolute;bottom:35px;left:12px;color:white;background:#18232c;padding:8px";
            notice.textContent = imagery.name + " is unavailable. Showing the globe overview. Reload to retry.";
            document.body.appendChild(notice);
        }
    }
    if (map.disposed) return;
    const terrain = new EarthTerrainDataSource(token, pack, open);
    const earthMap = attachEarth(map, terrain, token, backdrop ? undefined : require("./controls.ts").createControls,
        require("./terrain-reference.ts").default, orbit);
    if (!backdrop) attachDiagnostics(earthMap, terrain);
    await map.addDataSource(terrain);
}

function attachDiagnostics(map: ReturnType<typeof attachEarth>, terrain: EarthTerrainDataSource) {
    const earth = map.earth;
    const diagnostics = require("./diagnostics.ts").setupDiagnostics(THREE, map, earth, terrain);
    let contours = true,
        hillshade = 0.6,
        showHud = false;
    const hud = document.createElement("pre");
    hud.style.cssText =
        "position:absolute;top:8px;left:8px;color:#b8e6ff;background:#102030dd;padding:10px;pointer-events:none;font:11px monospace;display:none";
    document.body.appendChild(hud);
    const renderHud = () => {
        if (showHud)
            hud.textContent = JSON.stringify(
                {
                    zoom: map.zoomLevel,
                    altitude: map.camera.position.length() - 6378137,
                    near: map.camera.near,
                    far: map.camera.far,
                    imagery: earth.stats,
                    buildings: earth.buildings.stats,
                    performance: earth.performance.snapshot()
                },
                null,
                2
            );
    };
    const keydown = (event: KeyboardEvent) => {
        if ((event.target as HTMLElement)?.matches("input,select,button")) return;
        if (event.key === "1") earth.setMode("a");
        if (event.key === "2") earth.setMode("c");
        if (event.key.toLowerCase() === "c") earth.setContours((contours = !contours));
        if (event.key === "+" || event.key === "=")
            earth.setHillshade((hillshade = Math.min(1, hillshade + 0.1)));
        if (event.key === "-") earth.setHillshade((hillshade = Math.max(0, hillshade - 0.1)));
        if (event.key.toLowerCase() === "h") {
            showHud = !showHud;
            hud.style.display = showHud ? "block" : "none";
            map.update();
        }
    };
    addEventListener("keydown", keydown);
    map.addEventListener(MapViewEventNames.AfterRender, renderHud);
    map.addEventListener(MapViewEventNames.Dispose, () => {
        removeEventListener("keydown", keydown);
        map.removeEventListener(MapViewEventNames.AfterRender, renderHud);
        diagnostics.dispose();
        hud.remove();
    });
}
