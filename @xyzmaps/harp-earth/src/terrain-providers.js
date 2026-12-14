const { nativeGeometry } = require("@xyzmaps/harp-terrain-datasource/geomorph/terrain-edge-faces");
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
function providerOf(mesh) {
    return mesh?.userData?.lidarSurface ? 6 :
        mesh?.geometry?.userData.attributeMetadata?.position?.terrainProvider ?? 0;
}
const sourceIds = ["unknown", "mapbox", "mapterhorn", "regional-pack", "bundled-relief", "sea-level", "usgs-lidar"];
const priorities = [0, 3, 4, 5, 2, 1, 6];
function sourcePriority(provider, level, preferOpen = false) {
    return provider === 1 && !preferOpen ? 3.5 :
        provider === 2 && level <= 15 && !preferOpen ? 3 : priorities[provider] ?? 0;
}
function elevationSource(mesh, level) {
    const geometry = nativeGeometry(mesh.geometry);
    const meta = geometry.userData.attributeMetadata?.position;
    const provider = providerOf(mesh);
    return {
        sourceId: sourceIds[provider] ?? sourceIds[0],
        sourceRevision: meta?.terrainSourceRevision ?? geometry.id,
        sourceLevel: meta?.terrainNativeSourceLevel ?? meta?.terrainSourceLevel ?? level
    };
}
module.exports = { providers, providerOf, sourcePriority, elevationSource };
