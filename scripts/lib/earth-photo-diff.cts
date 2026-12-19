const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const size = 1080
const earth = 6378137
function align(photo: { subarray: (arg0: number, arg1: number) => ArrayLike<number> }, { distance, focal }: { distance: number; focal: number }, km: number, [cx, cy, limb] = [542, 542, 433]) {
  const reference = Buffer.alloc(size * size * 3)
  const q = earth / (km * 1000)
  const radius = (focal * earth) / Math.sqrt(distance ** 2 - earth ** 2)
  assert.ok(
    radius > 400 && radius < 530,
    "Globe does not fit the comparison frame",
  )
  // Intersect the viewer ray with the globe, then project the same surface
  // angle into EPIC's much more distant camera.
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = x - 539.5,
        dy = y - 539.5,
        r = Math.hypot(dx, dy)
      if (r > radius) continue
      const a = Math.atan(r / focal)
      const theta = Math.asin(Math.min(1, (distance * Math.sin(a)) / earth)) - a
      const scale =
        (limb * Math.sin(theta) * Math.sqrt(1 - q * q)) /
        (1 - q * Math.cos(theta)) /
        r
      const i =
        (Math.round(cy + dy * scale) * size + Math.round(cx + dx * scale)) * 3
      reference.set(photo.subarray(i, i + 3), (y * size + x) * 3)
    }
  return { reference, radius }
}
function compare(photo: ArrayLike<number>, render: ArrayLike<number>, radius: number) {
  assert.equal(photo.length, size * size * 3)
  assert.equal(render.length, photo.length)
  const bias = [0, 0, 0]
  let rim = 0,
    rimCount = 0,
    center = 0,
    centerCount = 0,
    intensity = 0,
    squared = 0
  const heat = Buffer.alloc(photo.length)
  let count = 0,
    total = 0,
    coarse = 0
  for (let y = 0; y < size; y += 36)
    for (let x = 0; x < size; x += 36) {
      const sum = [0, 0, 0]
      let n = 0
      for (let v = y; v < y + 36; v++)
        for (let u = x; u < x + 36; u++) {
          const r = Math.hypot(u - 539.5, v - 539.5) / radius
          if (r > 0.98) continue
          const i = (v * size + u) * 3
          let error = 0
          for (let c = 0; c < 3; c++) {
            const d = render[i + c] - photo[i + c]
            sum[c] += d
            error += Math.abs(d) / 3
            bias[c] += d
          }
          const luma = (p: ArrayLike<number>) =>
            0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]
          const value = luma(render),
            delta = value - luma(photo)
          intensity += value
          squared += value * value
          if (r < 0.5) {
            center += delta
            centerCount++
          }
          if (r > 0.85) {
            rim += delta
            rimCount++
          }
          total += error
          heat[i] = Math.min(255, Math.round(error * 3))
          heat[i + 1] = Math.max(0, Math.min(255, Math.round(error * 3 - 115)))
          n++
        }
      count += n
      coarse += sum.reduce((s, v) => s + Math.abs(v), 0) / 3
    }
  const round = (n: number) => Math.round((n / count) * 100) / 100
  return {
    heat,
    metrics: {
      pixelMAE: round(total),
      blockMAE: round(coarse),
      rgbBias: bias.map(round),
      centerBias: +(center / centerCount).toFixed(2),
      rimBias: +(rim / rimCount).toFixed(2),
      contrast: +Math.sqrt(
        Math.max(0, squared / count - (intensity / count) ** 2),
      ).toFixed(2),
    },
  }
}
const photoDiff = { align, compare }
export type PhotoDiff = typeof photoDiff
module.exports = photoDiff
