const test = (require("node:test") as typeof import("node:test")),
  assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { load } = (require("./lib/earth-source.cts") as import("./lib/earth-source.cts").EarthSource)
const noise = load<typeof import("../@xyzmaps/harp-earth/src/cloud-noise.ts")>("cloud-noise"),
  { renderBudget } = load<typeof import("../@xyzmaps/harp-earth/src/cloud-model.ts")>("cloud-model")
test("cloud volume is periodic across all three axes", () => {
  for (const fn of [noise.value, noise.worley])
    for (const p of [
      [0.13, 1.89, 3.07],
      [-0.25, 2.13, 0.41],
    ] as const) {
      const expected = fn(p[0], p[1], p[2], 4)
      for (let axis = 0; axis < 3; axis++) {
        const wrapped: [number, number, number] = [...p]
        wrapped[axis] += 4
        assert.ok(Math.abs(fn(...wrapped, 4) - expected) < 1e-10)
      }
    }
})
test("atlas gutters wrap within each slice without leaking adjacent slices", () => {
  const { width, data } = noise.generate(),
    { SIZE, TILES, STRIDE } = noise
  const pixel = (z: number, x: number, y: number) => {
    const i =
      ((Math.floor(z / TILES) * STRIDE + y + 1) * width +
        (z % TILES) * STRIDE +
        x +
        1) *
      4
    return data.subarray(i, i + 4)
  }
  for (const z of [0, 7, 8, 31, 63])
    for (let i = 0; i < SIZE; i++) {
      assert.deepEqual(pixel(z, -1, i), pixel(z, SIZE - 1, i))
      assert.deepEqual(pixel(z, SIZE, i), pixel(z, 0, i))
      assert.deepEqual(pixel(z, i, -1), pixel(z, i, SIZE - 1))
      assert.deepEqual(pixel(z, i, SIZE), pixel(z, i, 0))
    }
})
test("cloud work remains bounded as display resolution and pixel ratio grow", () => {
  for (const [name, limit] of [
    ["low", 130000],
    ["balanced", 260000],
    ["high", 560000],
  ] as const)
    for (const [w, h] of [
      [1, 1],
      [1100, 750],
      [3840, 2160],
      [7680, 4320],
    ] as const) {
      const b = renderBudget(w, h, name)
      assert.ok(b.width >= 1 && b.height >= 1)
      assert.ok(b.width * b.height <= limit)
      assert.ok(b.steps <= 64)
    }
  assert.equal(renderBudget(1100, 750, "high", false).lowResolution, false)
  assert.equal(renderBudget(1100, 750, "high", false).steps, 24)
})

test("motion caps large volumes once and leaves small or custom budgets alone", () => {
  const moving = renderBudget(2493, 1367, "high", true, undefined, 1, true)
  const settled = renderBudget(2493, 1367, "high")
  assert.ok(moving.width * moving.height <= 420000)
  assert.ok(settled.width * settled.height > 550000)
  assert.equal(moving.steps, settled.steps)
  for (const scale of [0.8, 0.65, 0.5]) {
    assert.deepEqual(renderBudget(2493, 1367, "high", true, undefined, scale, true),
      renderBudget(2493, 1367, "high", true, undefined, scale))
  }
  assert.deepEqual(renderBudget(640, 480, "high", true, undefined, 1, true),
    renderBudget(640, 480, "high"))
  const limit = { pixels: 500000, steps: 32 }
  assert.deepEqual(renderBudget(2493, 1367, "high", true, limit, 1, true),
    renderBudget(2493, 1367, "high", true, limit))
})
