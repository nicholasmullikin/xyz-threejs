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

test("ISS registrations cover the comparison window in original JPEG coordinates", () => {
  const views: typeof import("../@xyzmaps/harp-examples/src/earth/astronauts.json") =
    require("../@xyzmaps/harp-examples/src/earth/astronauts.json")
  assert.equal(new Set(views.map(v => v.id)).size, views.length)
  for (const view of views) {
    assert.match(view.id, /^ISS\d{3}-E-\d+$/)
    assert.ok(Number.isFinite(Date.parse(view.utc)))
    if (!view.matrix) continue
    assert.ok(view.error <= 180 && view.km > 0)
    const [a,b,c,d,e,f] = view.matrix
    for (const x of [-1,1]) for (const y of [-1,1]) {
      const east = x * view.km * 500 - e, south = y * view.km * 500 * 480 / 854 - f
      const u = (d * east - c * south) / (a * d - b * c)
      const v = (a * south - b * east) / (a * d - b * c)
      assert.ok(u >= 0 && u < 4256 && v >= 0 && v < 2832, view.id)
    }
  }
})

test("Every paired city keeps a mapped landmark close to the center of its crop", () => {
  const views: typeof import("../@xyzmaps/harp-examples/src/earth/astronauts.json") =
    require("../@xyzmaps/harp-examples/src/earth/astronauts.json")
  const checks: Record<string, number[]> = require("./fixtures/epic/iss-landmarks.json")
  const meters = 6378137 * Math.PI / 180
  assert.equal(views.filter(view => view.matrix).length, Object.keys(checks).length)
  for (const view of views) {
    if (!view.matrix) continue
    const [x, y, lon, lat] = checks[view.id]
    const east = (lon - view.lon) * meters * Math.cos(view.lat * Math.PI / 180)
    const south = (view.lat - lat) * meters
    const [a, b, c, d, e, f] = view.matrix
    const error = Math.hypot(a * x + c * y + e - east, b * x + d * y + f - south)
    assert.ok(error < 250, view.id + " displaced landmark")
    assert.ok(Math.abs(east) < view.km * 300 && Math.abs(south) < view.km * 170, view.id + " missed city")
  }
})
