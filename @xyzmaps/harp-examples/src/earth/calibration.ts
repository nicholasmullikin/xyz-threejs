import { calibrateCamera, detectGlobe, frameGlobe, type EarthControlsContext,
    type EarthLens, type Landmark, type PhotoPose } from "@xyzmaps/harp-earth";
import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";

export function calibrationControls({ map, lens }: Pick<EarthControlsContext, "map" | "lens">,
    root: HTMLElement, panel: HTMLElement, photo: HTMLImageElement, refresh: () => void) {
    const controls = document.createElement("div");
    controls.className = "earth-calibrate";
    panel.append(controls);
    const overlay = document.createElement("div");
    overlay.className = "earth-matching";
    overlay.tabIndex = 0;
    overlay.setAttribute("aria-label", "Landmark picker");
    root.append(overlay);
    const tools = document.createElement("div");
    overlay.append(tools);
    function label(parent: HTMLElement) {
        const el = document.createElement("small");
        el.setAttribute("role", "status");
        parent.append(el);
        return el;
    }
    function action(parent: HTMLElement, text: string, run: () => void) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = text;
        b.onclick = run;
        parent.append(b);
        return b;
    }
    const instruction = label(tools);
    const marks: Landmark[] = [];
    let pending: { x: number; y: number } | undefined;
    let previous: { pose: PhotoPose; lens?: EarthLens } | undefined;
    let opacity = "";
    const snapshot = () => ({
        pose: { target: map.target.clone(), distance: map.targetDistance, tilt: map.tilt, heading: map.heading },
        lens: lens.current
    });
    function apply(shot: { pose: PhotoPose; lens?: EarthLens }) {
        lens.set(shot.lens);
        map.lookAt(shot.pose);
        refresh();
    }
    function save(shot: { pose: PhotoPose; lens: EarthLens }) {
        previous = snapshot();
        apply(shot);
        undo.hidden = false;
    }

    action(controls, "Fit whole globe", () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 512 / Math.max(photo.naturalWidth, photo.naturalHeight));
        canvas.width = Math.round(photo.naturalWidth * scale);
        canvas.height = Math.round(photo.naturalHeight * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx || !canvas.width || !canvas.height) return;
        ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
        const disc = detectGlobe(ctx.getImageData(0, 0, canvas.width, canvas.height));
        if (!disc) {
            result.textContent = "Expected a nearly centered, sunlit globe surrounded by dark sky. Try landmarks.";
            return;
        }
        const altitude = map.projection.unprojectPoint(map.camera.position).altitude ?? 0;
        const fit = frameGlobe(disc, canvas.width, canvas.height, snapshot().pose, lens.current, map.camera.aspect, altitude);
        if (!fit) {
            result.textContent = "Zoom farther out, then fit the globe again.";
            return;
        }
        save(fit);
        result.textContent = `Outline fit · ${(disc.rms / scale).toFixed(1)} px RMS in the photo. Region and altitude held fixed.`;
    });
    const pick = action(controls, "Match landmarks", () => {
        opacity = photo.style.opacity;
        overlay.hidden = false;
        root.classList.add("earth-picking");
        mode.disabled = lens.current?.format === "iss";
        if (mode.disabled) mode.value = "fixed";
        overlay.focus();
        update();
    });
    action(controls, "Match exposure", () => {
        if (!lens.current) {
            result.textContent = "Choose a lens or fit the camera first.";
            return;
        }
        const canvas = document.createElement("canvas");
        canvas.width = 96;
        canvas.height = Math.max(1, Math.min(256, Math.round(96 / map.camera.aspect)));
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        const { width, height } = canvas;
        const scale = Math.max(width / photo.naturalWidth, height / photo.naturalHeight);
        const w = photo.naturalWidth * scale, h = photo.naturalHeight * scale;
        ctx.drawImage(photo, (width - w) / 2, (height - h) / 2, w, h);
        const ref = ctx.getImageData(0, 0, width, height).data;
        map.renderSync();
        ctx.drawImage(map.canvas, 0, 0, width, height);
        const scene = ctx.getImageData(0, 0, width, height).data;
        const ratios: number[] = [];
        for (let i = 0; i < ref.length; i += 4) {
            const luma = (v: Uint8ClampedArray) => 0.21 * v[i] + 0.72 * v[i + 1] + 0.07 * v[i + 2];
            const a = luma(ref), b = luma(scene);
            if (a > 6 && b > 6 && a < 245 && b < 245) ratios.push(a / b);
        }
        if (ratios.length < width * height / 20) {
            result.textContent = "Too few overlapping midtones. Check the viewpoint and daylight.";
            return;
        }
        const gain = ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)];
        const ev = Math.max(-4, Math.min(4, (lens.current.ev ?? 0) + 2.2 * Math.log2(gain)));
        save({ pose: snapshot().pose, lens: { ...lens.current, ev } });
        result.textContent = `Matched midtones at ${ev.toFixed(2)} EV.`;
    });
    const undo = action(controls, "Undo calibration", () => {
        if (previous) apply(previous);
        previous = undefined;
        undo.hidden = true;
        result.textContent = "Previous view restored.";
    });
    const result = label(controls);
    const mode = document.createElement("select");
    mode.setAttribute("aria-label", "Lens parameters to fit");
    mode.add(new Option("Fit focal length", "focal"));
    mode.add(new Option("Keep focal length", "fixed"));
    mode.add(new Option("Fit focal length + distortion", "radial"));
    mode.onchange = update;
    tools.append(mode);
    const back = action(tools, "Back", () => {
        if (pending) pending = undefined;
        else pending = marks.pop();
        update();
    });
    const fit = action(tools, "Fit camera", () => {
        const { width, height } = overlay.getBoundingClientRect();
        const initial = lens.current ?? {
            format: "full", focalMm: Math.max(8, Math.min(24, 36 * height / width) / (2 * Math.tan(map.camera.fov * Math.PI / 360)))
        };
        const solved = calibrateCamera(snapshot().pose, initial, marks, width, height,
            mode.value === "fixed" ? "fixed" : mode.value === "radial" ? "radial" : "focal");
        if (!solved) {
            instruction.textContent = "Poor fit. Check the pairs, spread them out or keep the focal length fixed.";
            return;
        }
        save(solved);
        result.textContent = `${marks.length} pairs · ${solved.rms.toFixed(1)} px RMS · worst ${Math.max(...solved.errors).toFixed(1)} px. Eye ${solved.eye.latitude.toFixed(4)}°, ${solved.eye.longitude.toFixed(4)}°, ${Math.round(solved.eye.altitude!)} m.`;
        finish();
    });
    action(tools, "Cancel", finish);
    function update() {
        const minimum = mode.value === "radial" ? 8 : 5;
        photo.style.opacity = pending ? "0" : "1";
        instruction.textContent = `${marks.length} of ${minimum}+ pairs · ${pending ? "Click the same point on Earth" : "Click a landmark in the photo"}`;
        fit.disabled = !!pending || marks.length < minimum;
        back.disabled = !pending && !marks.length;
        overlay.querySelectorAll("i").forEach(marker => marker.remove());
        if (!pending) marks.forEach(({x, y}, i) => {
            const marker = document.createElement("i");
            marker.textContent = String(i + 1);
            marker.style.left = x + "px";
            marker.style.top = y + "px";
            overlay.append(marker);
        });
    }
    overlay.onclick = event => {
        if (event.target !== overlay) return;
        const { offsetX: x, offsetY: y } = event;
        if (pending) {
            const { width, height } = overlay.getBoundingClientRect();
            const [u, v] = lens.projection?.uv(2 * x / width - 1, 1 - 2 * y / height) ?? [x / width, 1 - y / height];
            const world = map.elevationProvider?.rayCast(u * width, (1 - v) * height)
                ?? map.getWorldPositionAt(u * width, (1 - v) * height);
            if (!world) {
                instruction.textContent = "That point is in the sky. Pick a point on the ground.";
                return;
            }
            marks.push({ ...pending, world: world.clone() });
            pending = undefined;
        } else if (marks.length < 32) pending = { x, y };
        update();
    };
    function finish() {
        if (overlay.hidden) return;
        overlay.hidden = true;
        root.classList.remove("earth-picking");
        photo.style.opacity = opacity;
        pending = undefined;
        marks.length = 0;
        pick.focus();
    }
    overlay.onkeydown = e => {
        if (e.key === "Escape") {
            e.stopPropagation();
            finish();
        }
    };
    function reset() {
        finish();
        controls.hidden = photo.hidden;
        undo.hidden = true;
        previous = undefined;
        result.textContent = "Start near the photo's viewpoint. Match five or more ground features spread across the frame.";
    }
    overlay.hidden = true;
    map.addEventListener(MapViewEventNames.Resize, finish);
    return { reset, dispose: () => map.removeEventListener(MapViewEventNames.Resize, finish) };
}
