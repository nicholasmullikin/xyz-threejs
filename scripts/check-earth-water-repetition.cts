// Measure spatial correlation at the old 125 m deep-ocean texture period.
// Both fields sample the production slope spectrum with the same pixel footprint.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const { load } = require("./lib/earth-source.cts")
const {
  installProbe,
  previewURL,
  reportFailure,
} = require("./lib/earth-browser.cts")

function compare({ groups, spectrum, size }: {groups: string; spectrum: number[]; size: number}) {
  const { THREE, map } = window.probe
  const renderer = map.renderer
  const width = 512,
    height = 64
  const field = new THREE.DataTexture(
    new Uint8Array(spectrum),
    size,
    size,
    THREE.RGBAFormat,
  )
  field.wrapS = field.wrapT = THREE.RepeatWrapping
  field.minFilter = field.magFilter = THREE.LinearFilter
  field.needsUpdate = true
  const material = new THREE.ShaderMaterial({
    uniforms: {
      field: { value: field },
      old: { value: false },
      origin: { value: new THREE.Vector3() },
    },
    vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `precision highp float;
      uniform sampler2D field; uniform bool old; uniform vec3 origin;
      const float cloudTime=30.;
      ${groups}
      void main(){
        vec2 uv=gl_FragCoord.xy/64.,drift=cloudTime*vec2(.011,.003);
        vec3 p=origin+vec3(uv*.125,0.);
        vec2 slopes=old ? (texture2D(field,uv+drift).rg-.5)*.37+
            (texture2D(field,uv*2.-drift*1.7).ba-.5)*.21 :
            gravityWaveSlopes(field,uv,drift,waveGroupPhase(p),vec2(.37,.21));
        gl_FragColor=vec4(.5+2.*slopes,0.,1.);
      }`,
    depthTest: false,
    depthWrite: false,
  })
  const geometry = new THREE.PlaneGeometry(2, 2),
    scene = new THREE.Scene()
  const quad = new THREE.Mesh(geometry, material)
  quad.frustumCulled = false
  scene.add(quad)
  const target = new THREE.WebGLRenderTarget(width, height)
  const previous = renderer.getRenderTarget()
  function correlation(old: boolean) {
    material.uniforms.old.value = old
    renderer.setRenderTarget(target)
    renderer.render(scene, map.camera)
    const pixels = new Uint8Array(width * height * 4)
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
    let xx = 0,
      yy = 0,
      xy = 0,
      sx = 0,
      sy = 0,
      count = 0
    for (let row = 0; row < height; row++)
      for (let col = 0; col < width - 64; col++) {
        const i = (row * width + col) * 4,
          x = pixels[i],
          y = pixels[i + 64 * 4]
        sx += x
        sy += y
        xx += x * x
        yy += y * y
        xy += x * y
        count++
      }
    return (
      (xy - (sx * sy) / count) /
      Math.sqrt((xx - (sx * sx) / count) * (yy - (sy * sy) / count))
    )
  }
  try {
    return [
      [6378, 0, 0],
      [0, -6378, 0],
      [2700, 3400, 4700],
    ].map(xyz => {
      material.uniforms.origin.value.fromArray(xyz)
      return { before: correlation(true), after: correlation(false) }
    })
  } finally {
    renderer.setRenderTarget(previous)
    field.dispose()
    geometry.dispose()
    material.dispose()
    target.dispose()
  }
}
;(async () => {
  const { SIZE, makeSlopes }: typeof import("../@xyzmaps/harp-earth/src/ocean-spectrum") = load("ocean-spectrum")
  const job = makeSlopes()
  let step
  do {
    step = job.next()
  } while (!step.done)
  const browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  })
  try {
    const page = await browser.newPage()
    await installProbe(page)
    await page.goto(previewURL + "/harp/rendering_globe-atmosphere.html", {
      waitUntil: "domcontentloaded",
    })
    await page.waitForFunction(() => window.probe?.map?.earth)
    const results = await page.evaluate(compare, {
      groups: load("water-wave-groups").glsl,
      spectrum: Array.from(step.value),
      size: SIZE,
    })
    console.log(results)
    for (const { before, after } of results) {
      assert(before > 0.99)
      assert(Math.abs(after) < 0.75)
    }
  } finally {
    await browser.close()
  }
})().catch(reportFailure)
