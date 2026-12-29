// Derive bounded, camera-local night textures from the public NASA composite.
// Keep the original angular resolution inside every overlapping night window.
const fs: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { createRequire }: typeof import("node:module") = require("node:module");
const atlasRequire = createRequire(require.resolve("../@xyzmaps/harp-atlas-tools/package.json"));
const sharp = atlasRequire("sharp");

// Near either pole, many longitudes fit within a kilometre. Filter only
// along each parallel so nearby latitude bands retain their own coverage.
function filterPolarClouds(data: Uint8Array, width: number, height: number) {
    for (let y = 0; y < height / 2; y++) {
        const circumferenceKm = 40075 * Math.sin(Math.PI * (y + .5) / height);
        const radius = Math.round(.5 * width / circumferenceKm);
        if (!radius) break;
        for (const row of [y, height - 1 - y]) {
            const start = row * width;
            const source = Buffer.from(data.subarray(start, start + width));
            for (let x = 0; x < width; x++) {
                let sum = 0;
                for (let i = -radius; i <= radius; i++) sum += source[(x + i + width) % width];
                data[start + x] = Math.round(sum / (2 * radius + 1));
            }
        }
    }
}

async function buildReferences(destination: string) {
    const epic: typeof import("../@xyzmaps/harp-examples/src/earth/epic.json") =
        require("../@xyzmaps/harp-examples/src/earth/epic.json");
    const { align }: import("./lib/earth-photo-diff.cts").PhotoDiff = require("./lib/earth-photo-diff.cts");
    const frame = { distance: epic.distance + 6378137, focal: 540 / Math.tan(epic.fov * Math.PI / 360) };
    await fs.mkdir(destination, { recursive: true });
    for (const view of epic.views) {
        const source = path.join(__dirname, "fixtures/epic/epic_1b_" + view.id + ".jpg");
        const { data, info } = await sharp(source).raw().toBuffer({ resolveWithObject: true });
        if (info.width !== 1080 || info.height !== 1080 || info.channels !== 3)
            throw Error("Unexpected EPIC dimensions " + view.id);
        const [cx, cy, radius] = view.disc;
        const { reference } = align(data, frame, view.km, [cx, cy, radius]);
        await sharp(reference, { raw: { width: 1080, height: 1080, channels: 3 } })
            .webp({ quality: 94 }).toFile(path.join(destination, view.id + ".webp"));
    }
}

async function build(source: string, destination: string) {
    const night = path.join(source, "night-lights.jpg");
    const output = path.join(destination, "night");
    await fs.mkdir(output, { recursive: true });
    const { data, info } = await sharp(night)
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
    if (info.width !== 8192 || info.height !== 4096 || info.channels !== 1)
        throw Error("Unexpected NASA night-light raster dimensions");
    await sharp(night)
        .resize(2048, 1024)
        .webp({ quality: 87 })
        .toFile(path.join(output, "global.webp"));
    const clouds = sharp(path.join(source, "clouds.jpg")).extractChannel(0);
    const {data: coverage, info: raw} = await clouds.clone().raw().toBuffer({resolveWithObject: true});
    if (raw.width !== 2048 || raw.height !== 1024 || raw.channels !== 1)
        throw Error("Unexpected cloud coverage raster dimensions");
    filterPolarClouds(coverage, raw.width, raw.height);
    await Promise.all([
        sharp(coverage, {raw}).webp({ quality: 70, effort: 6 })
            .toFile(path.join(destination, "cloud-coverage.webp")),
        clouds.clone().resize(1024, 512).webp({ quality: 60, effort: 6 })
            .toFile(path.join(destination, "cloud-coverage-orbit.webp"))
    ]);
    // Noise channels are independent data, not a photograph: lossless encoding
    // preserves the periodic atlas and avoids introducing cloud-shape artifacts.
    // Keep the committed PNG bytes stable across Node versions with different zlib builds.
    const noise = sharp(path.join(source, "cloud-noise.png"));
    const atlas = await noise.clone().raw().toBuffer({ resolveWithObject: true });
    const expected = require("../@xyzmaps/harp-earth/src/cloud-noise.ts").generate();
    if (atlas.info.width !== expected.width || atlas.info.height !== expected.height ||
        !atlas.data.equals(expected.data))
        throw Error("Cloud atlas is stale. Run node scripts/build-cloud-noise.cts");
    await noise
        .webp({ lossless: true, effort: 6 })
        .toFile(path.join(destination, "cloud-noise.webp"));
    await writeWindows(output, data, info.width);
    await buildReferences(path.join(destination, "epic"));
    await buildRadiance(path.join(source, "radiance"), path.join(output, "radiance"));
}

