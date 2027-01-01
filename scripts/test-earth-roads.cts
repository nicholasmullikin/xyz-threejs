const { test } = (require("node:test") as typeof import("node:test")), assert: typeof import("node:assert/strict") = require("node:assert/strict"), path = (require("node:path") as typeof import("node:path")), { pathToFileURL } = (require("node:url") as typeof import("node:url"))
const { source, sourceRequire, load } = require("./lib/earth-source.cts")
async function raster() { return import(pathToFileURL(path.join(source, "road-raster.ts")).href) }
async function fixture(road="primary") {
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
    for (const value of [road, "path", "tunnel", "no"]) layer.writeMessage(4, (_: null, v: import("pbf").default) => v.writeStringField(1, value), null)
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
  const close = (n: number) => regionalLights({building:layer([{
    extent:4096,type:3,properties:{},loadGeometry:()=>[
      ...Array.from({length:n},()=>ring(400,300,34)),ring(550,400,34).reverse(),ring(4100,300,60)
    ]
  }])},{z:13,x:1400,y:3200},undefined,true)
  const small = close(1)
  assert.equal(small.counts[1],2)
  for(let i=0;i<small.points.length;i+=4){
    const x=small.points[i]*4096,y=small.points[i+1]*4096
    assert.ok(x>=400 && x<=434 && y>=300 && y<=334)
    assert.ok(x===400 || x===434 || y===300 || y===334)
    assert.equal(small.points[i+3],1)
  }
  assert.deepEqual(small,close(1))
  assert.equal(close(6000).counts[1], 1536)
})

test("traffic samples follow the road direction, preserve tile ownership and share the light budget", () => {
  const { regionalLights } = load("regional-light-points")
  const positions = (xs: number[], tags: Record<string, string|number> = {}, count=1, traffic=true) => {
    const road = { extent:4096, type:2, properties:{class:"primary",...tags},
      loadGeometry:()=>[xs.map(x=>({x,y:1024}))] }
    const {points, appearance, counts} = regionalLights({transportation:{length:count, feature:()=>road}},
      {z:13,x:1400,y:3200}, undefined, traffic)
    assert.deepEqual(counts, [0,0,points.length/4])
    assert.ok(points.length / 4 <= 1536)
    const cars = []
    for (let i=0; i<points.length; i+=4) if (points[i+3] === 3) {
      assert.ok(points[i] >= 0 && points[i] < 1)
      assert.ok(Math.abs(points[i+2]-1.2) < 1e-5)
      cars.push([points[i], Math.round(Math.cos(appearance[3*i/4]))])
    }
    return cars.sort((a,b)=>a[0]-b[0])
  }
  const whole = [0,4096], cars = positions(whole)
  assert.ok(cars.length > 10)
  assert.deepEqual(positions([4224,1024,0,-128]), cars)
  assert.ok(positions(whole,{oneway:1}).every(([,d])=>d===1))
  assert.deepEqual(positions(whole,{oneway:"yes"}),positions(whole,{oneway:1}))
  assert.ok(positions(whole,{oneway:-1}).every(([,d])=>d===-1))
  assert.deepEqual(positions(whole,{brunnel:"tunnel"}),[])
  assert.deepEqual(positions(whole,{lit:"no"}),[])
  assert.deepEqual(positions(whole,{},1,false),[])
  const dense = positions(whole,{},100)
  assert.ok(dense.length > 0 && dense.length <= 512)
})

test("outdoor parking lights share a pole across adjacent aisles and skip underground or closed rows", () => {
  const { siteLights } = load("exterior-fixtures")
  const aisle = (tags: Record<string, string|number> = {}, row=1024) =>
    ({extent:4096,type:2,properties:{service:"parking_aisle",...tags},loadGeometry:()=>[[{x:-100,y:row},{x:4200,y:row}]]})
  const sample = (...features: ReturnType<typeof aisle>[]) =>
    siteLights({length:features.length, feature:(i:number)=>features[i]},6547)
  const row = sample(aisle())
  assert.ok(row instanceof Uint16Array && row.length > 4)
  for (let i=2; i<row.length; i+=3) assert.equal(row[i],0)
  assert.deepEqual(sample(aisle(), aisle({},1025)),row)
  const bank = sample(...Array.from({length:10},(_,i)=>aisle({},1024+i*67)))
  assert.ok(bank instanceof Uint16Array)
  const codes = Array.from(bank).filter((_,i)=>i%3===2)
  assert.ok(codes.includes(2167) && codes.includes(0))
  assert.ok(codes.every(code=>code===2167||code===0))
  assert.equal(sample(aisle({parking:"underground"}),aisle({parking:"multi-storey"})),undefined)
  assert.equal(sample(aisle({service:"alley"}),aisle({brunnel:"tunnel"}),aisle({lit:"no"}),
    aisle({access:"no"}),aisle({layer:-1})),undefined)
})

