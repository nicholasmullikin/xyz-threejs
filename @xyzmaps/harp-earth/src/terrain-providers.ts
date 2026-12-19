import { nativeGeometry } from "@xyzmaps/harp-terrain-datasource/geomorph/terrain-edge-faces.ts";
import { terrainPositionMetadata } from "@xyzmaps/harp-terrain-datasource/geomorph/terrain-grid.ts";
import type { Mesh } from "three";
// The decoder stores these numeric identifiers on the position attribute.
const providers = [
    ["Unknown", "#a7a7aa"],
    ["Mapbox", "#427ee4"],
    ["Mapterhorn", "#27bb9c"],
    ["Regional pack", "#cf77db"],
    ["Bundled relief", "#bc9062"],
    ["Sea-level fallback", "#597282"],
    ["USGS lidar", "#ffc554"]
];
function providerOf(mesh?: Mesh): number {
    return mesh?.userData?.lidarSurface ? 6 :
        terrainPositionMetadata(mesh?.geometry)?.terrainProvider ?? 0;
}
const sourceIds = ["unknown", "mapbox", "mapterhorn", "regional-pack", "bundled-relief", "sea-level", "usgs-lidar"];
const priorities = [0, 3, 4, 5, 2, 1, 6];
function sourcePriority(provider: number, level: number, preferOpen = false) {
    return provider === 1 && !preferOpen ? 3.5 :
        provider === 2 && level <= 15 && !preferOpen ? 3 : priorities[provider] ?? 0;
}
function elevationSource(mesh: Mesh, level: number) {
    const geometry = nativeGeometry(mesh.geometry);
    const meta = terrainPositionMetadata(geometry);
    const provider = providerOf(mesh);
    return {
        sourceId: sourceIds[provider] ?? sourceIds[0],
        sourceRevision: meta?.terrainSourceRevision ?? geometry.id,
        sourceLevel: meta?.terrainNativeSourceLevel ?? meta?.terrainSourceLevel ?? level
    };
}
export { providers, providerOf, sourcePriority, elevationSource };
