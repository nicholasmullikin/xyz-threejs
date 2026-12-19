const { test } = (require("node:test") as typeof import("node:test")), assert: typeof import("node:assert/strict") = require("node:assert/strict"), path = (require("node:path") as typeof import("node:path")), { pathToFileURL } = (require("node:url") as typeof import("node:url"))
const { source, sourceRequire, load } = require("./lib/earth-source.cts")
async function raster() { return import(pathToFileURL(path.join(source, "road-raster.ts")).href) }
async function fixture() {
  const { default: Pbf } = await import(sourceRequire.resolve("pbf")), p = new Pbf()
  p.writeMessage(3, (_: null, layer: import("pbf").default) => {
    layer.writeStringField(1, "transportation"); layer.writeVarintField(15, 2); layer.writeVarintField(5, 4096)
    for (const [id, row, tags] of [[1, 512, [0, 0]], [2, 1024, [0, 1]], [3, 2048, [0, 0, 1, 2]], [4, 3072, [0, 0, 2, 3]]] as [number, number, number[]][])
      layer.writeMessage(2, (_: null, feature: import("pbf").default) => {
        feature.writeVarintField(1, id); feature.writeVarintField(3, 2); feature.writePackedVarint(2, tags)
        const zz = (n: number) => (n << 1) ^ (n >> 31)
        feature.writePackedVarint(4, [9, zz(64), zz(row), 10, zz(3968), zz(0)])
      }, null)
    for (const key of ["class", "brunnel", "lit"]) layer.writeStringField(3, key)
    for (const value of ["primary", "path", "tunnel", "no"]) layer.writeMessage(4, (_: null, v: import("pbf").default) => v.writeStringField(1, value), null)
  }, null)
  return p.finish().buffer
}
test("road raster keeps major mapped roads and rejects tunnels, unlit and paths", async () => {
  const { rasterRoads, roadStrength } = await raster()
  assert.ok(roadStrength({ class: "primary", lit: "yes" }) > roadStrength({ class: "primary" }))
  assert.equal(roadStrength({ class: "primary", surface: "unpaved" }), 0)
  assert.equal(roadStrength({ class: "primary", brunnel: "bridge" }), 0)
  const { mask, features } = rasterRoads(await fixture())
  assert.equal(features, 1); assert.ok(mask.subarray(31*256,34*256).some(Boolean))
  // The line at 512/4096 is exactly between the centers of rows 31 and 32.
  assert.ok(mask[31*256 + 128] > 0)
  assert.equal(mask[31*256 + 128], mask[32*256 + 128])
  assert.equal(mask.subarray(63*256,66*256).some(Boolean), false)
  assert.equal(mask.subarray(127*256,130*256).some(Boolean), false)
  assert.equal(mask.subarray(191*256,194*256).some(Boolean), false)
})
test("optional roads load only at night and dispose their bounded mask", async (t: import("node:test").TestContext) => {
  let now=100
  t.mock.method(performance,"now",()=>now)
  const THREE = sourceRequire("three"), { createRoads } = load("roads")
  const previous = { Worker: global.Worker, fetch: global.fetch, document: global.document }
  let calls=0, terminated=0
  ;(global as Record<string, unknown>).document = { hidden: false, baseURI: "https://example.test/harp/earth.html" }
  ;(global as Record<string, unknown>).Worker = class {
    declare onmessage: (e: unknown) => void
    postMessage({ id }: {id: number}) { queueMicrotask(() => this.onmessage({ data: { id, mask: new Uint8Array(256*256).fill(id<=9?3:7), features: 1 } })) }
    terminate() { terminated++ }
  }
  ;(global as Record<string, unknown>).fetch = async (url: string) => { calls++; return url.endsWith("/planet") ? { ok:true, json:async()=>({tiles:["https://tiles.test/{z}/{x}/{y}"]}) } : { ok:true, arrayBuffer:async()=>new ArrayBuffer(1) } }
  try {
    const map={ target:{latitude:0,longitude:0,altitude:undefined as number | undefined},camera:{position:new THREE.Vector3(6378137+2000,0,0)},renderer:{capabilities:{maxTextures:16,isWebGL2:false,maxTextureSize:2048}},update(){} }
    const sky={uniforms:{sunDirection:{value:new THREE.Vector3(1,0,0)},roadAtlas:{value:null as import("three").DataTexture | null},fallbackRoadUv:{value:new THREE.Vector4()},fallbackRoadHeight:{value:0}, roadFade:{} as {value:number}, previousRoadUv:{} as {value:import("three").Vector4}}}, env={uniforms:{lightsEnabled:{value:1}}}
    const roads=createRoads(THREE,map,sky,env)
    roads.update("a"); assert.equal(calls,0)
    roads.setEnabled(true); roads.update("a"); assert.equal(calls,0)
    const material={defines:{EARTH_DETAIL_SLOTS:4, EARTH_STYLIZED_ROADS: undefined as number | undefined},userData:{},uniforms:{roadAtlas:{value:null as import("three").DataTexture | null},roadUv:{value:new THREE.Vector4()}, roadFade:{} as {value:number}, previousRoadUv:{} as {value:import("three").Vector4}, roadScale:{} as {value:import("three").Vector4}}}
    roads.bind(material,{level:14,column:8192,row:8192})
    map.target.altitude=330; sky.uniforms.sunDirection.value.x=-1; roads.update("a")
    assert.equal(sky.uniforms.fallbackRoadHeight.value,.33)
    for(let i=0;i<40 && !roads.stats.active;i++) await new Promise(resolve=>setTimeout(resolve,0))
    assert.equal(roads.stats.active,true); assert.equal(roads.stats.requests,9); assert.equal(roads.stats.cache,9)
    assert.equal(sky.uniforms.roadAtlas.value,material.uniforms.roadAtlas.value)
    assert.equal(material.uniforms.roadFade,sky.uniforms.roadFade)
    roads.update("a")
    assert.equal(material.uniforms.roadFade.value,0)
    now+=200
    roads.update("a")
    assert.ok(material.uniforms.roadFade.value>0 && material.uniforms.roadFade.value<.15)
    for(let i=0;i<8;i++){now+=50; roads.update("a")}
    assert.equal(material.uniforms.roadFade.value,1)
    const uv=sky.uniforms.fallbackRoadUv.value
    assert.ok(uv.z>0 && uv.w>0)
    assert.ok(Math.abs((.5-uv.x)*uv.z+.5-material.uniforms.roadUv.value.z)<1e-6)
    assert.ok(Math.abs((.5-uv.y)*uv.w+.5-material.uniforms.roadUv.value.w-material.uniforms.roadUv.value.y)<1e-6)
    assert.equal(calls,10, "one shared metadata request plus nine tiles")
    assert.equal(material.defines.EARTH_STYLIZED_ROADS,1, "visible materials bind when the atlas arrives"); assert.equal(material.defines.EARTH_DETAIL_SLOTS,3)
    roads.bind(material,{level:14,column:8192,row:8192},4)
    assert.equal(material.defines.EARTH_DETAIL_SLOTS,4, "spare sampler retains all imagery slots")
    // Move to the coarser mask and reverse before the blend has finished.
    const original=material.uniforms.roadAtlas.value
    let released=false
    original!.addEventListener("dispose",()=>{released=true})
    map.camera.position.x=6378137+7000
    roads.update("a")
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(roads.stats.uploads,2)
    assert.equal(released,true)
    const image=material.uniforms.roadAtlas.value!.image
    assert.deepEqual([image.width,image.height],[768,1536])
    assert.equal(image.data![0],7)
    assert.equal(image.data![768*768],3)
    assert.equal(material.uniforms.previousRoadUv,sky.uniforms.previousRoadUv)
    const old=material.uniforms.previousRoadUv.value
    assert.deepEqual(old.toArray(),[2,2,-1/3,-1/3])
    assert.deepEqual(material.uniforms.roadScale.value.toArray(),[1,.5,1,.5])
    assert.equal(material.uniforms.roadFade.value,0)
    map.camera.position.x=6378137+2000
    roads.update("a")
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(roads.stats.uploads,2)
    for(let i=0;i<10;i++){now+=50; roads.update("a")}
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(roads.stats.uploads,3)
    assert.equal(calls,19,"reversal reuses cached fine tiles")
    const reverse=material.uniforms.roadAtlas.value!.image
    assert.equal(reverse.height,1536)
    assert.equal(reverse.data![768*768],7)
    roads.setEnabled(false); roads.bind(material,{level:14,column:8192,row:8192})
    assert.equal(material.defines.EARTH_STYLIZED_ROADS,undefined); assert.equal(material.defines.EARTH_DETAIL_SLOTS,4)
    assert.equal(sky.uniforms.roadAtlas.value,null)
    assert.equal(material.uniforms.roadFade.value,0)
    assert.equal(uv.z,0)
    assert.equal(roads.stats.cache,0); assert.equal(terminated,1); roads.dispose()
  } finally { for(const [k,v] of Object.entries(previous)) if(v===undefined)delete (global as Record<string, unknown>)[k]; else (global as Record<string, unknown>)[k]=v }
})
test("hiding or disabling roads aborts in-flight work without starting a worker", async () => {
  const THREE = sourceRequire("three"), { createRoads } = load("roads")
  const previous = { Worker: global.Worker, fetch: global.fetch, document: global.document }
  let aborted=0, workers=0
  const listeners: Record<string, () => void>={}
  ;(global as Record<string, unknown>).document={hidden:false,baseURI:"https://example.test/harp/earth.html",addEventListener:(name: string | number,fn: () => void)=>{listeners[name]=fn},removeEventListener:(name: string | number)=>{delete listeners[name]}}
  ;(global as Record<string, unknown>).Worker=class { constructor() { workers++ } terminate() {} }
  ;(global as Record<string, unknown>).fetch=(url: string,{signal}: RequestInit)=>url.endsWith("/planet")
    ? Promise.resolve({ok:true,json:async()=>({tiles:["https://tiles.test/{z}/{x}/{y}"]})})
    : new Promise((resolve,reject)=>signal!.addEventListener("abort",()=>{aborted++;reject(new Error("cancelled"))},{once:true}))
  try {
    const map={target:{latitude:0,longitude:0},camera:{position:new THREE.Vector3(6380137,0,0)},renderer:{capabilities:{maxTextures:16}},update(){}}
    const roads=createRoads(THREE,map,{uniforms:{sunDirection:{value:new THREE.Vector3(-1,0,0)}}},{uniforms:{lightsEnabled:{value:1}}})
    roads.setEnabled(true);roads.update("a")
    for(let i=0;i<20 && roads.stats.requests<3;i++) await new Promise(resolve=>setTimeout(resolve,0))
    assert.equal(roads.stats.requests,3)
    ;(global.document as {hidden: boolean}).hidden=true;listeners.visibilitychange()
    await new Promise(resolve=>setTimeout(resolve,0))
    assert.equal(aborted,3);assert.equal(workers,0);assert.equal(roads.stats.active,false);assert.equal(roads.stats.enabled,true)
    roads.setEnabled(false);assert.equal(listeners.visibilitychange,undefined)
    roads.dispose()
  } finally { for(const [k,v] of Object.entries(previous)) if(v===undefined)delete (global as Record<string, unknown>)[k]; else (global as Record<string, unknown>)[k]=v }
})

