// Inlined into the entry document. Draw the opening sphere once by projecting
// visible surface normals into the same longitude/latitude UVs as earthUv().
function drawOpeningSphere(surface, atlas) {
    if (!surface) return;
    const hostCanvas = surface.tagName === "CANVAS";
    const canvas = hostCanvas ? surface : document.createElement("canvas");
    const size = hostCanvas ? canvas.width : Math.min(224, Math.max(32, Math.ceil(.55 * Math.min(innerWidth, innerHeight))));
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const width = atlas.rows[0].length, height = atlas.rows.length;
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const palette = Uint8Array.from(atlas.palette.match(/../g), pair => parseInt(pair, 16));
    const texels = new Uint8Array(width * height * 3);
    let offset = 0;
    for (const row of atlas.rows) {
        for (const char of row) {
            const index = 3 * alphabet.indexOf(char);
            texels[offset++] = palette[index];
            texels[offset++] = palette[index + 1];
            texels[offset++] = palette[index + 2];
        }
    }

    const params = new URLSearchParams(location.search);
    const view = (params.get("view") || "").split(",").map(Number);
    const hasTarget = view.length === 6 && view.every(Number.isFinite)
        && Math.abs(view[0]) <= 85 && Math.abs(view[1]) <= 180;
    const radians = Math.PI / 180;
    const latitude = (hasTarget ? view[0] : 38.5) * radians;
    const longitude = (hasTarget ? view[1] : -98.5) * radians;
    const sinLat = Math.sin(latitude), cosLat = Math.cos(latitude);
    // Local east/north/up sun vector. The opening flight begins at sunrise.
    const now = new Date();
    const day = (now.getTime() - Date.UTC(now.getUTCFullYear(), 0, 1)) / 86400000;
    const declination = 23.44 * radians * Math.sin(2 * Math.PI * (day - 80) / 365.25);
    const sun = params.get("sun");
    const hour = Number(sun);
    const angle = sun !== null && Number.isFinite(hour) && hour >= 0 && hour <= 24
        ? ((hour - 12) * 15 + longitude / radians + 112.15) * radians
        : -Math.acos(Math.max(-1, Math.min(1, -Math.tan(latitude) * Math.tan(declination))));
    const midday = Math.cos(declination) * Math.cos(angle);
    const lightEast = -Math.cos(declination) * Math.sin(angle);
    const lightNorth = cosLat * Math.sin(declination) - sinLat * midday;
    const lightUp = sinLat * Math.sin(declination) + cosLat * midday;

    const sky = [112, 174, 246];
    const frame = ctx.createImageData(size, size);
    const slope = .55 * Math.tan(20 * radians) * Math.min(1, innerWidth / Math.max(1, innerHeight));
    const eye = Math.sqrt(1 + 1 / (slope * slope));
    for (let y = 0; y < size; y++) {
        const ny = 1 - 2 * (y + .5) / size;
        for (let x = 0; x < size; x++) {
            const nx = 2 * (x + .5) / size - 1;
            const radius2 = nx * nx + ny * ny;
            if (radius2 >= 1) continue;
            // Intersect the camera ray with the unit sphere. The discriminant
            // simplifies to 1-r² when the edge of the disk is the tangent ray.
            const depth = (eye - Math.sqrt(1 - radius2)) / (1 + slope * slope * radius2);
            const east = nx * slope * depth, north = ny * slope * depth, up = eye - depth;
            const u = (longitude + Math.atan2(east, up * cosLat - north * sinLat)) / (2 * Math.PI) + .5;
            const v = Math.asin(Math.max(-1, Math.min(1, up * sinLat + north * cosLat))) / Math.PI + .5;
            const tx = (u - Math.floor(u)) * width - .5;
            const ty = Math.max(0, Math.min(height - 1, v * height - .5));
            const left = Math.floor(tx), bottom = Math.floor(ty);
            const a = 3 * (bottom * width + (left + width) % width);
            const b = 3 * (bottom * width + (left + 1) % width);
            const next = bottom < height - 1 ? width * 3 : 0;
            const fx = tx - left, fy = ty - bottom;
            const direct = east * lightEast + north * lightNorth + up * lightUp;
            // Approximate daylight airlight over the dark Blue Marble ocean.
            // The live atmosphere replaces this broad limb tint on first draw.
            const day = Math.sqrt(Math.max(0, direct));
            const light = .17 + .83 * day;
            const haze = day * (.45 + .25 * (1 - up));
            const pixel = 4 * (y * size + x);
            for (let c = 0; c < 3; c++) {
                const lo = texels[a+c] * (1-fx) + texels[b+c] * fx;
                const hi = texels[a+next+c] * (1-fx) + texels[b+next+c] * fx;
                const surfaceColor = light * (lo * (1-fy) + hi * fy);
                frame.data[pixel+c] = surfaceColor + haze * (sky[c] - surfaceColor);
            }
            frame.data[pixel+3] = 255;
        }
    }
    ctx.putImageData(frame, 0, 0);
    performance.mark("earth-opening-sphere");
    if (hostCanvas) return;
    canvas.style.cssText = "display:block;width:55vmin;height:55vmin";
    surface.style.cssText += ";display:grid;place-items:center;background:black";
    surface.appendChild(canvas);
    if (parent !== window && params.get("backdrop") === "1")
        parent.postMessage({ type: "earth-background-preview" }, location.origin);
}
module.exports = { drawOpeningSphere };