test("intersection lights survive tile simplification and exclude bends and separated grades", () => {
  const { siteLights } = load("exterior-fixtures")
  const street = (xy:number[][],extra={}) => ({type:2,extent:4096,properties:{class:"primary",...extra},
    loadGeometry:()=>[xy.map(([x,y])=>({x,y}))]})
  const main = street([[0,1024],[2048,1024],[4096,1024]])
  const side = [[2048,1024],[2048,4096]]
  const lights=(...lines:ReturnType<typeof street>[])=>siteLights({extent:4096,length:lines.length,feature:(i:number)=>lines[i]},6547)
  assert.equal(lights(main),undefined)
  assert.equal(lights(main,street(side,{brunnel:"bridge"})),undefined)
  assert.deepEqual(lights(main,street(side)).slice(0,3),new Uint16Array([32768,16384,1]))
  assert.deepEqual(lights(street(side),main),lights(main,street(side)))
  const straight = street([[0,1024],[4096,1024]])
  const through = [[2048,-5],[2048,4096]]
  assert.deepEqual(lights(straight,street(side)),lights(main,street(side)))
  const cross = lights(straight,street(through)),tee = lights(main,street(side))
  assert.equal(cross.length, tee.length+6)
  assert.deepEqual(cross.slice(9),tee.slice(3))
  assert.ok(cross[5]>=1804 && cross[8]>=1804)
  assert.equal(Math.abs(cross[5]-cross[8]),180)
  assert.equal(cross[3]+cross[6],65535)
  assert.equal(cross[4]+cross[7],32767)
  assert.equal(lights(street([[0,1024],[4096,1024]],{class:"tertiary"}),street(through,{class:"tertiary"})).length,tee.length)
  assert.deepEqual(lights(street(through.slice().reverse()),straight),cross)
  const divided = street([[2064,0],[2064,4096]])
  assert.deepEqual(lights(divided,straight,street(through)),lights(straight,street(through)))
  for (const tags of [{brunnel:"bridge"},{brunnel:"tunnel"},{layer:1},{lit:"no"},{surface:"unpaved"}])
    assert.equal(lights(straight,street(through,tags)),undefined)
  assert.equal(lights(straight,street([[2048,1025],[2048,4096]])),undefined)
  assert.equal(lights(straight,street([[0,1024],[2048,2048]])),undefined)
  assert.equal(lights(straight,street([[4096,0],[4096,4096]])),undefined)
  assert.equal(lights(street([[0,0],[2048,1024],[2048,1024],[4096,3072]])),undefined)
  const queue = (oneway:number) => {
    const lines = [street([[0,1024],[2048,1024],[4096,1024]],{oneway}),street([[2048,1024],[2048,1912]])]
    return siteLights({extent:4096,length:2,feature:(i:number)=>lines[i]},6548).slice(3)
  }
  for (const direction of [1,-1]) {
    const cars = queue(direction)
    assert.ok(cars.length > 0)
    for (let i=0; i<cars.length; i+=3) {
      assert.ok((32768-cars[i])*direction > 0)
      assert.equal(cars[i+1],16384)
      assert.equal(cars[i+2],direction===1?183:363)
    }
  }
})

test("wide roads inherit nearby urban lights only when the curb has no classification", () => {
  const {siteLights} = load("exterior-fixtures")
  const poles=(side:number,center=0,kind="primary",lit?:string) => siteLights({length:1,extent:4096,feature:()=>({
    type:2,extent:4096,properties:{class:kind,lit},loadGeometry:()=>[[{x:800,y:2048},{x:3800,y:2048}]]
  })},6547,[],(_:number,v:number)=>v>.516 ? side : center,2808)
  const active=poles(1)
  assert.ok(active.length>30)
  for(let i=2;i<active.length;i+=3)assert.equal(active[i]%4,0)
  const collectors=poles(1,0,"tertiary")
  assert.equal(collectors.length,active.length)
  for(let i=2;i<collectors.length;i+=3)assert.equal(collectors[i]%4,2)
  assert.equal(poles(4),undefined)
  assert.equal(poles(0),undefined)
  assert.equal(poles(1,4),undefined)
  assert.equal(poles(1,0,"minor"),undefined)
  assert.equal(poles(1,0,"primary","no"),undefined)
})

