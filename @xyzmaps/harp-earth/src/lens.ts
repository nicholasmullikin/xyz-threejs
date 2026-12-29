const sensors = { full: [36, 24], aps: [23.6, 15.7], mft: [17.3, 13] } as const;

export function sensorHeight(format: keyof typeof sensors, aspect: number) {
    const [width, height] = sensors[format];
    return Math.min(height, width / aspect);
}

export type EarthLens = (
    | { format: keyof typeof sensors; focalMm: number; radial?: number }
    | { format: "iss" }
) & { roll?: number; ev?: number };

export function parseLens(value: string | null): EarthLens | undefined {
    if (!value || value.length > 120) return;
    const [format, ...parts] = value.split(",");
    if (parts.some(p => !p.trim())) return;
    const focalMm = format === "iss" ? undefined : Number(parts.shift());
    const [roll = 0, ev = 0, radial = 0] = parts.map(Number);
    if (parts.length > (format === "iss" ? 2 : 3) || !(Math.abs(radial) <= 0.18 && Math.abs(roll) <= 180 && Math.abs(ev) <= 4)) return;
    if (format === "iss") return { format, roll, ev };
    if ((format === "full" || format === "aps" || format === "mft") &&
        focalMm !== undefined && focalMm >= 8 && focalMm <= 1200)
        return { format, focalMm, roll, ev, radial };
}

export function lensParam(lens: EarthLens) {
    const prefix = lens.format === "iss" ? "iss" : [lens.format, lens.focalMm].join(",");
    const base = [prefix, lens.roll ?? 0, lens.ev ?? 0].join(",");
    return lens.format !== "iss" && lens.radial ? base + "," + lens.radial : base;
}

// scripts/iss/pass.py fits a 640 × 360 crop with r = f θ (1 + k θ²).
const k = 0.21358012;
function inverseCubic(radius: number, coefficient: number) {
    let t = radius;
    for (let i = 0; i < 5; i++)
        t -= (t * (1 + coefficient * t * t) - radius) / (1 + 3 * coefficient * t * t);
    return t;
}

export function lensProjection(lens: EarthLens, aspect: number) {
    const iss = lens.format === "iss";
    const [width, height] = iss ? [640, 360] : sensors[lens.format];
    const focal = iss ? 265.02529313 : lens.focalMm;
    const roll = (lens.roll ?? 0) * Math.PI / 180;
    const c = Math.cos(roll), s = Math.sin(roll);
    // Overscan to include all four corners after rotation, within MapView's 140° limit.
    const extent = Math.abs(c) + Math.abs(s) * Math.max(aspect, 1 / aspect);
    const diagonal = Math.hypot(1, aspect);
    const maxAngle = Math.atan(Math.tan(70 * Math.PI / 180) * diagonal / (extent * Math.max(1, aspect)));
    const maxRadius = iss ? maxAngle * (1 + k * maxAngle ** 2) : Math.tan(maxAngle);
    const gate = (iss ? Math.min(height, width / aspect) : sensorHeight(lens.format, aspect)) / (2 * focal);
    // Inverse radial coefficient is relative to the uncropped sensor corner.
    const radial = iss ? 0 : (lens.radial ?? 0) * (2 * focal) ** 2 / (width ** 2 + height ** 2);
    const limit = radial > 0 ? inverseCubic(maxRadius, radial) : maxRadius;
    const half = Math.min(gate, limit / diagonal);
    const stretch = (r: number) => iss && r ? Math.tan(inverseCubic(r, k)) / r : 1 + radial * r * r;
    const angle = (r: number) => Math.atan(r * stretch(r));
    const source = extent * half * Math.max(1, stretch(half * diagonal));
    const degrees = 360 / Math.PI;
    return {
        horizontal: degrees * angle(half * aspect),
        vertical: degrees * angle(half),
        renderFov: degrees * Math.atan(source),
        cropped: half < gate,
        // Perspective ray (right/depth, up/depth) to output NDC.
        project(x: number, y: number) {
            const r = Math.hypot(x, y);
            const t = Math.atan(r);
            const radius = iss ? t * (1 + k * t * t) : radial ? inverseCubic(r, radial) : r;
            const scale = (r ? radius / r : 1) / half;
            return [(c * x + s * y) * scale / aspect, (c * y - s * x) * scale];
        },
        // Output NDC to rectilinear source UV. Positive roll rotates the image clockwise.
        uv(x: number, y: number) {
            const radius = half * Math.hypot(x * aspect, y);
            const scale = half / (2 * source) * stretch(radius);
            return [0.5 + scale * (c * x - s * y / aspect), 0.5 + scale * (s * x * aspect + c * y)];
        }
    };
}
