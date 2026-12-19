const { test } = (require("node:test") as typeof import("node:test"))
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { earthDemoUrl } = require("../@xyzmaps/harp-examples/src/earth/embed.cts")

test("share links can change the view but cannot supply credentials or enable the backdrop", () => {
  const url = new URL(earthDemoUrl({
    search: "?view=1,2,3,40,5,6&cloud=99&mapbox_token=wrong&google_maps_key=wrong&backdrop=1",
    fullWindow: true,
    mapboxToken: "host",
  }), "https://example.org/demo/")
  assert.equal(url.pathname, "/demo/rendering_globe-atmosphere.html")
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    view: "1,2,3,40,5,6", reflection: "auto", mapbox_token: "host",
  })
  assert.match(earthDemoUrl({ backdrop: true }), /[?&]backdrop=1/)
})

test("the embedded viewer can opt out of automatic compression", () => {
  assert.match(earthDemoUrl({ search: "?texture_cache=off" }), /[?&]texture_cache=off/)
  assert.doesNotMatch(earthDemoUrl({ search: "?texture_cache=bad" }), /texture_cache/)
})

test("only the explicit forecast option requests live weather", () => {
  assert.match(earthDemoUrl({ search: "?cloud=forecast" }), /[?&]cloud=forecast/)
  assert.doesNotMatch(earthDemoUrl({ search: "?cloud=forecast2" }), /cloud=/)
  assert.doesNotMatch(earthDemoUrl(), /cloud=/)
})
