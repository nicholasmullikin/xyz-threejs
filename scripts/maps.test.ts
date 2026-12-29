import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import * as THREE from "three";
import * as earthThree from "@xyzmaps/harp-earth/three";
import { GeoCoordinates, isGeoCoordinatesLike, sphereProjection, TileKey, webMercatorTilingScheme } from "@xyzmaps/harp-geoutils";
import { CameraUtils } from "@xyzmaps/harp-mapview/lib/CameraUtils";
import { OrbitView } from "@xyzmaps/harp-mapview/orbit";
import { ConcurrentDecoderFacade, DataSource, MapView, MapViewEventNames, MapViewUtils, TileLoaderState, VisibleTileSet } from "@xyzmaps/harp-mapview";
import { PNGTileDecoder } from "@xyzmaps/harp-terrain-datasource/src/png/tile-decoder.ts";
import { TileGeometryCreator } from "@xyzmaps/harp-mapview/lib/geometry/TileGeometryCreator";
import { DataProvider, TileLoader, TileInfoLoader } from "@xyzmaps/harp-mapview-decoder";
import { MapControls } from "@xyzmaps/harp-map-controls";
import { BuildingsDataSource } from "@xyzmaps/harp-earth/src/building-data-source";
import { EarthTerrainDataSource } from "@xyzmaps/harp-earth/src/terrain-data-source";
import { TerrainDataSource } from "@xyzmaps/harp-terrain-datasource";
import { QuantizedMeshTileDecoder } from "@xyzmaps/harp-terrain-datasource/src/quantized-mesh/tile-decoder.ts";
import { createTerrainTransitions } from "@xyzmaps/harp-terrain-datasource/geomorph/terrain-transition.ts";
import decode from "@xyzmaps/quantized-mesh-decoder";

function testTiles(tileCacheSize: number, tasks: unknown[] = []) {
    type Args = ConstructorParameters<typeof VisibleTileSet>;
    const queue = { add(task: unknown) { tasks.push(task); return true; } };
    return new VisibleTileSet(null!, null!, { tileCacheSize } as Args[2], queue as Args[3]);
}

// Verify the injected namespace also covers dynamically accessed Three.js members.
test("geographic coordinates accept missing or undefined altitude", () => {
    const point = { latitude: 34, longitude: -119 };
    assert.ok(isGeoCoordinatesLike(point));
    assert.ok(isGeoCoordinatesLike({ ...point, altitude: undefined }));
    assert.ok(!isGeoCoordinatesLike({ ...point, altitude: "0" }));
});

test("Earth exports every Three.js member used by its rendering modules", () => {
    const names = new Set(["RGBA_BPTC_Format", "RGB_ETC2_Format"]);
    for (const dir of ["harp-earth/src", "harp-examples/src/earth", "harp-terrain-datasource/geomorph"]) {
        const root = "@xyzmaps/" + dir;
        for (const file of readdirSync(root).filter(name => /\.ts$/.test(name))) {
            const code = readFileSync(root + "/" + file, "utf8");
            for (const match of code.matchAll(/\bTHREE\.(\w+)/g)) names.add(match[1]);
        }
    }
    for (const name of names) {
        assert.notEqual(Reflect.get(earthThree, name), undefined, "Missing THREE." + name);
        assert.equal(Reflect.get(earthThree, name), Reflect.get(THREE, name));
    }
});

test("only lens mode permits telephoto FOVs on both axes", () => {
    const camera = new THREE.PerspectiveCamera(40, 0.5);
    const radians = THREE.MathUtils.degToRad;
    CameraUtils.setVerticalFov(camera, radians(2), 800);
    assert.ok(Math.abs(CameraUtils.getHorizontalFov(camera) - radians(10)) < 1e-10);
    CameraUtils.setVerticalFov(camera, radians(2), 800, radians(0.01));
    assert.ok(Math.abs(camera.fov - 2) < 1e-10);
    assert.ok(Math.abs(CameraUtils.getFocalLength(camera)! - 400 / Math.tan(radians(1))) < 1e-8);
});