async function writeWindows(output: string, data: Buffer, width: number) {
    const size = 1024;
    for (let row = 1; row < 8; row++) {
        for (let col = 0; col < 16; col++) {
            const page = Buffer.allocUnsafe(size * size);
            const x = (col * 512 - 512 + width) % width;
            const y = row * 512 - 512;
            const first = Math.min(size, width - x);
            for (let i = 0; i < size; i++) {
                const start = (y + i) * width;
                data.copy(page, i * size, start + x, start + x + first);
                if (first < size) data.copy(page, i * size + first, start, start + size - first);
            }
            await sharp(page, { raw: { width: size, height: size, channels: 1 } })
                .webp({ quality: 90 })
                .toFile(path.join(output, `${col}-${row}.webp`));
        }
    }
}

// The source encodes square-root intensity. Integrate power before reducing resolution.
function accumulate(
    power: Uint32Array,
    width: number,
    ratio: number,
    pixels: Uint8Array,
    side: number,
    left: number,
    top: number
) {
    for (let y = 0; y < pixels.length / side; y++) {
        const row = Math.floor((top + y) / ratio) * width;
        for (let x = 0; x < side; x++) {
            const v = pixels[y * side + x];
            power[row + Math.floor((left + x) / ratio)] += v * v;
        }
    }
}

function encodePower(power: Uint32Array, ratio: number) {
    const data = Buffer.allocUnsafe(power.length);
    for (let i = 0; i < power.length; i++) data[i] = Math.round(Math.sqrt(power[i]) / ratio);
    return data;
}

async function buildRadiance(input: string, output: string) {
    await fs.mkdir(output, { recursive: true });
    const { radianceCoverage } = require("../@xyzmaps/harp-earth/src/radiance-coverage.ts");
    const width = 8192,
        power = new Uint32Array((width * width) / 2);
    for (let id = 0; id < 160 * 80; id++) {
        if (!(radianceCoverage.charCodeAt(id >>> 3) & (1 << (id & 7)))) continue;
        const x = id % 160,
            y = Math.floor(id / 160);
        const { data, info } = await sharp(path.join(input, x + "-" + y + ".png"))
            .greyscale()
            .raw()
            .toBuffer({ resolveWithObject: true });
        if (info.width !== 512 || info.height !== 512 || info.channels !== 1)
            throw Error("Invalid radiance tile " + id);
        // Ten source pixels per regional texel. The bins straddle source tile boundaries.
        accumulate(power, width, 10, data, 512, x * 512, y * 512);
    }
    const regions = encodePower(power, 10);
    await writeWindows(output, regions, width);
    const globe = new Uint32Array(2048 * 1024);
    accumulate(globe, 2048, 4, regions, width, 0, 0);
    await sharp(encodePower(globe, 4), { raw: { width: 2048, height: 1024, channels: 1 } })
        .webp({ quality: 92 })
        .toFile(path.join(output, "global.webp"));
}
module.exports = { build, filterPolarClouds, accumulate, encodePower };
if (require.main === module)
    build(process.argv[2], process.argv[3]).catch(e => {
        console.error(e);
        process.exitCode = 1;
    });