test("regional lights respect tile ownership and all exterior building rings", async () => {
  const { regionalLights } = await import(pathToFileURL(path.join(source, "regional-light-points.ts")).href)
  const ring = (x: number,y: number,w: number) => [[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]].map(([x,y])=>({x,y}))
  const layer = <T,>(features: T[]) => ({length: features.length, feature: (i: number) => features[i]})
  const road = (brunnel: string) => ({extent:4096,type:2,properties:{class:"primary",brunnel},loadGeometry:()=>[[{x:-100,y:200},{x:4200,y:200}]]})
  const layers = {transportation:layer([road("bridge"),road("tunnel")]),building:layer([{
    extent:4096,type:3,properties:{},loadGeometry:()=>[ring(200,300,200),ring(700,800,160),ring(220,320,90).reverse()]
  }])}
  const sample=regionalLights(layers,{z:13,x:1400,y:3200})
  assert.ok(sample.counts[0]>0)
  assert.deepEqual(sample.counts.slice(1),[4,0])
  for(let i=0;i<sample.points.length;i+=4)assert.ok(sample.points[i]>=0 && sample.points[i]<1)
  assert.deepEqual(regionalLights(layers,{z:13,x:1400,y:3200}),sample)
})

test("road light variation survives line reversal, segmentation and tile clipping", async () => {
  const { regionalLights } = await import(pathToFileURL(path.join(source, "regional-light-points.ts")).href)
  const points = (x: number, vertices: number[], brunnel?: string | undefined) => {
    const line = vertices.map((px) => ({x:px,y:1024}))
    const f = {extent:4096,type:2,properties:{class:"primary",brunnel},loadGeometry:()=>[line]}
    const result = regionalLights({transportation:{length:1,feature:()=>f}}, {z:13,x,y:3200})
    return Array.from<number>(result.points).filter((_,i)=>i%4===0).sort((a,b)=>a-b)
  }
  const left = points(1400,[0,4096])
  assert.deepEqual(left,points(1400,[4096,2048,128,0]))
  assert.deepEqual(left,points(1400,[-128,4224]))
  const road=[...left,...points(1401,[0,4096]).map((x)=>x+1)]
  const gaps=road.slice(1).map((x,i)=>x-road[i])
  assert.ok(Math.max(...gaps)>2*Math.min(...gaps))
  const bridge=points(1400,[0,4096],"bridge")
  const bridgeGaps=bridge.slice(1).map((x,i)=>x-bridge[i])
  assert.ok(Math.max(...bridgeGaps)<1.3*Math.min(...bridgeGaps))
})