test("orbit camera matches MapView at the same pose and releases its renderer once", () => {
    let released = 0;
    const canvas = { width: 390, height: 844 } as HTMLCanvasElement;
    const view = new OrbitView({ domElement: canvas, info: {}, dispose() { released++; }, forceContextLoss() {} } as unknown as THREE.WebGLRenderer, require("@xyzmaps/harp-earth/src/math").clipPlanes);
    for (const [latitude, longitude, altitude, distance, heading, tilt] of [
        [38.5, -98.5, 0, 62500000, 0, 0],
        [38.5, -98.5, 0, 4900000, 0, 36],
        [-55, 175, 12, 2000000, 28, 47]
    ]) {
        const target = new GeoCoordinates(latitude, longitude, altitude);
        view.lookAt({ target, distance, heading, tilt });
        const rotation = MapViewUtils.getCameraRotationAtTarget(sphereProjection, target, -heading, tilt);
        const position = MapViewUtils.getCameraPositionFromTargetCoordinates(target, distance, -heading, tilt, sphereProjection);
        assert.ok(view.camera.position.distanceTo(position) < 1e-6);
        assert.ok(1 - Math.abs(view.camera.quaternion.dot(rotation)) < 1e-12);
    }
    assert.throws(() => new MapView({ canvas: {} as HTMLCanvasElement, orbit: view, projection: sphereProjection }), /same canvas/);
    view.dispose();
    view.dispose();
    assert.equal(released, 1);
    assert.throws(() => new MapView({ canvas, orbit: view, projection: sphereProjection }), /active/);
});

const key = TileKey.fromRowColumnLevel(2, 2, 4);
const fixture = (name: string) => Uint8Array.from(readFileSync(
    `@xyzmaps/quantized-mesh-decoder/src/assets/tile-${name}.terrain`
)).buffer;

function stubWorker(t: TestContext) {
    t.mock.method(ConcurrentDecoderFacade, "getTileDecoder", () => ({
        async connect() {}, configure() {}, dispose() {}
    }));
}

test("decoding a cached quantized mesh twice preserves the source bytes", () => {
    const buffer = fixture("opentin"), original = buffer.slice(0);
    const first = decode(buffer);
    assert.deepEqual(decode(buffer).triangleIndices, first.triangleIndices);
    assert.deepEqual(buffer, original);
});

test("metadata uses the declared UTF-8 byte length within the extension", () => {
    const tile = Buffer.from(fixture("with-metadata-extension"));
    const start = tile.indexOf('{"geometricerror"');
    assert.ok(start > 8);
    const bytes = Buffer.from(JSON.stringify({ name: "Zürich" }));
    const length = tile.readUInt32LE(start - 4);
    tile.fill(32, start, start + length);
    bytes.copy(tile, start);
    assert.deepEqual(decode(tile.buffer).extensions.metadata, { name: "Zürich" });
    tile.writeUInt32LE(length + 1, start - 4);
    assert.throws(() => decode(tile.buffer), RangeError);
});

test("terrain source registers, forwards cancellation and supplies renderable groups", async t => {
    stubWorker(t);
    const signal = new AbortController().signal;
    const source = new TerrainDataSource({
        tilingScheme: webMercatorTilingScheme,
        concurrentDecoderServiceName: "test", concurrentDecoderScriptUrl: "test.js",
        async fetchTile(k, s) {
            assert.equal(k, key);
            assert.equal(s, signal);
            return fixture("opentin");
        }
    });
    await source.connect();
    assert.equal(source.ready(), true);
    const tile = await new QuantizedMeshTileDecoder().decodeTile(await source.dataProvider().getTile(key, signal));
    TileGeometryCreator.instance.initDecodedTile(tile);
    const geometry = tile.geometries[0];
    assert.ok(geometry.groups[0].count > 0);
    assert.equal(geometry.groups[0].count * 2, geometry.index!.buffer.byteLength);
    source.dispose();
});

test("unrelated AbortErrors fail loaders while explicit cancellation stays canceled", async t => {
    t.mock.method(console, "error", () => {});
    const abort = async () => { throw new DOMException("provider timeout", "AbortError"); };
    for (const phase of ["getTile", "decodeTile", "getTileInfo", "cancel"]) {
        const source = { name: "fixture" } as DataSource;
        const provider = { getTile: async () => new ArrayBuffer(8) } as unknown as DataProvider;
        const decoder = { decodeTile: abort, getTileInfo: abort } as unknown as ConstructorParameters<typeof TileLoader>[3];
        const loader = phase === "getTileInfo" ? new TileInfoLoader(source, key, provider, decoder) : new TileLoader(source, key, {
            getTile: phase === "getTile" ? abort : async () => new ArrayBuffer(8)
        } as unknown as DataProvider, decoder);
        const done = loader.loadAndDecode();
        if (phase === "cancel") loader.cancel();
        const expected = phase === "cancel" ? TileLoaderState.Canceled : TileLoaderState.Failed;
        await assert.rejects(done, error => error === expected);
        assert.equal(loader.state, expected);
    }
});

