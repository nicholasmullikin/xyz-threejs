// Some Terrain-RGB pages repeat a coarser raster at a fractional pixel pitch.
// Detect a shared period in row and column slopes, so real ridges stay sharp.
function pitch(profile: Float64Array<ArrayBuffer>) {
    let total = 0, active = 0;
    for (const v of profile) {
        total += v;
        if (v > 0) active++;
    }
    if (active < 24) return 0;
    // Limit the contribution of isolated cliffs before measuring periodicity.
    const limit = 2 * total / profile.length;
    total = 0;
    for (let i = 0; i < profile.length; i++) {
        profile[i] = Math.min(profile[i], limit);
        total += profile[i];
    }
    // Goertzel recurrence over periods of 2–16 source pixels.
    let best = .22 * total, period = 0;
    const size = 2 * profile.length;
    for (let k = Math.ceil(size / 16); k <= size / 2; k++) {
        const angle = 2 * Math.PI * k / size;
        const coefficient = 2 * Math.cos(angle);
        let a = 0, b = 0;
        for (let i = 0; i < profile.length; i++) {
            const next = profile[i] + coefficient * a - b;
            b = a;
            a = next;
        }
        const magnitude = Math.sqrt(a * a + b * b - coefficient * a * b);
        if (magnitude > best) {
            best = magnitude;
            period = size / k;
        }
    }
    return period;
}

function removeRasterSteps(heights: Float32Array<ArrayBufferLike>, size: number) {
    const rows = new Float64Array(size), columns = new Float64Array(size);
    for (let y = 1; y < size; y++) {
        for (let x = 1; x < size; x++) {
            const i = y * size + x;
            rows[y] += Math.abs(heights[i] - heights[i - size]);
            columns[x] += Math.abs(heights[i] - heights[i - 1]);
        }
    }
    const dy = pitch(rows);
    if (!dy) return;
    const dx = pitch(columns);
    if (Math.abs(dx - dy) > .1 * dy) return;

    // Integrate one period per axis, including partial pixels at the ends.
    const tmp = new Float32Array(heights.length);
    function filter(src: Float32Array, dst: Float32Array, width: number) {
        const radius = Math.floor((width + 1) / 2);
        const weight = (width + 1) / 2 - radius;
        for (let y = 0; y < size; y++) {
            const offset = y * size;
            for (let x = 0; x < size; x++) {
                let sum = src[offset + x];
                for (let j = 1; j <= radius; j++) {
                    const left = src[offset + Math.max(0, x - j)];
                    const right = src[offset + Math.min(size - 1, x + j)];
                    sum += (left + right) * (j === radius ? weight : 1);
                }
                dst[x * size + y] = sum / width;
            }
        }
    }
    filter(heights, tmp, dx);
    filter(tmp, heights, dy);
}
export { removeRasterSteps };