test("regional land use preserves holes and interior industrial parcels",async()=>{
  const {regionalLanduse}=await import(pathToFileURL(path.join(source,"regional-landuse.ts")).href)
  const ring=(lo: number,hi: number)=>[[lo,lo],[hi,lo],[hi,hi],[lo,hi],[lo,lo]].map(([x,y])=>({x,y}))
  const features=[["industrial",[ring(25,75),ring(40,60).reverse()]],["residential",[ring(0,100)]]]
  const at=regionalLanduse({landuse:{length:2,feature:(i: number)=>({type:3,extent:100,properties:{class:features[i][0]},loadGeometry:()=>features[i][1]})}})
  assert.equal(at(.2,.2),1);assert.equal(at(.3,.3),3);assert.equal(at(.5,.5),1)
})

test("night atlas includes every sampled edge across the date line within its tile budget",()=>{
  const {atlasForGround}=load("night-view")
  for(const samples of [
    [{latitude:33.7,longitude:-118.3},{latitude:34.05,longitude:-117.94},{latitude:33.65,longitude:-118.52}],
    [{latitude:65,longitude:179.9},{latitude:65.3,longitude:-179.6},{latitude:64.9,longitude:179.4}],
    [{latitude:84.99,longitude:45},{latitude:85.2,longitude:44},{latitude:84.85,longitude:46}]
  ]){
    const v=atlasForGround(samples,samples[0].longitude),n=2**v.z
    assert.ok(v.width*v.height<=36 && v.width<=8 && v.height<=8)
    for(const p of samples){
      const x=Math.floor((p.longitude+180)/360*n), wrapped=x+n*Math.round((v.x-x)/n)
      const lat=Math.max(-85.051128,Math.min(85.051128,p.latitude))*Math.PI/180
      const y=Math.floor((1-Math.asinh(Math.tan(lat))/Math.PI)*n/2)
      assert.ok(wrapped>=v.x && wrapped<v.x+v.width && y>=v.y && y<v.y+v.height)
    }
  }
})