test("building approach warms four native tiles and respects the Mercator limits", t => {
    stubWorker(t);
    const source = new BuildingsDataSource({} as ConstructorParameters<typeof BuildingsDataSource>[0]);
    t.after(() => source["buildingProvider"]["dispose"]());
    const calls: [number, number][] = [];
    const loaders = [{ priority: 0 }, { priority: 2 }];
    source.attach({
        frameNumber: 42,
        visibleTileSet: {
            getTile(owner: BuildingsDataSource, key: TileKey, offset: number, frame: number) {
                assert.equal(owner, source);
                assert.deepEqual([key.level, offset, frame], [14, 0, 42]);
                calls.push([key.column, key.row]);
                return { tileLoader: loaders[calls.length - 1] };
            }
        }
    } as unknown as MapView);
    source.warmCenter(-1, 10);
    assert.deepEqual(loaders.map(l => l.priority), [1, 2]);
    assert.deepEqual(calls.splice(0), [[16383, 10], [0, 10], [16383, 11], [0, 11]]);
    source.warmCenter(5, -1);
    source.warmCenter(5, 16383);
    assert.deepEqual(calls, [[5, 0], [6, 0], [5, 16383], [6, 16383]]);
});

test("a constrained approach defers new side blocks but keeps cached neighbors", t => {
    stubWorker(t);
    const source = new BuildingsDataSource({} as ConstructorParameters<typeof BuildingsDataSource>[0]);
    t.after(() => source["buildingProvider"]["dispose"]());
    source.attach({
        target: new GeoCoordinates(0, 0),
        visibleTileSet: { peekCachedTile: (_: unknown, key: TileKey) => key.column === 8191 ? {} : undefined }
    } as unknown as MapView);
    source.enabled = true;
    const allowed = (column: number) => source.canGetTile(14, TileKey.fromRowColumnLevel(8192, column, 14));
    source.approachFilter = key => key.column === 8192;
    assert.deepEqual([8191, 8192, 8193].map(allowed), [true, true, false]);
    source.approachFilter = undefined;
    assert.equal(allowed(8193), true);
});

test("queued and active buildings cancel independently of shared metadata", async t => {
    stubWorker(t);
    let finish, requests = 0;
    t.mock.method(globalThis, "fetch", async (url: string) => {
        if (!url.endsWith("/planet")) return new Response(null, { status: 404 });
        requests++;
        return new Promise(resolve => { finish = resolve; });
    });
    const source = new BuildingsDataSource({} as ConstructorParameters<typeof BuildingsDataSource>[0]);
    const provider = source.dataProvider() as ReturnType<BuildingsDataSource["dataProvider"]> & { dispose(): void; waiters: unknown[]; byteLength: number; getTile(key: TileKey, signal?: AbortSignal): Promise<ArrayBuffer> };
    t.after(() => provider.dispose());
    const controllers = Array.from({ length: 50 }, () => new AbortController());
    const jobs: Promise<ArrayBufferLike>[] = controllers.map(c => provider.getTile(key, c.signal) as Promise<ArrayBufferLike>);
    await Promise.resolve();
    assert.equal(source.stats.pending, 4);
    controllers.slice(1).forEach(c => c.abort());
    for (const result of await Promise.allSettled(jobs.slice(1))) {
        { assert.equal(result.status, "rejected"); assert.equal(result.reason.name, "AbortError"); }
    }
    assert.equal(source.stats.pending, 1);
    assert.equal(provider.waiters.length, 0);
    assert.equal(requests, 1);
    finish!(Response.json({ tiles: ["https://fixture/{z}/{x}/{y}"] }));
    assert.equal((await jobs[0]).byteLength, 0);
    assert.equal(source.stats.pending, 0);
});

