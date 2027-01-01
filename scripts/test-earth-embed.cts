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
    nightDetail: "facilities", nightImagery: "radiance",
  })
  assert.match(earthDemoUrl({ backdrop: true }), /[?&]backdrop=1/)
})

test("the embedded viewer can opt out of automatic compression", () => {
  assert.match(earthDemoUrl({ search: "?texture_cache=off" }), /[?&]texture_cache=off/)
  assert.doesNotMatch(earthDemoUrl({ search: "?texture_cache=bad" }), /texture_cache/)
})

test("mapped lamps honor explicit overrides without forcing a device default into the URL", () => {
  const params = (search: string) =>
    new URL(earthDemoUrl({ fullWindow: true, search }), "https://example.org").searchParams
  for (const value of ["0", "1"]) {
    const query = params("?lamps=" + value)
    assert.equal(query.get("lamps"), value)
    assert.equal(query.get("nightImagery"), "radiance")
  }
  for (const search of ["", "?lamps=off", "?lamps=2"]) assert.equal(params(search).has("lamps"), false)
})

test("only the explicit forecast option requests live weather", () => {
  assert.match(earthDemoUrl({ search: "?cloud=forecast" }), /[?&]cloud=forecast/)
  assert.doesNotMatch(earthDemoUrl({ search: "?cloud=forecast2" }), /cloud=/)
  assert.doesNotMatch(earthDemoUrl(), /cloud=/)
})

test("facility lighting defaults to the full viewer and respects explicit opt-outs", () => {
  assert.doesNotMatch(earthDemoUrl({fullWindow:true,backdrop:true}), /nightDetail|nightImagery/)
  assert.doesNotMatch(earthDemoUrl({fullWindow:true,search:"?nightDetail=city"}), /facilities|radiance/)
  assert.doesNotMatch(earthDemoUrl({fullWindow:true,search:"?nightImagery=local"}), /facilities|radiance/)
  const search = "?nightDetail=facilities&nightImagery=radiance"
  assert.match(earthDemoUrl({ search }), /nightImagery=radiance/)
  assert.doesNotMatch(earthDemoUrl({ search, backdrop:true }), /nightImagery=/)
  assert.doesNotMatch(earthDemoUrl({ search:"?nightImagery=radiance" }), /nightImagery=/)
  assert.match(earthDemoUrl({ search }), /nightDetail=facilities/)
  assert.doesNotMatch(earthDemoUrl({ search, backdrop:true }), /nightDetail=/)
})
