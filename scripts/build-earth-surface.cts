// One-time asset preparation. Run with the original NASA worldColour.5400x2700.jpg.
// Normal builds use the committed textures and need no external inputs.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { createHash }: typeof import("node:crypto") = require("node:crypto")
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const path: typeof import("node:path") = require("node:path")
const sharp: typeof import("sharp") = require("sharp")
const { example } = require("./lib/earth-source.cts")

function repairArctic(rgb: Uint8Array, width: number) {
  const height = width / 2
  // The source has a bright strip along 180° E in its northern 3.6%.
  // Bridge 1.5 km around the wrap, accounting for converging meridians.
  for (let y = 0; y < Math.ceil(height * 0.036); y++) {
    const circumference = 40075 * Math.sin(Math.PI * (y + 0.5) / height)
    const start = width - 1 - Math.ceil(1.5 * width / circumference)
    const count = width + 1 - start
    for (let c = 0; c < 3; c++) {
      const offset = y * width * 3 + c
      const left = rgb[offset + 3 * start], right = rgb[offset + 3]
      for (let i = 1; i < count; i++) {
        rgb[offset + 3 * ((start + i) % width)] = Math.round(left + (right - left) * i / count)
      }
    }
  }
  // The sampler clamps the first row all the way to the pole.
  for (let c = 0; c < 3; c++) {
    let sum = 0
    for (let x = c; x < width * 3; x += 3) sum += rgb[x]
    for (let x = c; x < width * 3; x += 3) rgb[x] = Math.round(sum / width)
  }
}

async function build(file: string) {
  const dir = path.join(example, "resources/background")
  const source = await fs.readFile(file)
  const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")
  assert.equal(hash(source), "3e062d96fb926346feb0e34b1f16b2f291e1acff4e022d121e640c589f4cbd1a")
  const relief = path.join(dir, "surface-relief.webp")
  const alpha = await sharp(relief).extractChannel(3).raw().toBuffer()
  assert.equal(hash(alpha), "73dcdc85e5956213bd1438729863565f2d1a5b707283b9dee5d2013fab26c45f")
  const settings = { quality: 80, effort: 6 }
  for (const [width, suffix] of [[1024, "-medium"], [2048, "-2k"], [4096, ""]] as const) {
    const { data, info: raw } = await sharp(source).resize(width, width / 2)
      .raw().toBuffer({ resolveWithObject: true })
    repairArctic(data, width)
    const surface = sharp(data, { raw })
    await surface.clone().webp(settings).toFile(path.join(dir, "surface" + suffix + ".webp"))
    if (width === 4096) {
      const result = await surface.joinChannel(alpha, { raw: { width, height: width / 2, channels: 1 } })
        .webp(settings).toBuffer()
      assert.deepEqual(await sharp(result).extractChannel(3).raw().toBuffer(), alpha)
      await fs.writeFile(relief, result)
    }
  }
}
build(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1 })
