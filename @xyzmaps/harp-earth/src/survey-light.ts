import type { Object3D, Vector2, Vector3 } from "three";
import type { Sky, Environment } from "./render-types";
import * as cloudShadowCacheModule from "./cloud-shadow-cache.ts";
import * as aerialViewModule from "./aerial-view.ts";
import * as environmentModule from "./environment.ts";
import * as atmosphereModule from "./atmosphere.ts";
const atmosphere = atmosphereModule.glsl;
const weather = environmentModule.glsl;
const aerial = aerialViewModule.coordinates;
const shadow = cloudShadowCacheModule.coordinates;

// Share the native terrain's radiometric curve, sun transmittance and clouds.
// The source photography already contains directional shadows: use its regional
// daylight exposure, leaving measured wall geometry and photographic shading intact.
function attachSurveyLight(shader: import("three").WebGLProgramParametersWithUniforms, sky: Sky, environment: Environment) {
    Object.assign(shader.uniforms, sky.uniforms, environment.uniforms);
    const atlas = !!sky.aerial;
    shader.vertexShader =
        "varying vec3 surveyRelative;\n" +
        shader.vertexShader.replace(
            "#include <project_vertex>",
            "#include <project_vertex>\n surveyRelative=(modelMatrix*vec4(transformed,1.)).xyz*.001;"
        );
    shader.fragmentShader =
        `#define ATMOSPHERE_STEPS 2
        varying vec3 surveyRelative;
        ${environment.localLights ? "#define EARTH_LOCAL_LIGHTS" : ""}
        ${atmosphere}
        ${atlas ? aerial : ""}
        ${atlas ? "#define EARTH_CLOUD_SHADOW_CACHE\n" + shadow : ""}
        ${weather}
        vec3 surveyRadiance(vec3 albedo,float incidence,vec3 emission,vec3 normal){
            vec3 point=cameraKm+surveyRelative;
            float day=dot(normalize(point),sunDirection);
            float scale=incidence<0. ? mix(max(day,0.),.52+.33*max(day,0.),smoothstep(-.02,.12,day)) : photoDiffuse(day,incidence);
            vec3 skyLight=surfaceAmbient(normalize(point),normal,day,vec3(.025)+vec3(.28,.34,.43)*smoothstep(-.12,.18,day));
            vec3 direct=sunlight(point)*cloudShadow(point)*scale;
            float distance=length(surveyRelative);vec3 ray=surveyRelative/max(.00001,distance),trans;
            vec3 haze;
            ${atlas ? "if(aerialViewEnabled>.5 && distance<192.)haze=cachedAerial(ray,distance,trans);else" : ""}
                haze=aerialPerspective(cameraKm,ray,distance,trans);
            return displayColor((emission+photographicReflectance(albedo,day)*(skyLight+direct))*trans+haze);
        }
        vec3 surveyLight(vec3 albedo,float incidence){return surveyRadiance(albedo,incidence,vec3(0.),normalize(cameraKm+surveyRelative));}\n` +
        // displayColor already encodes the result for the canvas.
        shader.fragmentShader.replace("#include <colorspace_fragment>", "");
}
function createSurveyTerrainMask(THREE: typeof import("../three"), camera: import("three").PerspectiveCamera, group: Object3D, visibility: { value: number; }, clipRange: { value: number; }, resolution: Vector2) {
    const maskRay = new THREE.Raycaster(), screen = new THREE.Vector3(), forward = new THREE.Vector3();
    const maskHits: import("three").Intersection[] = [];
    const fraction = (value: number) => value - Math.floor(value);
    return function masksTerrain(point: Vector3) {
        if (!visibility.value) return false;
        screen.copy(point).project(camera);
        if (Math.abs(screen.x) > 1 || Math.abs(screen.y) > 1 || Math.abs(screen.z) > 1)
            return false;
        // Photomesh vertices are rendered camera-relative. Follow the same
        // screen ray and stipple threshold as the stencil-writing shader.
        const x = Math.floor((screen.x * 0.5 + 0.5) * resolution.x);
        const y = Math.floor((screen.y * 0.5 + 0.5) * resolution.y);
        const threshold = fraction(52.9829189 * fraction(x * 0.06711056 + y * 0.00583715));
        maskRay.ray.direction.copy(point).sub(camera.position).normalize();
        const forwardCosine = maskRay.ray.direction.dot(camera.getWorldDirection(forward));
        if (forwardCosine <= 0) return false;
        maskRay.near = camera.near / forwardCosine;
        maskRay.far = camera.far / forwardCosine;
        // TilesGroup.raycast only visits active tiles. The stencil also includes
        // resident parents attached by our photomesh fallback.
        maskRay.intersectObjects(group.children, true, maskHits);
        const masked = maskHits.some(hit => {
            const mesh = hit.object as import("three").Mesh;
            let object: Object3D | null = mesh;
            const material = Array.isArray(mesh.material)
                ? mesh.material[hit.face!.materialIndex]
                : mesh.material;
            if (!material?.visible || !material.stencilWrite || material.stencilRef !== 64)
                return false;
            while (object && object !== group) {
                if (!object.visible) return false;
                object = object.parent;
            }
            const distance = hit.distance;
            const weight = visibility.value * (1 - THREE.MathUtils.smoothstep(
                distance, 0.72 * clipRange.value, clipRange.value
            ));
            return weight > 0 && weight >= threshold;
        });
        maskHits.length = 0;
        return masked;
    };
}
export { attachSurveyLight, createSurveyTerrainMask };