test("inferred roadside fixtures stay on the same curb after line splitting or reversal", () => {
  const {siteLights} = load("exterior-fixtures")
  const sample = (xs:number[],zone=1,tags={}) => siteLights({length:1,extent:4096,feature:()=>({
    type:2,extent:4096,properties:{class:"minor",...tags},loadGeometry:()=>[xs.map(x=>({x,y:1600}))],
  })},6547,[],()=>zone,2808)
  function sorted(lamps: Uint16Array) {
    const samples = []
    for(let i=0;i<lamps.length;i+=3) samples.push(Array.from(lamps.slice(i,i+3)))
    return samples.sort(([x],[y])=>x-y)
  }
  const xs=[-20,4110]
  const lights=sorted(sample(xs))
  assert.ok(lights.length>10 && lights.every(([,y,id])=>id>=364 && id%4===1 && y!==1600*16))
  assert.deepEqual(sorted(sample([-20,122,980,1202,2500,4110])),lights)
  assert.deepEqual(sorted(sample([4110,-20])),lights)
  for(const [,y,id] of lights) {
    // North points up in the world. The road in this tile runs east-west.
    assert.equal(Math.floor((id-364)/4),y>1600*16?0:180)
  }
  assert.ok(sorted(sample(xs,2,{class:"secondary"})).every(([, ,id])=>id>=364 && id%4===3))
  assert.equal(sample(xs,0),undefined)
  assert.equal(sample(xs,4),undefined)
  assert.ok(sample(xs,4,{lit:"yes"}))
  for(const tags of [{lit:"no"},{brunnel:"bridge"},{access:"no"},{indoor:"yes"}])assert.equal(sample(xs,1,tags),undefined)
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

test("bridge groups stay put across zoom, clipped rows, and the date line", () => {
  const { regionalLights } = load("regional-light-points")
  function groups(z: number, x: number, y: number, line: number[][]) {
    const f = {extent:4096,type:2,properties:{class:"primary",brunnel:"bridge"},
      loadGeometry:()=>[line.map(([x,y])=>({x,y}))]}
    const {points} = regionalLights({transportation:{length:1,feature:()=>f}},{z,x,y})
    const xy: number[][] = []
    for(let i=0;i<points.length;i+=4) xy.push([points[i],points[i+1]])
    return xy.sort((a,b)=>a[0]-b[0])
  }
  for (const row of [1514,200]) {
    // The same oblique span crosses two child tiles. Reverse and split both fragments.
    for (const vertical of [false,true]) {
      const orient = (p:number[]) => vertical ? p.reverse() : p
      const coarse = groups(12,1239,row,[[0,1024],[4096,3072]].map(orient))
      const fine = [0,1].flatMap(i=>{
        const line = [[4096,4096],[2048,3072],[0,2048]].map(([x,y])=>orient([x,y-i*2048]))
        return groups(13,2478+i,2*row+i,line).map(([x,y])=>[(i+x)/2,(i+y)/2])
      })
      assert.ok(coarse.length>5)
      assert.equal(fine.length,coarse.length)
      coarse.forEach(([x,y],i)=>assert.ok(Math.hypot(x-fine[i][0],y-fine[i][1])<1e-6))
    }
    const span = (x:number)=>groups(12,x,row,[[-128,2048],[4224,2048]]).map(p=>p[0])
    const left = span(4095), right = span(0)
    assert.deepEqual(left,span(-1))
    const metres = 40075016.7/4096/Math.cosh(Math.PI*(1-2*(row+.5)/4096))
    const gap = (1+right[0]-left[left.length-1])*metres
    assert.ok(gap>75 && gap<95)
  }
})

test("regional land use preserves holes and interior industrial parcels",async()=>{
  const {regionalLanduse}=await import(pathToFileURL(path.join(source,"regional-landuse.ts")).href)
  const ring=(lo: number,hi: number)=>[[lo,lo],[hi,lo],[hi,hi],[lo,hi],[lo,lo]].map(([x,y])=>({x,y}))
  const features=[["industrial",[ring(25,75),ring(40,60).reverse()]],["residential",[ring(0,100)]]]
  const at=regionalLanduse({landuse:{length:2,feature:(i: number)=>({type:3,extent:100,properties:{class:features[i][0]},loadGeometry:()=>features[i][1]})}})
  assert.equal(at(.2,.2),1);assert.equal(at(.3,.3),3);assert.equal(at(.5,.5),1)
})

test("orbital road detail requires both a narrow field and enough screen pixels",()=>{
  const { roadDetailHeight }=load("night-view")
  const view=(km: number,fov: number,height: number,range=km)=>{
    const projectionY=1/Math.tan(fov*Math.PI/360)
    return roadDetailHeight(km,range*1000,projectionY*height/2,projectionY)
  }
  assert.equal(view(8,40,586),8)
  assert.equal(view(410,40,2160),410)
  assert.ok(view(410,7,586)<145)
  assert.ok(view(410,7,240)>240)
  assert.ok(view(410,7,586,900)>240)
  // A fixed lens should keep the same blend as the camera crosses 240 km.
  assert.ok(Math.abs(view(239.9,7,586)-view(240.1,7,586))<.2)
  const ramp=[6,8,10,12,14,16,20].map(fov=>view(410,fov,586))
  assert.ok(ramp.some(x=>x>145 && x<235))
  assert.deepEqual(ramp,[...ramp].sort((a,b)=>a-b))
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
  const uniforms: { roadGrid?: {value: import("three").Vector4}; sunDirection: {value: import("three").Vector3}; roadAtlas: { value: import("three").DataTexture | null }; fallbackRoadUv: {value: import("three").Vector4}; nearRoadScale: {value: import("three").Vector3}; nearRoadUv: {value: import("three").Vector4} }={sunDirection:{value:new THREE.Vector3(1,0,0)},roadAtlas:{value:null as import("three").DataTexture | null},fallbackRoadUv:{value:new THREE.Vector4()}, nearRoadScale: {} as {value: import("three").Vector3}, nearRoadUv: {} as {value: import("three").Vector4}}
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
  const grid=uniforms.roadGrid!.value
  assert.equal((.4*grid.x+grid.z)%8192,0)
  assert.equal((.5*grid.y+grid.w)%8192,0)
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

test("a dive prioritizes street lights over an overlapping coarse mask without restarting each frame", async t=>{
  const THREE=sourceRequire("three"), {createRoads}=load("roads")
  const plan={z:10,x:511,y:511,width:2,height:2}
  t.mock.method(load("night-view").default,"nightView",()=>()=>plan)
  t.mock.method(load("regional-light-mesh").default,"regionalLightMesh",()=>({select(){},accept(){},update(){},clear(){}}))
  const previous={Worker:global.Worker,document:global.document,fetch:global.fetch}
  let roads: ReturnType<typeof import("../@xyzmaps/harp-earth/src/roads").createRoads>
  t.after(()=>{ try { roads?.dispose() } finally { Object.assign(global,previous) } })
  ;(global as Record<string, unknown>).document={hidden:false,baseURI:"https://example.test/harp/earth.html"}
  ;(global as Record<string, unknown>).Worker=class{
    declare onmessage:(e:unknown)=>void
    postMessage({id}: {id:number}){
      queueMicrotask(()=>this.onmessage({data:{id,mask:new Uint8Array(65536),counts:[0,0,7],features:1}}))
    }
    terminate(){}
  }
  const pending: AbortSignal[]=[]
  ;(global as Record<string, unknown>).fetch=async(url:string,{signal}:{signal:AbortSignal})=>{
    if(url.includes("tiles.test/10/")){
      pending.push(signal)
      return new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(new Error("cancelled")),{once:true}))
    }
    return {ok:true,json:async()=>({tiles:["https://tiles.test/{z}/{x}/{y}"]}),arrayBuffer:async()=>new ArrayBuffer(1)}
  }
  const map={target:{latitude:0,longitude:0},targetDistance:72000,camera:{position:new THREE.Vector3(6450137,0,0)},
    renderer:{capabilities:{maxTextures:16,isWebGL2:true,maxTextureSize:2048}},update(){}}
  roads=createRoads(THREE,map,{uniforms:{sunDirection:{value:new THREE.Vector3(-1,0,0)}}},
    {uniforms:{lightsEnabled:{value:1},regionalNight:{value:0},nightRadiance:{value:1}}},()=>0,true)
  roads.setEnabled(true)
  roads.update("a",undefined)
  await new Promise(resolve=>setImmediate(resolve))
  const count=pending.length
  assert.ok(count>0)
  plan.width=3
  roads.update("a",undefined)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(pending.length,count)
  assert.ok(pending.every(signal=>!signal.aborted))
  map.targetDistance=2200
  map.camera.position.x=6380337
  Object.assign(plan,{z:13,x:4095,y:4095,width:2})
  roads.update("a",undefined)
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(pending.every(signal=>signal.aborted))
  assert.equal(roads.stats.roadLights,28)
  assert.equal(roads.stats.uploads,1)
  assert.equal(roads.stats.failures,0)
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

test("dense regional batches preserve the candidate weight of each light class", () => {
  const { regionalLights } = load("regional-light-points")
  const tile = { z: 13, x: 1400, y: 3200 }
  const make = (length: number, sample?: (x:number,y:number)=>number) => regionalLights({
    transportation: {
      length,
      feature: (i: number) => ({
        extent: 4096, type: 2,
        properties: { class: "primary", lit: "yes", brunnel: i % 2 ? "bridge" : "" },
        loadGeometry: () => [[{x: 0, y: 512}, {x: 4096, y: 512}]]
      })
    }
  }, tile, sample)
  const pair = make(2), dense = make(200)
  assert.equal(dense.points.length / 4, 1536)
  const totals = [0, 0, 0]
  for (let i = 0; i < 1536; i++) totals[dense.points[4*i+3]] += dense.appearance[3*i+2]
  assert.deepEqual(totals.map(Math.round), pair.counts.map((n: number) => n * 100))
  const weighted = make(200, () => .5)
  assert.deepEqual(weighted.points, dense.points)
  assert.deepEqual(weighted.counts, dense.counts)
  assert.ok(Math.abs(weighted.appearance[2]/dense.appearance[2] - 1.275) < 1e-6)
})

test("lamp palette varies smoothly across tile edges and wraps the date line", () => {
  const { districtTint } = load("lamp-color")
  const y = .3927
  assert.equal(districtTint(0,y), districtTint(1,y))
  assert.ok(Math.abs(districtTint(.25-1e-9,y)-districtTint(.25+1e-9,y)) < .001)
  assert.notEqual(districtTint(.25,y), districtTint(.26,y))
})

test("parking batches track terrain revisions and release their geometry after fade-out", (t: import("node:test").TestContext) => {
  const THREE = sourceRequire("three"), { regionalLightMesh } = load("regional-light-mesh").default
  let now=0, revision=0, samples=0
  t.mock.method(performance,"now",()=>now)
  const anchors = new THREE.Group()
  const batch = regionalLightMesh(THREE, {
    mapAnchors:anchors, canvas:{height:720}, update(){},
    projection:{projectPoint:({altitude=0},v:import("three").Vector3)=>v.set(6378137+altitude,0,0)}
  },{uniforms:{buildingLightBlend:{value:1}}},{
    revisionForTile:()=>revision, dirtyCells:()=>revision===8 ? 1 : 0xffff,
    atMercator:()=>{samples++;return revision}
  })
  const tiles=new Map([[0,{tileKey:{level:14,column:8192,row:8192},objects:[],geoBox:{center:{}},
    sitePoles:new Uint16Array([4600,4600,1,36400,36400,2])}]])
  const tick=(active=true)=>{now+=100;batch.update(1,tiles,active)}
  for(let i=0;i<6;i++)tick()
  assert.equal(anchors.children.length,1)
  const mesh=anchors.children[0], geometry=mesh.geometry
  const release=t.mock.method(geometry,"dispose")
  assert.equal(geometry.instanceCount,2)
  assert.equal(samples,6)
  revision=7
  tick()
  assert.equal(samples,12)
  assert.equal(geometry.getAttribute("base").getX(0),7)
  revision=8
  tick()
  assert.equal(samples,15)
  assert.equal(geometry.getAttribute("base").getX(0),8)
  assert.equal(geometry.getAttribute("base").getX(1),7)
  revision=9
  tick()
  assert.equal(samples,21)
  assert.equal(geometry.getAttribute("base").getX(1),9)
  tick(false)
  assert.ok(mesh.material.uniforms.fade.value>0 && mesh.material.uniforms.fade.value<1)
  for(let i=0;i<6;i++)tick(false)
  assert.equal(anchors.children.length,0)
  assert.equal(release.mock.callCount(),1)
  tick()
  batch.clear()
  assert.equal(anchors.children.length,0)
})

test("moving the fine light patch restores coarse points only as their replacements fade", (t: import("node:test").TestContext) => {
  const THREE = sourceRequire("three"), { regionalLightMesh } = load("regional-light-mesh").default
  let time = 0
  t.mock.method(performance, "now", () => time)
  const anchors = new THREE.Group()
  const batch = regionalLightMesh(THREE, {
    mapAnchors: anchors, renderer: { getPixelRatio: () => 1 }, update() {},
    projection: { projectPoint: (_: unknown, v: import("three").Vector3) => v.set(1,0,0) }
  }, {uniforms: {}}, {atMercator: () => 0, revisionForTile: () => 0})
  const coarse = {x: 0, y: 0}, fine = {x: 0, y: 0, z: 13, near: true}
  const sample = {points: new Float32Array([.2,.2,7,2]), appearance: new Float32Array([0,1,1])}
  batch.select([coarse,fine],12)
  batch.accept(coarse,sample,12)
  batch.accept(fine,sample,12)
  const tick = () => {time += 100; batch.update(1)}
  for (let i=0; i<5; i++) tick()
  const coverage = anchors.children[0].geometry.getAttribute("fineFade")
  assert.equal(coverage.getX(0),1)
  batch.select([coarse,{...fine,x:1}],12)
  tick()
  assert.ok(Math.abs(coverage.getX(0)-.8) < 1e-6)
  batch.select([coarse,fine],12)
  tick()
  assert.equal(coverage.getX(0),1)
  batch.select([coarse],12)
  for (let i=0; i<6; i++) tick()
  assert.equal(coverage.getX(0),0)
  batch.clear()
  assert.equal(anchors.children.length,0)
})

test("facility pools cross road tile boundaries and leave the street mask intact", async () => {
  const { rasterRoads } = await raster()
  const bytes = await fixture()
  const mask = rasterRoads(bytes).mask
  // At z13 a tile spans 2048 units in the supplemental page.
  for (const x of [4096,4097]) {
    const result = rasterRoads(bytes, undefined, {
      address:{x,y:4096,z:13},points:[["dealer",2048,1024,0,0]]
    })
    assert.deepEqual(result.mask,mask)
    assert.ok(result.emission)
    assert.equal(result.emission.length,256*256*3)
    const edge = (128*256+(x===4096?255:0))*3
    assert.ok(result.emission[edge+1]>result.emission[edge])
    assert.equal(result.emission[(128*256+128)*3],0)
  }
})
test("venue light uses the time channel and parking alone is dark", async () => {
  const { facilityMask } = await import(pathToFileURL(path.join(source,"facility-lighting.ts")).href)
  const tile = {x:4096,y:4096,z:13}
  const date = new Date("2026-12-22T21:00:00Z")
  const parking = facilityMask({},tile,[["lot",1024,1024,0,0]],date)
  assert.ok(!parking.emission.some(Boolean))
  const venue = facilityMask({},tile,[["venue",1024,1024,0,0]],date)
  assert.ok(venue.emission[(128*256+128)*3+2]>0)
})

test("neighborhood weights preserve the lamp exclusion mask and keep unlit streets dark", async () => {
  const { rasterRoads } = await raster()
  const bytes = await fixture()
  const result = rasterRoads(bytes, undefined, {
    address:{ x:4096, y:4096, z:13 }, points:[], radiance:true
  })
  assert.deepEqual(result.mask, rasterRoads(bytes).mask)
  assert.ok(result.activity[32*256+128] > 0)
  assert.ok(result.activity[33*256+128] > 0)
  assert.equal(result.activity.subarray(63*256).some(Boolean), false)
  assert.equal(rasterRoads(bytes).activity, undefined)
})

test("service frontage affects only the radiance field and respects tunnel and unlit exclusions", async () => {
  const { rasterRoads }=await raster()
  const bytes=await fixture("service")
  const data=rasterRoads(bytes,undefined,{radiance:true,address:{x:1,y:2,z:13},points:[]})
  assert.ok(data.activity[32*256+128]>0)
  assert.ok(!data.activity.subarray(63*256).some(Boolean))
  assert.ok(!data.mask.some(Boolean))
  assert.equal(rasterRoads(bytes).activity,undefined)
})

test("frontage highlights a shared road node but leaves an unconnected crossing alone", async () => {
  const { rasterRoads }=await raster()
  const { default: Pbf }=await import(sourceRequire.resolve("pbf"))
  function surface(joined:boolean) {
    const p=new Pbf()
    p.writeMessage(3, (_: null, l: import("pbf").default)=>{
      l.writeStringField(1,"transportation");l.writeVarintField(15,2);l.writeVarintField(5,4096)
      l.writeStringField(3,"class")
      l.writeMessage(4,(_:null,v:import("pbf").default)=>v.writeStringField(1,"minor"),null)
      for(const [x,y,dx,dy] of [[8,2056,2048,0],[2056,8,0,2048]])l.writeMessage(2,(_:null,f:import("pbf").default)=>{
        f.writeVarintField(3,2);f.writePackedVarint(2,[0,0])
        f.writePackedVarint(4,joined?[9,x*2,y*2,18,dx*2,dy*2,dx*2,dy*2]:[9,x*2,y*2,10,dx*4,dy*4])
      },null)
    },null)
    return rasterRoads(p.finish(),undefined,{radiance:true,address:{x:4096,y:4096,z:13},points:[]}).activity
  }
  assert.ok(surface(true)[128*256+128]>surface(false)[128*256+128])
})

test("a lit greenhouse follows the mapped roof inside its bounding box", async () => {
  const { facilityMask } = await import(pathToFileURL(path.join(source,"facility-lighting.ts")).href)
  const points = [["greenhouse",1024,1024,80,80,[-80,-80,80,-80,-80,80,-80,-80]]]
  const roof = facilityMask({}, {x:4096,y:4096,z:13}, points, new Date("2026-02-01")).emission
  assert.ok(roof[(123*256+123)*3]>0)
  assert.equal(roof[(133*256+133)*3],0)
})

test("airfield markers follow the mapped lines, independent of clipping or direction", () => {
  const {siteLights} = load("exterior-fixtures")
  const lights = (xs: number[], kind="runway", lit: boolean|string=true) => {
    const layer={length:1,feature:()=>({
      type:kind==="gate"?1:2,extent:4096,properties:{class:kind,lit},
      loadGeometry:()=>[xs.map(x=>({x,y:2048}))]
    })}
    const points: Uint16Array | undefined = siteLights(undefined,6547,[],undefined,2808,layer)
    const fixtures=[]
    for(let i=0;points && i<points.length;i+=3)fixtures.push(Array.from(points.slice(i,i+3)))
    return fixtures.sort((p,q)=>p[0]-q[0] || p[1]-q[1])
  }
  const pair=lights([0,4096])
  assert.ok(pair.length>60 && pair.length%2===0)
  assert.deepEqual(pair,lights([4250,2700,1011,-120]))
  for(let i=0;i<pair.length;i+=2) {
    assert.equal(pair[i][0],pair[i+1][0])
    assert.ok(pair[i][1]<32768 && pair[i+1][1]>32768)
    assert.equal(pair[i][2],2164)
  }
  assert.ok(lights([0,4096],"taxiway").some(p=>p[1]===32768 && p[2]===2165))
  assert.deepEqual(lights([256],"gate"),[[4096,32768,2166]])
  assert.deepEqual(lights([0,4096],"taxiway","no"),[])
  assert.deepEqual(lights([0,4096],"runway",false),[])
})

test("mapped water cuts both the coarse activity and the facility light field", async () => {
  const {facilityMask}=await import(pathToFileURL(path.join(source,"facility-lighting.ts")).href)
  const polygon={type:3,extent:256,properties:{class:"apron"},loadGeometry:()=>[[
    {x:40,y:60},{x:180,y:60},{x:180,y:180},{x:40,y:180},{x:40,y:60}
  ]]}
  const layer={length:1,feature:()=>polygon}
  for(const z of [11,12,13]){
    const {activity,emission}=facilityMask({aeroway:layer,water:layer},{x:4096,y:4096,z},[],
      new Date("2026-02-02"),new Uint8Array(65536).fill(100),new Uint8Array(65536).fill(220))
    assert.equal(activity[100*256+100],0)
    assert.ok(activity[12*256+25]>0)
    assert.equal(emission.some(Boolean),false)
  }
})

test("uniform activity has stable variation within each two-texel lamp group", async () => {
  const { facilityMask } = await import(pathToFileURL(path.join(source,"facility-lighting.ts")).href)
  const make = () => facilityMask({}, {x:4096,y:4096,z:13}, [], new Date("2026-02-01"),
    new Uint8Array(65536).fill(35), new Uint8Array(65536)).activity
  const pixels = make()
  assert.deepEqual(pixels, make())
  let repeated=0
  for(let i=0;i<pixels.length;i+=2)if(pixels[i]===pixels[i+1])repeated++
  assert.ok(repeated<pixels.length*.05)
})

test("named roads share coverage across adjacent texels in the selected color channel", async () => {
  const { facilityMask } = await import(pathToFileURL(path.join(source,"facility-lighting.ts")).href)
  const feature = {type:2, extent:256, properties:{name:"Main",class:"primary"},
    loadGeometry:()=>[[{x:10,y:20},{x:80,y:20}]]}
  const {emission} = facilityMask({transportation_name:{length:1,feature:()=>feature}},
    {x:4096,y:4096,z:13}, [], new Date("2026-02-01"))
  const measured = (z:number) => facilityMask({transportation_name:{length:1,feature:()=>feature}},
    {x:4096,y:4096,z}, [], new Date("2026-02-01"),new Uint8Array(256*256)).emission
  assert.equal(measured(13).some(Boolean),false)
  assert.equal(measured(12).some(Boolean),true)
  for(const y of [19,20]) {
    const at=(y*256+40)*3
    assert.ok(emission[at]+emission[at+1]>0)
    assert.equal(emission[at+2],0)
  }
})

test("a missing facility index backs off across road tiles and recovers", async t => {
  const { facilityPage } = await import(pathToFileURL(path.join(source, "facility-lighting.ts")).href + "?backoff")
  const lamp = ["venue", 10, 20, 5, 4]
  let now = 0, requests = 0
  t.mock.method(performance, "now", () => now)
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (++requests === 1) return new Response(null, { status: 404 })
    return Response.json(url.endsWith("index.json") ? ["128-128"] : [lamp])
  })
  const tile = { z: 13, x: 4096, y: 4096 }
  assert.deepEqual((await facilityPage(tile)).points, [])
  now = 59000
  assert.deepEqual((await facilityPage({ ...tile, x: 4097 }, true)).points, [])
  assert.equal(requests, 1)
  now = 60000
  assert.deepEqual((await facilityPage(tile)).points, [lamp])
})

test("facility pages reject nonnumeric positions and invalid roof vertices", async t => {
  const { facilityPage } = await import(pathToFileURL(path.join(source, "facility-lighting.ts")).href + "?validation")
  const lamp = ["venue", 10, 20, 5, 4]
  const roof = ["greenhouse", 4, 4, 2, 2, [0, 0, 1, 0, 1, 1, 0, 0]]
  t.mock.method(globalThis, "fetch", async (url: string) => Response.json(
    url.endsWith("index.json") ? ["128-128"] : [
      lamp, roof, ["venue", "10", 20, 5, 4], ["greenhouse", 4, 4, 2, 2, [0, 0, 1, null, 1, 1, 0, 0]]
    ]
  ))
  assert.deepEqual((await facilityPage({ z: 13, x: 4096, y: 4096 })).points, [lamp, roof])
})

test("OSM activity stays aligned across road levels and page boundaries", async () => {
  const { activitySampler } = await import(pathToFileURL(path.join(source, "facility-lighting.ts")).href)
  const west = new Uint8Array(514**2).fill(128), east = west.slice()
  for (let i=0; i<514; i++) {
    west[i*514+512] = east[i*514] = 64
    west[i*514+513] = east[i*514+1] = 224
  }
  const coarse = activitySampler({x:1,y:0,z:10},west)
  const fine = activitySampler({x:15,y:0,z:13},west)
  const next = activitySampler({x:2,y:0,z:10},east)
  assert.equal(coarse(1,0), next(0,0))
  assert.equal(coarse(1,0), .125)
  assert.equal(coarse(1-1/512,.0625), fine(1-1/64,.5))
  assert.equal(fine(1-1/64,.5), -.5)
})

test("OSM activity leaves the source road mask intact, including a neutral page", async () => {
  const { rasterRoads } = await raster()
  const buffer = await fixture()
  const options = {address:{x:1,y:1,z:10},points:[],radiance:true}
  const plain = rasterRoads(buffer, undefined, options)
  const field = new Uint8Array(514**2).fill(128)
  assert.deepEqual(rasterRoads(buffer, undefined, {...options,field}).activity, plain.activity)
  const bright = rasterRoads(buffer, undefined, {...options,field:field.fill(220)})
  const dim = rasterRoads(buffer, undefined, {...options,field:field.fill(40)})
  assert.deepEqual(bright.mask, dim.mask)
  const i = 32*256+128
  assert.ok(bright.activity[i] > plain.activity[i] && plain.activity[i] > dim.activity[i])
})

test("an unavailable activity image preserves ordinary facility points", async t => {
  const { facilityPage } = await import(pathToFileURL(path.join(source, "facility-lighting.ts")).href + "?fallback")
  const lamp = ["venue", 10, 20, 5, 4]
  let images = 0
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith(".png")) {
      images++
      return new Response(null, {status:404})
    }
    return Response.json(url.endsWith("index.json") ? ["128-128","activity-256-256"] : [lamp])
  })
  const tile = {z:13,x:4096,y:4096}
  await facilityPage(tile)
  assert.equal(images,0)
  assert.deepEqual((await facilityPage(tile,true)).points,[lamp])
  assert.equal(images,1)
})
