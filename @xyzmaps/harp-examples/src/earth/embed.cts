// Forward supported share options only. Credentials come from the host.
function earthDemoUrl({
    search = "",
    fullWindow = false,
    mapboxToken,
    terrainPack,
    googleMapsKey,
    backdrop = false
}: { search?: string; fullWindow?: boolean; mapboxToken?: string; terrainPack?: string; googleMapsKey?: string; backdrop?: boolean } = {}) {
    const shared = new URLSearchParams(search);
    const params = new URLSearchParams();
    if (mapboxToken) params.set("mapbox_token", mapboxToken);
    const pack = shared.get("terrain_pack") || terrainPack;
    if (pack) params.set("terrain_pack", pack);
    if (shared.get("terrain") === "mapterhorn") params.set("terrain", "mapterhorn");
    const textureCache = shared.get("texture_cache");
    if (textureCache && ["off", "bc7", "etc2", "auto"].includes(textureCache))
        params.set("texture_cache", textureCache);
    const cloud = shared.get("cloud");
    if (cloud && /^(off|forecast|[0-9]|10)$/.test(cloud)) params.set("cloud", cloud);
    const glint = shared.get("glint");
    if (glint === "slopes" || glint === "ggx") params.set("glint", glint);
    const reflection = shared.get("reflection");
    if (
        reflection &&
        ["auto", "baseline", "shared", "waves", "clouds", "planar", "coastal", "mask"].includes(
            reflection
        )
    )
        params.set("reflection", reflection);
    else if (fullWindow) params.set("reflection", "auto");
    const wind = shared.get("wind");
    if (wind && ["calm", "breezy", "rough"].includes(wind)) params.set("wind", wind);
    const imagery = shared.get("imagery");
    if (
        imagery &&
        ["worldcover", "swissimage", "sentinel2", "sentinel2-spring", "berlin", "naip"].includes(
            imagery
        )
    )
        params.set("imagery", imagery);
    if (shared.get("nightImagery") === "local") params.set("nightImagery", "local");
    const defaultNight = fullWindow && !shared.has("nightDetail") && !shared.has("nightImagery");
    if (!backdrop && (defaultNight || shared.get("nightDetail") === "facilities")) {
        params.set("nightDetail", "facilities");
        if (defaultNight || shared.get("nightImagery") === "radiance") params.set("nightImagery", "radiance");
    }
    if (shared.get("nightDetail") === "city") params.set("nightDetail", "city");
    if (shared.get("layer") === "relief") params.set("layer", "relief");
    const sun = shared.get("sun");
    if (sun && Number.isFinite(Number(sun)) && Number(sun) >= 0 && Number(sun) <= 24)
        params.set("sun", sun);
    if (shared.get("water") === "0") params.set("water", "0");
    if (shared.get("lamps") === "0") params.set("lamps", "0");
    for (const layer of ["lamps", "lidar", "survey", "roofs", "canopy", "shadows"]) {
        if (shared.get(layer) === "1") params.set(layer, "1");
    }
    const view = shared.get("view");
    if (view) params.set("view", view);
    const lens = shared.get("lens");
    if (view && !backdrop && lens && lens.length <= 120 && /^(full|aps|mft|iss)[0-9e.,+-]*$/.test(lens))
        params.set("lens", lens);
    if (googleMapsKey) params.set("google_maps_key", googleMapsKey);
    if (backdrop) params.set("backdrop", "1");
    return "rendering_globe-atmosphere.html?" + params;
}

module.exports = { earthDemoUrl };
