const test = (require("node:test") as typeof import("node:test"))
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { align, compare } = require("./lib/earth-photo-diff.cts") as import("./lib/earth-photo-diff.cts").PhotoDiff
test("EPIC comparison ignores space, measures signed globe color and detects flat frames", () => {
  const photo = Buffer.alloc(1080 * 1080 * 3, 100)
  const { reference, radius } = align(
    photo,
    { focal: 3409, distance: 46378137 },
    1452314,
  )
  assert.equal(reference[0], 0)
  const render = Buffer.alloc(photo.length, 100)
  assert.equal(compare(reference, render, radius).metrics.pixelMAE, 0)
  for (let i = 0; i < render.length; i += 3) render[i] += 30
  const { metrics } = compare(reference, render, radius)
  assert.deepEqual(metrics.rgbBias, [30, 0, 0])
  assert.equal(metrics.blockMAE, 10)
  assert.equal(metrics.contrast, 0)
  assert.equal(metrics.centerBias, 6.38)
  assert.equal(metrics.rimBias, 6.38)
})
test("EPIC projection uses each photograph's fitted disc", () => {
  const photo = Buffer.alloc(1080 * 1080 * 3)
  photo.fill(255, (539 * 1080 + 541) * 3, (539 * 1080 + 542) * 3)
  const { reference } = align(photo, { focal: 3409, distance: 46378137 },
    1537597, [541, 539, 411])
  assert.equal(reference[(540 * 1080 + 540) * 3], 255)
})
