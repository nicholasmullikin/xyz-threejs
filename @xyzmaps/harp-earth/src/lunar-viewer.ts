// Render the close-up on demand using the map's existing WebGL context.
function createLunarViewer(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView | import("@xyzmaps/harp-mapview/orbit").OrbitView, uniforms: Record<string, import("three").IUniform>, shader: string) {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "Moon close-up");
    dialog.style.cssText = "background:#080c13;color:#eef2f5;border:1px solid #45505c;border-radius:12px;padding:14px;max-width:90vw;font:14px system-ui";
    const close = document.createElement("button");
    close.textContent = "Close";
    close.style.cssText = "float:right;padding:.35em .8em;color:inherit;background:#26303b;border:0;border-radius:5px;cursor:pointer";
    const title = document.createElement("strong");
    title.textContent = "Moon";
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", "Magnified Moon at the simulation’s current phase, lunar north up");
    canvas.style.cssText = "display:block;width:min(74vw,64vh,500px);height:auto;clear:both";
    const credit = document.createElement("small");
    credit.textContent = "Lunar north up · NASA SVS / LROC / LOLA";
    dialog.append(title, close, canvas, credit);
    document.body.appendChild(dialog);
    close.onclick = () => dialog.close();
    const scene = new THREE.Scene(), camera = new THREE.Camera();
    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
        uniforms, depthTest: false, depthWrite: false,
        extensions: { derivatives: true, shaderTextureLOD: true },
        vertexShader: "varying vec2 pos;void main(){pos=position.xy;gl_Position=vec4(position.xy,0.,1.);}",
        fragmentShader: `precision highp float;varying vec2 pos;
${shader}
void main(){
 vec2 xy=pos*1.075;float r2=dot(xy,xy);
 vec3 bg=vec3(.031,.047,.075);
 if(r2>=1.){gl_FragColor=vec4(bg,1.);return;}
 vec3 pole=vec3(lunarFrame[0].z,lunarFrame[1].z,lunarFrame[2].z);
 vec3 right=normalize(cross(moonDirection,pole)),up=cross(right,moonDirection);
 vec3 normal=normalize(right*xy.x+up*xy.y-moonDirection*sqrt(1.-r2));
 gl_FragColor=vec4(mix(bg,displayColor(lunarRadiance(normal,moonDirection)),smoothstep(0.,.006,1.-r2)),1.);
}`
    });
    scene.add(new THREE.Mesh(geometry, material));
    function refresh() {
        if (!dialog.open) return;
        const size = Math.min(768, Math.max(128, Math.round(canvas.clientWidth * devicePixelRatio)));
        const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
        const renderer = map.renderer, previous = renderer.getRenderTarget();
        try {
            renderer.setRenderTarget(target);
            renderer.render(scene, camera);
            const raw = new Uint8Array(size * size * 4);
            renderer.readRenderTargetPixels(target, 0, 0, size, size, raw);
            canvas.width = canvas.height = size;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Canvas unavailable");
            if (!ctx) throw new Error("Canvas unavailable");
            const image = ctx.createImageData(size, size);
            for (let y = 0; y < size; y++)
                image.data.set(raw.subarray(y*size*4,(y+1)*size*4),(size-1-y)*size*4);
            ctx.putImageData(image, 0, 0);
        } finally {
            renderer.setRenderTarget(previous);
            target.dispose();
        }
    }
    return {
        open() { dialog.showModal(); refresh(); },
        refresh,
        dispose() { dialog.remove(); geometry.dispose(); material.dispose(); }
    };
}
export { createLunarViewer };