test("a missed recovery probe marks cached offscreen terrain for retained refresh", t => {
    stubWorker(t);
    const source = new EarthTerrainDataSource("fixture");
    t.after(() => source.dispose());
    const endpoint = Reflect.get(source.dataProvider(), "endpoint");
    endpoint.held.add(key);
    const tasks: unknown[] = [];
    const tiles = testTiles(1, tasks);
    const tile = { tileKey: key, dataSource: source, hasGeometry: true, offset: 0, memoryUsage: 1024 };
    tiles["m_dataSourceCache"].set(key.mortonCode(), 0, source, tile as unknown as import("@xyzmaps/harp-mapview").Tile);
    source.attach({
        getCachedTile() {},
        getDataSourceTiles: () => tiles.dataSourceTileList[0],
        markTilesDirty: tiles.markTilesDirty.bind(tiles)
    } as unknown as MapView);
    endpoint.refresh(true);
    assert.equal(tasks.length, 0);
    assert.equal(tiles["getTileImpl"](source, key, 0, false, 1), tile);
    assert.equal(tasks.length, 1);
    tiles["getTileImpl"](source, key, 0, false, 2);
    assert.equal(tasks.length, 1);
});

test("orbit keeps the picked mountain or fallback globe point under the pointer", () => {
    for (const [x, y, altitude] of [[0, 0, 4300], [0.3, -0.2, 4300], [0.3, -0.2, 0]]) {
        const camera = new THREE.PerspectiveCamera(40, 1.5, 1, 50000);
        camera.position.z = 6378137 + 18000;
        const map = { camera, projection: sphereProjection, canvas: { clientWidth: 900, clientHeight: 600 } } as unknown as MapView;
        const mapWithElevation = map as unknown as { elevationProvider: { getCameraTarget(camera: THREE.Camera): THREE.Vector3 | null | undefined; rayCast(x: number, y: number): THREE.Vector3 | null | undefined } };
        const pick = (u: number, v: number) => MapViewUtils.rayCastWorldCoordinates(map, u, v, altitude);
        const anchor = pick(x, y);
        mapWithElevation.elevationProvider = {
            getCameraTarget: () => altitude ? pick(0, 0) : undefined,
            rayCast: (px: number, py: number) => altitude ? pick(px / 450 - 1, 1 - py / 300) : undefined
        };
        MapViewUtils.orbitAroundScreenPoint(map, {
            center: { x, y }, deltaAzimuth: 0.1, deltaTilt: 0.5, maxTiltAngle: 1.5
        });
        assert.ok(Math.abs(camera.position.y) > 1000, "camera did not orbit");
        assert.ok(anchor!.distanceTo(pick(x, y)!) < 0.001, "orbit pivot moved");
    }
});

test("pan glide follows input velocity across render rates and stops on a hold or disposal", t => {
    let now = 0;
    t.mock.method(performance, "now", () => now);
    for (const projection of [{ type: 0 }, sphereProjection]) {
        for (const [inputMs, frameMs] of [[25, 33], [10, 7], [40, 1200]]) {
            const map = Object.assign(new THREE.EventDispatcher<Record<MapViewEventNames, object>>(), {
                renderer: { domElement: new EventTarget() },
                camera: new THREE.PerspectiveCamera(), projection, update() {}
            });
            const controls = new MapControls(map as unknown as MapView);
            const listening = () => map.hasEventListener(MapViewEventNames.AfterRender, controls["handlePan"]);
            const globe = projection === sphereProjection;
            const from = new THREE.Vector3(1, 0, 0);
            const angle = inputMs / 10000;
            const to = globe ? new THREE.Vector3(Math.cos(angle), -Math.sin(angle), 0)
                : new THREE.Vector3(1 - angle, 0, 0);
            const position = () => globe ? map.camera.rotation.z : map.camera.position.x;
            now = 0;
            for (now = inputMs; now <= 1200; now += inputMs) {
                controls["panFromTo"](from, to, now);
            }
            assert.ok(!listening());
            assert.ok(Math.abs(position() - 0.12) < 1e-8);
            now = 1200;
            controls["releasePan"](now);
            assert.ok(listening());
            for (; now < 2200; now += frameMs) controls["handlePan"]();
            controls["handlePan"]();
            assert.ok(!listening());
            assert.ok(Math.abs(position() - 0.145) < 1e-6);
            controls["panFromTo"](from, to, now);
            controls["releasePan"](now + 200);
            assert.ok(!listening());
            controls["panFromTo"](to, from, now + 225);
            controls["releasePan"](now + 225);
            assert.ok(listening());
            const before = position();
            now += 250;
            controls["handlePan"]();
            assert.ok(position() < before);
            assert.ok(map.hasEventListener(MapViewEventNames.Dispose, controls.dispose));
            controls.dispose();
            assert.ok(!listening());
            assert.ok(!map.hasEventListener(MapViewEventNames.Dispose, controls.dispose));
        }
    }
});

