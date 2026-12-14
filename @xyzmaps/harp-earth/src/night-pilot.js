// Four adjacent VIIRS tiles cover greater Los Angeles. Their red channel is
// display brightness. Transparent pixels represent unlit ground.
const { drawRaster } = require("./textures");
const root = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Night_Lights/default/2016-01-01/GoogleMapsCompatible_Level8/8";

function canvas(width, height) {
    return Object.assign(document.createElement("canvas"), { width, height });
}
function createNightPilot(THREE, map, loader, uniforms, status, scalarFormat) {
    const tiles = [];
    let cancel, wake, eligibleAt, retryAt = 0, packed, source, last;
    const enabled = new URLSearchParams(globalThis.location?.search).get("nightImagery") !== "local";
    const stats = status.nightPilot = { requests: 0, bytes: 0, failures: 0, ready: 0, blend: 0 };
    function pack(page) {
        const sheet = canvas(1024, 2048);
        const ctx = sheet.getContext("2d");
        ctx.fillStyle = "black";
        ctx.fillRect(0, 0, sheet.width, sheet.height);
        drawRaster(ctx, page, 0, 0, 1024, 1024, 0, 1024, 1024, 1024);
        tiles.forEach((tile, i) =>
            drawRaster(ctx, tile, 0, 0, 256, 256, (i % 2) * 256, (i >> 1) * 256, 256, 256)
        );
        // Preserve the regional exposure. Sample this low-pass copy alongside
        // the native image to isolate detail finer than the bundled lights.
        const low = canvas(64, 64);
        const small = low.getContext("2d");
        small.imageSmoothingQuality = "high";
        small.drawImage(sheet, 0, 0, 512, 512, 0, 0, 64, 64);
        ctx.drawImage(low, 512, 0);
        const texture = new THREE.CanvasTexture(sheet);
        scalarFormat(THREE, map.renderer, texture);
        return texture;
    }
    function schedule(ms) {
        clearTimeout(wake);
        wake = setTimeout(() => map.update(), ms + 1);
    }
    function update(page, target, now) {
        const wanted = enabled && page && target && !document.hidden &&
            !globalThis.navigator?.connection?.saveData &&
            target.latitude > 32.8 && target.latitude < 36.5 &&
            target.longitude > -120.2 && target.longitude < -116.4;
        if (wanted) {
            if (eligibleAt === undefined) {
                eligibleAt = now + 200;
                schedule(200);
            }
            const i = tiles.length;
            if (i < 4 && !cancel && now >= Math.max(eligibleAt, retryAt)) {
                stats.requests++;
                cancel = loader.load(root + "/" + (101 + (i >> 1)) + "/" + (43 + i % 2) + ".png", t => {
                    cancel = undefined;
                    tiles.push(t);
                    stats.bytes += t.userData.encodedBytes || 0;
                    stats.ready = tiles.length;
                    map.update();
                }, undefined, () => {
                    cancel = undefined;
                    stats.failures++;
                    retryAt = performance.now() + 30000;
                    schedule(30000);
                }, { bitmap: true });
            } else if (!cancel && i < 4 && now < retryAt) schedule(retryAt - now);
        } else {
            cancel?.();
            cancel = eligibleAt = undefined;
            clearTimeout(wake);
        }
        if (packed && source !== page) {
            packed.dispose();
            packed = source = undefined;
            stats.blend = 0;
        }
        if (wanted && tiles.length === 4 && !packed) {
            packed = pack(page);
            source = page;
        }
        const goal = wanted && packed ? 1 : 0;
        const step = Math.min(64, Math.max(0, now - (last ?? now))) / 550;
        last = now;
        stats.blend += Math.sign(goal - stats.blend) * Math.min(step, Math.abs(goal - stats.blend));
        if (stats.blend !== goal) map.update();
        uniforms.nightPilotBlend.value = stats.blend;
        uniforms.nightDetailMap.value = stats.blend > 0 ? packed : page || null;
    }
    return { update, dispose() {
        clearTimeout(wake);
        cancel?.();
        packed?.dispose();
        tiles.forEach(t => t.dispose());
    } };
}
module.exports = { createNightPilot };
