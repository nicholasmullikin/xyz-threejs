const { test } = require("node:test"), assert = require("node:assert/strict")
const { load, sourceRequire } = require("./lib/earth-source.cts")
test("stationary cloud reuse expires and invalidates for view, light and data changes", () => {
  const THREE=sourceRequire("three"), { createCloudReuse }=load("cloud-reuse"), reuse=createCloudReuse(120)
  const state={camera:new THREE.Vector3(1,2,3),rotation:new THREE.Matrix3(),projection:new THREE.Matrix4(),sun:new THREE.Vector3(0,1,0),time:12,preset:10,coverage:new THREE.Texture(),noise:new THREE.Texture(),width:512,height:256,steps:40}
  assert.equal(reuse.canReuse(state,100),false);reuse.record(state,100)
  assert.equal(reuse.canReuse({...state,time:12.05},150),true)
  assert.equal(reuse.canReuse({...state,time:12.12},220),false)
  assert.equal(reuse.canReuse({...state,time:13},150),false)
  for(const changed of [
    {camera:state.camera.clone().addScalar(.001)}, {rotation:state.rotation.clone().rotate(.01)},
    {projection:state.projection.clone().makeScale(2,1,1)}, {sun:state.sun.clone().negate()},
    {lightStep:1}, {coverage:new THREE.Texture()}, {noise:new THREE.Texture()}, {preset:1}, {width:513}, {height:257}, {steps:24},
  ]) assert.equal(reuse.canReuse({...state,...changed},150),false)
  state.noise.needsUpdate=true
  assert.equal(reuse.canReuse(state,150),false)
  reuse.invalidate();assert.equal(reuse.canReuse(state,150),false)
})

test("night atlas fades refresh stationary clouds without discarding every frame", () => {
  const {lightStep}=load("cloud-lighting")
  const u: Record<string, any>={lightsEnabled:{value:1}, nightDetailMap:{value:{}}, nightDetailFade:{value:0}, nightOverlap:{value:{z:0}}}
  const steps=new Set()
  for(let i=0;i<=350;i++){
    u.nightDetailFade.value=i/350
    steps.add(lightStep(u))
  }
  assert.equal(steps.size,13)
  const settled=lightStep(u)
  u.nightOverlap.value.z=.5
  assert.notEqual(lightStep(u),settled)
  u.lightsEnabled.value=0
  assert.equal(lightStep(u),0)
  u.lightsEnabled.value=1
  u.nightDetailMap.value=null
  assert.equal(lightStep(u),0)
})