test("PNG decoder survives transfer of a prior tile's index buffer", async () => {
    // 2x2 Terrarium pixels with elevations 0, 1, 2 and 3 metres.
    const png = Uint8Array.from(Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNoYGBoYGRgaGBiaGBmAAAQJwIHdhEHdQAAAABJRU5ErkJggg==",
        "base64"
    )).buffer;
    const decoder = new PNGTileDecoder();
    decoder.configure({}, { widthSegments: 1, heightSegments: 1 });
    for (let i = 0; i < 2; i++) {
        const tile = await decoder.decodeTile(png);
        TileGeometryCreator.instance.initDecodedTile(tile);
        assert.equal(tile.minGeometryHeight, 0);
        assert.equal(tile.maxGeometryHeight, 3);
        const geometry = tile.geometries[0];
        assert.equal(geometry.groups[0].count, 6);
        assert.equal(geometry.index!.buffer.byteLength, 12);
        structuredClone(tile, { transfer: [geometry.index!.buffer] });
    }
});

test("a departing ridge supplies its current height without spending the replacement's budget", () => {
    const map = { canvas: { height: 720 }, camera: new THREE.PerspectiveCamera(), update() {} };
    const transition = createTerrainTransitions(THREE, map as unknown as MapView, 9, undefined);
    function patch(ridge: number) {
        const geometry = new THREE.PlaneGeometry(2, 2, 2, 2);
        const position = geometry.attributes.position;
        (position as THREE.BufferAttribute).setZ(4, ridge);
        const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
            uniforms: { terrainSourceScale: { value: 0 }, terrainNormalMix: { value: 0 } }
        }));
        return {
            z: 10, x: 0, y: 0, position, geometry, mesh, surfaceCount: position.count,
            matrix: new THREE.Matrix4(), inverseRotation: new THREE.Matrix3(),
            tile: {
                objects: [mesh], invalidateResourceInfo() {},
                boundingBox: { distanceToPoint: () => 100, extents: new THREE.Vector3(1, 1, 1) }
            }
        } as unknown as import("@xyzmaps/harp-terrain-datasource/geomorph/terrain-record").TerrainRecord & { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> };
    }
    function height(t: import("@xyzmaps/harp-terrain-datasource/geomorph/terrain-record").TerrainRecord & { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> }) {
        const offset = (t.geometry.attributes.terrainSourceOffset as THREE.BufferAttribute | undefined)?.getX(4) ?? 0;
        return t.position.getZ(4) + offset * t.mesh.material.uniforms.terrainSourceScale.value;
    }
    const first = patch(32), next = patch(42);
    transition([patch(8)], false, 0);
    transition([first], false, 16);
    transition([first], true, 32);
    const before = height(first);
    assert.ok(before > 8 && before < 32);
    transition([next], false, 32);
    assert.ok(Math.abs(height(next) - before) < 0.001);
});

