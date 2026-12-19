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
    const size = 1024;
    for (let row = 1; row < 8; row++) {
        for (let col = 0; col < 16; col++) {
            const page = Buffer.allocUnsafe(size * size);
            const x = (col * 512 - 512 + info.width) % info.width;
            const y = row * 512 - 512;
            const first = Math.min(size, info.width - x);
            for (let i = 0; i < size; i++) {
                const start = (y + i) * info.width;
                data.copy(page, i * size, start + x, start + x + first);
                if (first < size) data.copy(page, i * size + first, start, start + size - first);
            }
            await sharp(page, { raw: { width: size, height: size, channels: 1 } })
                .webp({ quality: 90 })
                .toFile(path.join(output, `${col}-${row}.webp`));
        }
    }
}
module.exports = { build, filterPolarClouds };
if (require.main === module)
    build(process.argv[2], process.argv[3]).catch(e => {
        console.error(e);
        process.exitCode = 1;
    });
