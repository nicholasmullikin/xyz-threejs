// Installed by the ISS recorder only. Both flights are fully dark, with clouds disabled.
module.exports = function installOffshore(samples: number[][]) {
  const {map, THREE} = window.probe
  const geometry = new THREE.BufferGeometry()
  const positions = [], weights = []
  for (const [longitude, latitude, intensity] of samples) {
    const a = longitude * Math.PI / 180, b = latitude * Math.PI / 180
    const r = 6378137 * Math.cos(b)
    positions.push(r * Math.cos(a), r * Math.sin(a), 6378137 * Math.sin(b))
    weights.push(intensity)
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute("intensity", new THREE.Float32BufferAttribute(weights, 1))
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float intensity;
      varying float light;
      void main() {
        vec3 ray = position - cameraPosition;
        float elevation = -dot(normalize(ray), normalize(position));
        vec3 eye = mat3(viewMatrix) * ray;
        gl_Position = projectionMatrix * vec4(eye, 1.0);
        // Approximate constant apparent width after the recording lens correction.
        gl_PointSize = 4.25 / max(0.42, -normalize(eye).z);
        light = pow(intensity, 0.84) * smoothstep(0.02, 0.88, elevation);
      }`,
    fragmentShader: `
      varying float light;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = dot(p,p);
        float psf = exp(-26.0*d) + 0.015 * exp(-12.0*d);
        gl_FragColor = vec4(vec3(1.0, 0.88, 0.80) * (0.81 * light * psf), 1.0);
      }`
  })
  const scene = new THREE.Scene()
  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  scene.add(points)
  const render = window.pose
  window.pose = (pose: number[][]) => {
    render(pose)
    window.beforeOffshore = window.captureEarthFrame('image/jpeg',.96)
    const renderer = map.renderer
    const clear = renderer.autoClear
    renderer.autoClear = false
    try { renderer.render(scene, map.camera) }
    finally { renderer.autoClear = clear }
  }
}