test("city roads keep the local mask aligned across the date line within the texture limit", async (t: import("node:test").TestContext) => {
  const THREE=sourceRequire("three"), {createRoads}=load("roads")
  const plan={z:11,x:-2,y:1022,width:5,height:4}
  t.mock.method(load("night-view").default,"nightView",()=>()=>plan)
  t.mock.method(load("regional-light-mesh").default,"regionalLightMesh",()=>({select(){},accept(){},update(){},clear(){}}))
  const previous={Worker:global.Worker,document:global.document,fetch:global.fetch}
  let roads: ReturnType<typeof import("../@xyzmaps/harp-earth/src/roads").createRoads>
  t.after(()=>{ try { roads?.dispose() } finally { Object.assign(global,previous) } })
  ;(global as Record<string, unknown>).document={hidden:false,baseURI:"https://example.test/harp/earth.html"}
  ;(global as Record<string, unknown>).Worker=class {
    declare onmessage: (e: unknown) => void
    postMessage({id,tile}: {id: number; tile: {z: number; x: number}}) {
      const mask=new Uint8Array(256*256).fill(tile.z===11?33:tile.x===0?99:77)
      queueMicrotask(()=>this.onmessage({data:{id,mask,features:1}}))
    }
    terminate(){}
  }
  ;(global as Record<string, unknown>).fetch=async()=>({ok:true,json:async()=>({tiles:["https://tiles.test/{z}/{x}/{y}"]}),arrayBuffer:async()=>new ArrayBuffer(1)})
  const map={target:{latitude:0,longitude:179.999},targetDistance:2000,camera:{position:new THREE.Vector3(-6378637,0,0)},
    renderer:{capabilities:{maxTextures:16,isWebGL2:true,maxTextureSize:2048}},update(){}}
  const uniforms: { sunDirection: {value: import("three").Vector3}; roadAtlas: { value: import("three").DataTexture | null }; fallbackRoadUv: {value: import("three").Vector4}; nearRoadScale: {value: import("three").Vector3}; nearRoadUv: {value: import("three").Vector4} }={sunDirection:{value:new THREE.Vector3(1,0,0)},roadAtlas:{value:null as import("three").DataTexture | null},fallbackRoadUv:{value:new THREE.Vector4()}, nearRoadScale: {} as {value: import("three").Vector3}, nearRoadUv: {} as {value: import("three").Vector4}}
  roads=createRoads(THREE,map,{uniforms},{uniforms:{lightsEnabled:{value:1},regionalNight:{value:0}}},()=>0)
  roads.setEnabled(true)
  roads.update("a", undefined)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(roads.stats.requests,29)
  const image=uniforms.roadAtlas.value!.image
  assert.deepEqual([image.width,image.height],[1280,1792])
  assert.equal(image.data![0],33)
  assert.equal(image.data![5*256*1280+256],77)
  assert.equal(image.data![5*256*1280+512],99)
  assert.deepEqual(uniforms.nearRoadScale.value.toArray(),[.6,3/7,4/7])
  const uv=uniforms.nearRoadUv.value
  assert.ok(Math.abs(.4*uv.x+uv.z-2/3)<1e-6)
  assert.ok(Math.abs(.5*uv.y+uv.w-1/3)<1e-6)
  plan.height=6
  roads.update("a", undefined)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(uniforms.roadAtlas.value!.image.height,1536)
  assert.equal(uniforms.nearRoadScale.value.x,0)
})

