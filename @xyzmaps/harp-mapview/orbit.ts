// A synchronous spherical camera for a scene with no tiles, labels or picking.
// MapView can take ownership of its renderer, scene and camera in place.
import { MapViewEventNames } from "./events";
import { EarthConstants, GeoCoordinates, GeoCoordinatesLike, sphereProjection } from "@xyzmaps/harp-geoutils";
import { MathUtils, Matrix4, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { CameraUtils } from "./lib/CameraUtils";
import type { ClipPlanesEvaluator } from "./lib/ClipPlanesEvaluator";
import { EventDispatcher } from "./lib/EventDispatcher";
import { DEFAULT_FOV_CALCULATION } from "./lib/FovCalculation";
import type { MapView } from "./lib/MapView";

export class OrbitView extends EventDispatcher {
    readonly scene = new Scene();
    readonly camera = new PerspectiveCamera();
    private readonly tangent = { position: this.camera.position, xAxis: new Vector3(),
        yAxis: new Vector3(), zAxis: new Vector3() };
    private readonly basis = new Matrix4();
    private readonly focus = new GeoCoordinates(0, 0);
    private distance = 0;
    private pitch = 0;
    private yaw = 0;
    private frames = 0;
    private owner?: MapView;
    disposed = false;
    prepareRenderTiles?: () => void;

    constructor(readonly renderer: WebGLRenderer, private readonly clipping: ClipPlanesEvaluator) {
        super();
        const canvas = renderer.domElement;
        const width = canvas.clientWidth || canvas.width || 1;
        const height = canvas.clientHeight || canvas.height || 1;
        this.renderer.autoClear = false;
        this.renderer.info.autoReset = false;
        this.camera.up.set(0, 0, 1);
        this.camera.aspect = width / height;
        CameraUtils.setVerticalFov(this.camera, MathUtils.degToRad(DEFAULT_FOV_CALCULATION.fov), height);
    }

    get canvas() { return this.renderer.domElement; }
    get mapView() { return this.owner; }
    get target() { return this.owner?.target ?? this.focus; }
    get targetDistance() { return this.owner?.targetDistance ?? this.distance; }
    get tilt() { return this.owner?.tilt ?? this.pitch; }
    get heading() { return this.owner?.heading ?? this.yaw; }
    get frameNumber() { return this.owner?.frameNumber ?? this.frames; }
    get dynamicPixelRatio() { return this.owner?.dynamicPixelRatio; }
    get pixelRatio() { return this.renderer.getPixelRatio(); }
    set pixelRatio(value) {
        if (this.owner) this.owner.pixelRatio = value;
        else if (value !== this.pixelRatio) this.renderer.setPixelRatio(value);
    }
    get zoomLevel() {
        return this.owner?.zoomLevel ?? Math.log2(EarthConstants.EQUATORIAL_CIRCUMFERENCE *
            CameraUtils.getFocalLength(this.camera)! / (256 * this.distance));
    }
    resize(width: number, height: number) {
        if (this.owner) return this.owner.resize(width, height);
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        CameraUtils.setFocalLength(this.camera, CameraUtils.getFocalLength(this.camera)!, height);
        this.update();
    }

    lookAt(pose: { target: GeoCoordinatesLike; distance: number; heading: number; tilt: number }) {
        if (this.owner) return this.owner.lookAt(pose);
        this.focus.copy(pose.target);
        this.distance = pose.distance;
        this.pitch = pose.tilt;
        this.yaw = pose.heading;
        const { xAxis, yAxis, zAxis } = this.tangent;
        sphereProjection.localTangentSpace(this.focus, this.tangent);
        this.camera.setRotationFromMatrix(this.basis.makeBasis(xAxis, yAxis, zAxis));
        this.camera.rotateZ(-MathUtils.degToRad(pose.heading));
        this.camera.rotateX(MathUtils.degToRad(pose.tilt));
        this.camera.translateZ(pose.distance);
        this.update();
    }

    update() {
        if (this.owner) this.owner.update();
        else if (!this.disposed) this.dispatchEvent({ type: MapViewEventNames.Update });
    }

    renderSync(now?: number) {
        if (this.disposed) return;
        if (this.owner) return this.owner.renderSync(now);
        this.frames++;
        this.dispatchEvent({ type: MapViewEventNames.Render });
        const { near, far } = this.clipping.evaluateClipPlanes(this.camera, sphereProjection);
        this.camera.near = near;
        this.camera.far = far;
        this.camera.updateProjectionMatrix();
        this.camera.updateMatrixWorld();
        this.renderer.info.reset();
        this.renderer.clear();
        this.prepareRenderTiles?.();
        this.renderer.render(this.scene, this.camera);
        this.dispatchEvent({ type: MapViewEventNames.AfterRender });
    }

    /** @internal Called once by the adopting MapView. */
    attach(map: MapView) {
        this.owner = map;
        map.lookAt({ target: this.focus, distance: this.distance, tilt: this.pitch, heading: this.yaw });
        map.prepareRenderTiles = this.prepareRenderTiles;
        this.prepareRenderTiles = undefined;
        for (const type of [MapViewEventNames.Render, MapViewEventNames.AfterRender])
            map.addEventListener(type, () => this.dispatchEvent({ type }));
        map.addEventListener(MapViewEventNames.Dispose, () => this.release());
    }

    private release() {
        this.disposed = true;
        this.dispatchEvent({ type: MapViewEventNames.Dispose });
        super.dispose();
    }

    dispose() {
        if (this.disposed) return;
        if (this.owner) return this.owner.dispose();
        this.release();
        this.renderer.dispose();
        this.renderer.forceContextLoss();
    }
}