test("a timed-out building metadata request retries and disposal settles the queue", async t => {
    stubWorker(t);
    const timers: { fn: () => void; ms: number }[] = [];
    t.mock.method(globalThis, "setTimeout", (fn: TimerHandler, ms = 0) => timers.push({ fn: fn as () => void, ms }));
    const requests: (AbortSignal | null | undefined)[] = [];
    t.mock.method(globalThis, "fetch", (_: RequestInfo | URL, { signal }: RequestInit) => new Promise((resolve, reject) => {
        requests.push(signal);
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    const source = new BuildingsDataSource({} as ConstructorParameters<typeof BuildingsDataSource>[0]);
    await source.connect();
    const provider = source.dataProvider() as ReturnType<BuildingsDataSource["dataProvider"]> & { dispose(): void };
    const jobs = Array.from({ length: 6 }, () => provider.getTile(key));
    const flush = () => new Promise(resolve => setImmediate(resolve));
    await flush();
    assert.equal(requests.length, 1);
    const timeout = timers.shift();
    assert.equal(timeout!.ms, 15000);
    timeout!.fn();
    await flush();
    assert.equal(timers.length, 4);
    for (const timer of timers.splice(0)) timer.fn();
    await flush();
    assert.equal(requests.length, 2);
    assert.equal(source.stats.pending, 4);
    source.dispose();
    for (const result of await Promise.allSettled(jobs)) { assert.equal(result.status, "rejected"); assert.equal(result.reason.name, "AbortError"); }
    assert.equal(source.stats.pending, 0);
    assert.ok(requests.every(signal => signal?.aborted));
});

test("a late material is released once when its terrain tile is gone", async t => {
    stubWorker(t);
    let resolve, calls = 0, disposed = 0;
    const source = new TerrainDataSource({
        tilingScheme: webMercatorTilingScheme,
        concurrentDecoderServiceName: "fixture", concurrentDecoderScriptUrl: "fixture.js",
        fetchTile: async () => fixture("opentin"),
        getTileMaterial() {
            calls++;
            return new Promise(done => { resolve = done; });
        }
    });
    source.attach({ projection: webMercatorTilingScheme.projection, taskQueue: {}, update() {} } as unknown as MapView);
    await source.connect();
    t.after(() => source.dispose());
    const tile = source.getTile(key, true)!;
    const decoded = await new QuantizedMeshTileDecoder().decodeTile(fixture("opentin"));
    tile.acceptTileUpdate(decoded);
    tile.decodedTile = decoded;
    tile.updateGeometry();
    tile.updateGeometry();
    assert.equal(calls, 1);
    tile.dispose();
    const material = new THREE.MeshBasicMaterial();
    material.addEventListener("dispose", () => disposed++);
    resolve!(material);
    await new Promise(done => setImmediate(done));
    assert.equal(disposed, 1);
});

test("a visible failed tile retries through the queue, backing off until it succeeds", async t => {
    stubWorker(t);
    t.mock.method(console, "error", () => {});
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let requests = 0;
    const source = new TerrainDataSource({
        tilingScheme: webMercatorTilingScheme,
        concurrentDecoderServiceName: "test", concurrentDecoderScriptUrl: "test.js",
        async fetchTile() {
            if (++requests < 3) throw Error("offline");
            return new ArrayBuffer(0);
        }
    });
    const jobs: unknown[] = [];
    const tiles = testTiles(4, jobs);
    const map = { projection: webMercatorTilingScheme.projection, taskQueue: {}, frameNumber: 10, visibleTileSet: tiles };
    source.attach(map as unknown as MapView);
    await source.connect();
    t.after(() => source.dispose());
    const draw = () => tiles.getTile(source, key, 0, ++map.frameNumber);
    const tile = draw()!;
    for (const delay of [1000, 2000]) {
        await (jobs.shift() as { execute(): Promise<unknown> }).execute();
        t.mock.timers.tick(delay - 1);
        assert.equal(draw(), tile);
        assert.equal(jobs.length, 0);
        t.mock.timers.tick(1);
        assert.equal(draw(), tile);
        draw();
        assert.equal(jobs.length, 1);
    }
    await (jobs.shift() as { execute(): Promise<unknown> }).execute();
    assert.equal(requests, 3);
    assert.equal(tile.hasGeometry, true);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
    const geometry = t.mock.method(mesh.geometry, "dispose");
    const material = t.mock.method(mesh.material, "dispose");
    tile.objects.push(mesh);
    tile.dispose();
    assert.equal(geometry.mock.callCount(), 1);
    assert.equal(material.mock.callCount(), 1);
    assert.equal(tiles.peekCachedTile(source, key, 0), undefined);
    assert.equal(tiles.getCachedTile(source, key, 0, map.frameNumber), undefined);
    assert.notEqual(draw(), tile);
    tiles.clearTileCache();
    tiles.disposePendingTiles();
});

test("hidden building repairs evict only affected tiles and roof changes invalidate the rest", async t => {
    stubWorker(t);
    const source = new BuildingsDataSource({} as ConstructorParameters<typeof BuildingsDataSource>[0]);
    const tiles = testTiles(4);
    source.attach({
        projection: webMercatorTilingScheme.projection, taskQueue: {}, frameNumber: 10, update() {},
        markTilesDirty: tiles.markTilesDirty.bind(tiles)
    } as unknown as MapView);
    await source.connect();
    t.after(() => source.dispose());
    const first = TileKey.fromRowColumnLevel(1, 2, 14);
    const second = TileKey.fromRowColumnLevel(1, 3, 14);
    const a = tiles.getTile(source, first, 0, 10)!;
    const b = tiles.getTile(source, second, 0, 10)!;
    source["buildingProvider"].repair!(new Set([first.mortonCode()]));
    assert.equal(a.disposed, true);
    assert.equal(b.disposed, false);
    source.setRoofShapes(true);
    assert.equal(b.disposed, true);
});

test("invalid TileJSON is discarded and the next attempt uses fresh metadata", async t => {
    stubWorker(t);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let metadata = 0;
    t.mock.method(globalThis, "fetch", async (url: string) => {
        if (url.endsWith("/planet")) {
            return Response.json({ tiles: ++metadata === 1 ? [] : ["https://fixture/{z}/{x}/{y}"] });
        }
        assert.equal(url, "https://fixture/4/2/2");
        return new Response(new Uint8Array([1]));
    });
    const source = new BuildingsDataSource({} as ConstructorParameters<typeof BuildingsDataSource>[0]);
    await source.connect();
    t.after(() => source.dispose());
    const job = source["buildingProvider"].getTile(key);
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(1000);
    assert.equal((await job).byteLength, 1);
    assert.equal(metadata, 2);
    assert.equal(source.stats.failures, 1);
});

test("stalled building bodies release slots for queued tiles before retry", async t => {
    stubWorker(t);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let started = 0;
    t.mock.method(globalThis, "fetch", async (url: string) => {
        if (url.endsWith("/planet")) return Response.json({ tiles: ["https://fixture/{z}/{x}/{y}"] });
        if (++started <= 4) return { ok: true, arrayBuffer: () => new Promise(() => {}) };
        return new Response(new Uint8Array([1]));
    });
    const source = new BuildingsDataSource({} as ConstructorParameters<typeof BuildingsDataSource>[0]);
    await source.connect();
    t.after(() => source.dispose());
    const jobs = Array.from({ length: 5 }, (_, i) =>
        source["buildingProvider"].getTile(TileKey.fromRowColumnLevel(1, i, 14))
    );
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(started, 4);
    t.mock.timers.tick(15000);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(started, 5);
    assert.equal((await jobs[4]).byteLength, 1);
    t.mock.timers.tick(1000);
    await Promise.all(jobs);
    assert.equal(started, 9);
    assert.equal(source.stats.pending, 0);
});

test("corrupt regional relief can recover while the ancestor mesh is still loading", async t => {
    const regional = { kind: "bundled-relief", level: 4 };
    const coarse = { kind: "bundled-relief", level: 3 };
    let corruptCoarse = false;
    t.mock.method(ConcurrentDecoderFacade, "getTileDecoder", () => ({
        dispose() {},
        async decodeTile(data: ArrayBuffer | { kind: string; level: number }) {
            if (data === regional || (data === coarse && corruptCoarse))
                throw new Error("TerrainRasterError: corrupt fixture");
            return data;
        }
    }));
    const source = new EarthTerrainDataSource("");
    t.after(() => source.dispose());
    const provider = source.dataProvider() as ReturnType<EarthTerrainDataSource["dataProvider"]> & {
        baseline: {
            rejectPage(page: unknown): Promise<unknown>;
            read(tile: TileKey, signal: AbortSignal | undefined, repair: boolean, level: number): Promise<unknown>;
        };
        createDecoder(): { decodeTile(data: unknown, tile: TileKey, projection: typeof sphereProjection): Promise<{ kind?: string }> };
        fallback?: () => unknown;
    };
    const rejected: unknown[] = [];
    provider.baseline.rejectPage = async (page) => { rejected.push(page); };
    provider.baseline.read = async (tile, signal: AbortSignal | undefined, repair: boolean, level: number) => {
        assert.equal(tile, key);
        assert.equal(level, 3);
        return coarse;
    };
    const decoder = provider.createDecoder();
    assert.equal(await decoder.decodeTile(regional, key, sphereProjection), coarse);
    corruptCoarse = true;
    assert.equal((await decoder.decodeTile(regional, key, sphereProjection)).kind, "sea-level-fallback");
    assert.deepEqual(rejected, [regional, regional, coarse]);
    const parent = { kind: "parent-terrain-surface", terrainProvider: 4 };
    provider.fallback = () => parent;
    assert.equal(await decoder.decodeTile(regional, key, sphereProjection), parent);
});
