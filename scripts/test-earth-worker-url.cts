const { test } = (require("node:test") as typeof import("node:test"))
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { load } = (require("./lib/earth-source.cts") as import("./lib/earth-source.cts").EarthSource)
const { earthWorkerUrl } = load<typeof import("../@xyzmaps/harp-earth/src/worker-url.ts")>("worker-url")
test("workers use a validated build-pinned URL and support old HTML", () => {
  const previous = global.document
  try {
    delete (global as Record<string, unknown>).document
    assert.equal(earthWorkerUrl("earth-decoder"), "earth-decoder.bundle.js")
    ;(global as Record<string, unknown>).document = { querySelector: (selector: string) => {
      assert.equal(selector, 'meta[name="earth-worker-earth-decoder"]')
      return { content: "earth-decoder.123456abcdef.js" }
    } }
    assert.equal(earthWorkerUrl("earth-decoder"), "earth-decoder.123456abcdef.js")
    global.document.querySelector = () => ({ content: "https://example.com/worker.js" })
    assert.equal(earthWorkerUrl("earth-decoder"), "earth-decoder.bundle.js")
    assert.throws(() => earthWorkerUrl('../unsafe'), /Invalid/)
  } finally {
    if (previous === undefined) delete (global as Record<string, unknown>).document
    else global.document = previous
  }
})