test("roads reject incomplete TileJSON templates and retry metadata", async (t: import("node:test").TestContext) => {
  const THREE = sourceRequire("three"), { createRoads } = load("roads")
  const previous = { Worker: global.Worker, fetch: global.fetch, document: global.document }
  let now = 100, metadata: unknown, metadataCalls = 0, tileCalls = 0
  t.mock.method(performance, "now", () => now)
  t.mock.timers.enable({ apis: ["setTimeout"] })
  ;(global as Record<string, unknown>).document = { hidden: false, baseURI: "https://example.test/earth.html" }
  ;(global as Record<string, unknown>).Worker = class {
    declare onmessage: (e: unknown) => void
    postMessage({ id }: {id: number}) { queueMicrotask(() => this.onmessage({ data: { id, mask: new Uint8Array(256*256), features: 1 } })) }
    terminate() {}
  }
  ;(global as Record<string, unknown>).fetch = async (url: string) => {
    if (url.endsWith("/planet")) { metadataCalls++; return Response.json(metadata) }
    tileCalls++
    return new Response(new ArrayBuffer(1))
  }
  const map = { target: { latitude: 0, longitude: 0 }, camera: {position: new THREE.Vector3(6380137,0,0)}, renderer: {capabilities: {maxTextures:16,maxTextureSize:2048}}, update(){} }
  const roads = createRoads(THREE,map,{uniforms:{sunDirection:{value:new THREE.Vector3(-1,0,0)}}},{uniforms:{lightsEnabled:{value:1}}})
  t.after(() => { roads.dispose(); for (const [k,v] of Object.entries(previous)) if (v === undefined) delete (global as Record<string, unknown>)[k]; else (global as Record<string, unknown>)[k] = v })
  roads.setEnabled(true)
  for (const tile of ["https://tiles.test/{z}/{x}", "https://tiles.test/{z}/{y}", "https://tiles.test/{x}/{y}", {}, ""]) {
    metadata = { tiles: [tile] }
    roads.update("a")
    await new Promise(resolve => setImmediate(resolve))
    now += 10001
    t.mock.timers.tick(10000)
    assert.equal(tileCalls, 0)
    assert.equal(roads.stats.failures, metadataCalls)
  }
  metadata = { tiles: ["https://tiles.test/{z}/{x}/{y}"] }
  roads.update("a")
  for (let i = 0; i < 20 && !roads.stats.active; i++) await new Promise(resolve => setImmediate(resolve))
  assert.equal(metadataCalls, 6)
  assert.equal(tileCalls, 9)
  assert.equal(roads.stats.active, true)
})
