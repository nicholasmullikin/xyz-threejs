import type { MapView } from "@xyzmaps/harp-mapview";
import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";
import { EarthLens, lensParam, lensProjection, parseLens } from "./lens";

export function createPhotoCamera(THREE: typeof import("../three"), map: MapView) {
    let current: EarthLens | undefined;
    let original: { calculation: MapView["fovCalculation"]; focal: number } | undefined;
    let projection: ReturnType<typeof lensProjection> | undefined;
    let pass: ReturnType<typeof createPass> | undefined;

    function createPass() {
        const geometry = new THREE.PlaneGeometry(2, 2, 128, 72);
        const uniforms = { frame: { value: new THREE.FramebufferTexture(1, 1) }, gain: { value: 1 } };
        const material = new THREE.ShaderMaterial({
            uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
            vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
            fragmentShader: `uniform sampler2D frame; uniform float gain; varying vec2 vUv;
                void main(){ gl_FragColor=vec4(texture2D(frame,vUv).rgb * gain,1.); }`
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        function render() {
            const { renderer, canvas } = map;
            if (!canvas.width || !canvas.height || renderer.getRenderTarget()) return;
            const frame = uniforms.frame;
            if (frame.value.image.width !== canvas.width || frame.value.image.height !== canvas.height) {
                frame.value.dispose();
                frame.value = new THREE.FramebufferTexture(canvas.width, canvas.height);
                frame.value.magFilter = frame.value.minFilter = THREE.LinearFilter;
            }
            renderer.copyFramebufferToTexture(frame.value);
            renderer.render(mesh, map.camera);
        }
        map.addEventListener(MapViewEventNames.AfterRender, render);
        return {
            configure(p: ReturnType<typeof lensProjection>, ev: number) {
                // Earth shaders already output display RGB. Approximate exposure before display gamma.
                uniforms.gain.value = 2 ** (ev / 2.2);
                const { position, uv } = geometry.attributes;
                for (let i = 0; i < uv.count; i++) {
                    const [u, v] = p.uv(position.getX(i), position.getY(i));
                    uv.setXY(i, u, v);
                }
                uv.needsUpdate = true;
            },
            dispose() {
                map.removeEventListener(MapViewEventNames.AfterRender, render);
                uniforms.frame.value.dispose();
                geometry.dispose();
                material.dispose();
            }
        };
    }

    function apply() {
        if (!current || !(map.camera.aspect > 0 && Number.isFinite(map.camera.aspect))) return;
        projection = lensProjection(current, map.camera.aspect);
        map.setFovCalculation({ type: "lens", fov: projection.renderFov });
        if (current.format === "iss" || current.radial || current.roll || current.ev) {
            pass ??= createPass();
            pass.configure(projection, current.ev ?? 0);
        } else {
            releasePass();
        }
        map.update();
    }
    function releasePass() {
        pass?.dispose();
        pass = undefined;
    }
    function set(lens?: EarthLens) {
        if (lens) {
            const validated = parseLens(lensParam(lens));
            if (!validated) throw new RangeError("Invalid Earth lens");
            if (!current) {
                original = { calculation: map.fovCalculation, focal: map.focalLength };
            }
            current = validated;
            apply();
        } else if (original) {
            releasePass();
            if (original.calculation.type === "dynamic") {
                // Dynamic FOV preserves the last pixel focal length across resizes.
                const height = map.renderer.getSize(new THREE.Vector2()).height;
                map.setFovCalculation({ type: "fixed", fov: 360 / Math.PI * Math.atan(height / (2 * original.focal)) });
            }
            map.setFovCalculation(original.calculation);
            original = current = projection = undefined;
            map.update();
        }
    }
    map.addEventListener(MapViewEventNames.Resize, apply);
    return {
        set,
        dispose() {
            map.removeEventListener(MapViewEventNames.Resize, apply);
            releasePass();
        },
        get current() { return current; },
        get projection() { return projection; }
    };
}
