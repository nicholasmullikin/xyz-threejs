const { test } = require("node:test") as typeof import("node:test")
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { load } = require("./lib/earth-source.cts") as import("./lib/earth-source.cts").EarthSource
const { parseLens, lensParam, lensProjection } = load<typeof import("../@xyzmaps/harp-earth/src/lens.ts")>("lens")
const { earthDemoUrl } = require("../@xyzmaps/harp-examples/src/earth/embed.cts")

test("a shared lens travels with its pose and never applies to the backdrop", () => {
  const search = "?view=1,2,3,40,5,6&lens=full,800,-1.5,0.25"
  const url = new URL(earthDemoUrl({ search }), "https://example.org")
  const lens = parseLens(url.searchParams.get("lens"))
  assert.ok(lens)
  assert.equal(lensParam(lens), "full,800,-1.5,0.25")
  assert.doesNotMatch(earthDemoUrl({ search, backdrop: true }), /lens=/)
  assert.doesNotMatch(earthDemoUrl({ search: "?lens=iss" }), /lens=/)
  for (const invalid of ["", "full,", "full,-1", "aps,Infinity", "mft,1201", "iss,181", "iss,0,NaN", "full,50,0,5", "full,24,,3", "iss,0,0,0"])
    assert.equal(parseLens(invalid), undefined)
})

test("a rectilinear lens crops the sensor without stretching it", () => {
  const full = { format: "full", focalMm: 50 } as const
  const native = lensProjection(full, 1.5)
  assert.ok(Math.abs(native.horizontal - 39.59775) < 0.0001)
  assert.ok(Math.abs(native.vertical - 26.99147) < 0.0001)
  assert.equal(native.vertical, lensProjection(full, 0.6).vertical)
  assert.equal(native.horizontal, lensProjection(full, 2).horizontal)
  assert.ok(lensProjection({ format: "aps", focalMm: 50 }, 1.5).vertical < native.vertical)
  assert.ok(lensProjection({ format: "full", focalMm: 800 }, 1.5).renderFov < 2)
})

test("ISS rays agree with scripts/iss/pass.py on a 90 degree 1920 × 1080 source", () => {
  const p = lensProjection({ format: "iss" }, 16 / 9)
  const scale = 1080 * Math.tan(p.renderFov * Math.PI / 360)
  for (const [x, y, dx, dy] of [[0,0,0,0], [319.75,179.75,924.573,519.756], [201,100,455.054,226.395], [0,150,0,318.972]]) {
    const [u, v] = p.uv(x / 320, y / 180)
    assert.ok(Math.abs((u - 0.5) * scale * 16 / 9 - dx) < 0.001)
    assert.ok(Math.abs((v - 0.5) * scale - dy) < 0.001)
  }
})

test("rolled shots keep their center and all four corners within the source", () => {
  for (const aspect of [0.45, 1, 16 / 9, 3]) {
    for (const roll of [-160, -90, 0, 3, 45]) {
      const p = lensProjection({ format: "iss", roll }, aspect)
      assert.deepEqual(p.uv(0, 0), [0.5, 0.5])
      for (const x of [1, -1]) for (const y of [1, -1])
        assert.ok(p.uv(x, y).every(n => n > -1e-10 && n < 1 + 1e-10))
    }
  }
})

test("calibrated radial optics round trip through a shared view and the actual warp", () => {
  for (const radial of [-0.18, 0, 0.18]) {
    const lens = parseLens(lensParam({ format: "full", focalMm: 32, radial, roll: 24 }))
    assert.ok(lens && lens.format === "full")
    assert.equal(lens.radial, radial)
    const p = lensProjection(lens, 1.5)
    const tan = Math.tan(p.renderFov * Math.PI / 360)
    for (const [x, y] of [[0,0], [1,1], [-0.5,0.7]]) {
      const [u, v] = p.uv(x, y)
      const [a, b] = p.project((2*u-1)*tan*1.5, (2*v-1)*tan)
      assert.ok(Math.hypot(a-x,b-y) < 1e-7)
    }
  }
  assert.equal(parseLens("full,50,0,0,0.2"), undefined)
})
