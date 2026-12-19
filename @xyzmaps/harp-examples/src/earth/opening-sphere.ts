// Inlined into the host page and the iframe, ahead of both bundles.
function drawOpeningSphere(surface: HTMLElement | null, atlas: { rows: string[]; palette: string }, openingPose: typeof import("./opening-pose.ts").openingPose, cameraPose: typeof import("@xyzmaps/harp-earth").cameraPose) {
    if (!surface) return;
    const hostCanvas = surface.tagName === "CANVAS";
    const canvas = hostCanvas ? surface as HTMLCanvasElement : document.createElement("canvas");
    const size = 224;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    if (!ctx) return;
    const width = atlas.rows[0].length, height = atlas.rows.length;
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const palette = Uint8Array.from((atlas.palette as string).match(/../g) ?? [], pair => parseInt(pair, 16));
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
    const target = cameraPose(params.get("view"))?.target;
    const radians = Math.PI / 180;
    const latitude = (target?.latitude ?? 38.5) * radians;
    const longitude = (target?.longitude ?? -98.5) * radians;
    const sinLat = Math.sin(latitude), cosLat = Math.cos(latitude);
    // Local east/north/up sun vector. The opening flight begins at sunrise.
    const now = new Date();
    const day = (now.getTime() - Date.UTC(now.getUTCFullYear(), 0, 1)) / 86400000;
    const declination = 23.44 * radians * Math.sin(2 * Math.PI * (day - 80) / 365.25);
    const sun = params.get("sun");
    const hour = Number(sun);
    const fixedSun = sun !== null && Number.isFinite(hour) && hour >= 0 && hour <= 24;
    const sunrise = -Math.acos(Math.max(-1, Math.min(1, -Math.tan(latitude) * Math.tan(declination))));
    // Fit to the first orbital shader frame before high-resolution maps arrive.
    const sky = [14, 28, 60], shift = [9, 0, -16], transmission = [.76, .61, .43], limb = [84, 112, 167];
    const frame = ctx.createImageData(size, size);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    // Only the host of this iframe can hand over an opening flight.
    const previous = hostCanvas ? canvas : frameElement?.parentElement?.querySelector<HTMLCanvasElement>("canvas[data-earth-opening]");
    let elapsed = target ? 0 : Number(previous?.dataset.flightMs) || 0;

    function paint(source?: HTMLCanvasElement | null) {
        // The host can reserve space for navigation above the iframe.
        const w = canvas.parentElement!.clientWidth || innerWidth;
        const h = canvas.parentElement!.clientHeight || innerHeight;
        const { distance: d, tilt, eased, halfView } = openingPose(elapsed, w / Math.max(1, h));
        const pixels = Math.min(w, h) / (2 * halfView);
        const angle = fixedSun ? ((hour - 12) * 15 + longitude / radians + 112.15) * radians
            : sunrise * (1 - eased);
        const midday = Math.cos(declination) * Math.cos(angle);
        const lightEast = -Math.cos(declination) * Math.sin(angle);
        const lightNorth = cosLat * Math.sin(declination) - sinLat * midday;
        const lightUp = sinLat * Math.sin(declination) + cosLat * midday;
        // Project the tilted sphere's tangent ellipse. A tight canvas keeps the
        // same pixel budget as the sphere grows and its center moves downward.
        const c = Math.cos(tilt), s = Math.sin(tilt);
        const k = d * (d + 2 * c);
        const radius = Math.sqrt(k) / (k - s * s);
        const center = -(d + c) * s / (k - s * s);
        const scale = 2 * radius * pixels / (.55 * Math.min(innerWidth, innerHeight));
        canvas.style.transform = `translateY(${-center * pixels}px) scale(${scale})`;
        canvas.dataset.flightMs = String(elapsed);
        // Reuse the host's sunrise frame only for the same camera and UTC day.
        if (!target && !fixedSun && (hostCanvas || source)) {
            const pose = [elapsed, w, h, Math.floor(now.getTime() / 86400000)].join();
            if (hostCanvas) canvas.dataset.flightPose = pose;
            else if (source!.dataset.flightPose === pose && source!.width === size && source!.height === size) {
                ctx.drawImage(source!, 0, 0);
                return;
            }
        }
        for (let y = 0; y < size; y++) {
            const q = center + (1 - 2 * (y + .5) / size) * radius;
            const dot = d + c - q * s;
            // East and west pixels share the ray depth, latitude and air mass.
            for (let x = size / 2; x < size; x++) {
                const p = (2 * (x + .5) / size - 1) * radius;
                const ray2 = 1 + p * p + q * q;
                const disc = dot * dot - k * ray2;
                const right = 4 * (y * size + x), left = 4 * (y * size + size - 1 - x);
                // The discriminant falls by roughly 4 / size per pixel at the rim.
                const coverage = .5 + disc * size / 4;
                if (coverage <= 0) {
                    frame.data[right+3] = frame.data[left+3] = 0;
                    continue;
                }
                const incidence = Math.sqrt(Math.max(0, disc));
                const depth = (dot - incidence) / ray2;
                const east = p * depth;
                const north = (s + c * q) * depth - s * d;
                const up = 1 + c * d - (c - s * q) * depth;
                const delta = Math.atan2(east, up * cosLat - north * sinLat);
                const v = Math.asin(Math.max(-1, Math.min(1, up * sinLat + north * cosLat))) / Math.PI + .5;
                const ty = Math.max(0, Math.min(height - 1, v * height - .5));
                const row = Math.floor(ty), fy = ty - row;
                const next = row < height - 1 ? width * 3 : 0;
                const axial = north * lightNorth + up * lightUp;
                const rim = .70 * (1 - incidence) * (1 - incidence) + Math.max(0, .24 - 1.2 * incidence);
                for (let sign = 1; sign >= -1; sign -= 2) {
                    const pixel = sign === 1 ? right : left;
                    const u = (longitude + sign * delta) / (2 * Math.PI) + .5;
                    const tx = (u - Math.floor(u)) * width - .5;
                    const col = Math.floor(tx), fx = tx - col;
                    const a = 3 * (row * width + (col + width) % width);
                    const b = 3 * (row * width + (col + 1) % width);
                    const direct = axial + sign * east * lightEast;
                    const day = Math.min(1, Math.max(0, (direct + .11) / .27));
                    const haze = .68 + .48 * Math.max(0, direct);
                    const neutral = Math.min(1, Math.max(0, direct / .35)) * Math.min(1, incidence / .55);
                    for (let ch = 0; ch < 3; ch++) {
                        const lo = texels[a+ch] * (1-fx) + texels[b+ch] * fx;
                        const hi = texels[a+next+ch] * (1-fx) + texels[b+next+ch] * fx;
                        const color = lo * (1-fy) + hi * fy;
                        const lit = color * transmission[ch] + haze * (sky[ch] + shift[ch] * neutral);
                        frame.data[pixel+ch] = .04 * color + day * (lit + rim * (limb[ch] - lit));
                    }
                    frame.data[pixel+3] = 255 * coverage;
                }
            }
        }
        ctx.putImageData(frame, 0, 0);
    }
    if (!hostCanvas) {
        canvas.style.cssText = "display:block;width:55vmin;height:55vmin";
        surface.style.cssText += ";display:grid;place-items:center;background:black;overflow:hidden";
        surface.appendChild(canvas);
    }
    paint(previous);
    performance.mark("earth-opening-sphere");
    const backdrop = parent !== window && params.get("backdrop") === "1";
    if (backdrop) parent.postMessage({ type: "earth-background-preview" }, location.origin);
    if (target || reduced.matches) return;

    let last = performance.now();
    let frameId = 0;
    function message(event: MessageEvent<{ type: string; active: boolean }>) {
        if (event.source !== parent || event.origin !== location.origin ||
            event.data?.type !== "earth-background-active") return;
        if (!event.data.active) {
            cancelAnimationFrame(frameId);
            frameId = 0;
        } else if (!frameId) {
            last = performance.now();
            frameId = requestAnimationFrame(tick);
        }
    }
    function stop() {
        cancelAnimationFrame(frameId);
        window.removeEventListener("message", message);
        canvas.removeEventListener("flightend", stop);
    }
    function tick(now: number) {
        if (!canvas.isConnected || canvas.dataset.flightDone || reduced.matches ||
            canvas.closest('[data-earth-starting="false"]')) {
            stop();
            return;
        }
        if (document.hidden) last = now;
        if (now - last >= 65) {
            // Ease toward mid-flight if WebGL stalls. Leave the close approach
            // to the live renderer and never count time spent in another tab.
            elapsed += Math.min(now - last, 100) * Math.min(1, (2400 - elapsed) / 950);
            last = now;
            paint();
        }
        if (elapsed < 2370) frameId = requestAnimationFrame(tick);
        else {
            canvas.dataset.flightDone = "true";
            stop();
        }
    }
    if (backdrop) {
        window.addEventListener("message", message);
        canvas.addEventListener("flightend", stop);
    } else frameId = requestAnimationFrame(tick);
}
export { drawOpeningSphere };
