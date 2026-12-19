import assert from "node:assert/strict";
import { test } from "node:test";
import { MapViewEventNames, MapView, WorkerBasedDecoder } from "@xyzmaps/harp-mapview";
import * as THREE from "three";
import { MapRenderingManager } from "@xyzmaps/harp-mapview/lib/composing/MapRenderingManager";
import getTileMaterial from "@xyzmaps/harp-terrain-datasource/example/src/get-tile-material.ts";
import { TileKey, webMercatorTilingScheme } from "@xyzmaps/harp-geoutils";

function mapFixture() {
    const map = Object.create(MapView.prototype);
    Object.assign(map, {
        m_listeners: new Map(),
        m_tileDataSources: [],
        m_connectedDataSources: new Set(),
        m_failedDataSources: new Set(),
        m_dataSourceUpdateListeners: new Map(),
        m_visibleTiles: { removeDataSource() {} },
        m_sceneEnvironment: { updateBackgroundDataSource() {} },
        m_languages: [],
        m_disposed: false,
        update() {},
        getTheme: async () => undefined
    });
    return map;
}
function source(name: string, connect = async () => {}) {
    const ds = new THREE.EventDispatcher() as THREE.EventDispatcher & { name: string; setTheme: () => unknown };
    Object.assign(ds, {
        name,
        addGroundPlane: false,
        attach() {},
        detach() {},
        connect,
        setEnableElevationOverlay() {},
        setLanguages() {},
        setTheme: async () => {}
    });
    return ds;
}

test("addDataSource dispatches a connection failure and resolves", async () => {
    const map = mapFixture(),
        ds = source("failed", async () => {
            throw Error("offline");
        });
    map.addEventListener(MapViewEventNames.DataSourceConnect, (event: any) => {
        if (event.error) map.error = event.error;
    });
    await map.addDataSource(ds);
    assert.equal(map.error.message, "offline");
    assert.equal(map["m_failedDataSources"].has("failed"), true);
});

test("removeDataSource clears updates and stale theme completion cannot reconnect", async () => {
    const map = mapFixture(),
        ds = source("slow");
    map.getTheme = async () => ({ styles: {} });
    let finishTheme, markStarted: any;
    const started = new Promise(resolve => {
        markStarted = resolve;
    });
    ds.setTheme = () =>
        new Promise(resolve => {
            finishTheme = resolve;
            markStarted();
        });
    const add = map.addDataSource(ds);
    await started;
    map.removeDataSource(ds);
    finishTheme!();
    await add;
    let updates = 0;
    map.update = () => updates++;
    ds.dispatchEvent({ type: MapViewEventNames.Update });
    assert.equal(updates, 0);
    assert.equal(map["m_connectedDataSources"].has("slow"), false);
});

test("reattaching the same source invalidates the earlier theme completion", async () => {
    const map = mapFixture(),
        ds = source("reused");
    map.getTheme = async () => ({ styles: {} });
    let finishFirst,
        markFirstStarted: any,
        calls = 0,
        connected = 0;
    const firstStarted = new Promise(resolve => {
        markFirstStarted = resolve;
    });
    ds.setTheme = () => {
        calls++;
        if (calls === 1)
            return new Promise(resolve => {
                finishFirst = resolve;
                markFirstStarted();
            });
        return Promise.resolve();
    };
    map.addEventListener(MapViewEventNames.DataSourceConnect, (event: any) => {
        if (event.dataSourceName === ds.name && !event.error) connected++;
    });
    const first = map.addDataSource(ds);
    await firstStarted;
    map.removeDataSource(ds);
    await map.addDataSource(ds);
    finishFirst!();
    await first;
    assert.equal(connected, 1);
    assert.equal(map.isDataSourceConnected(ds), true);
});

test("disposing a decoder during service creation destroys the late service", async () => {
    let finishCreate, markCreateStarted: any;
    const createStarted = new Promise(resolve => {
        markCreateStarted = resolve;
    });
    const operations: any[] = [];
    const pool = {
        addReference() {},
        removeReference() {},
        async connect() {},
        broadcastRequest: async (_service: any, request: any) => {
            operations.push(request.type);
            if (request.type === "create-service")
                await new Promise(resolve => {
                    finishCreate = resolve;
                    markCreateStarted();
                });
        }
    };
    const decoder = new WorkerBasedDecoder(pool as unknown as ConstructorParameters<typeof WorkerBasedDecoder>[0], "fixture");
    const connecting = decoder.connect();
    await createStarted;
    decoder.dispose();
    finishCreate!();
    await connecting;
    assert.deepEqual(operations, ["create-service", "destroy-service"]);
});

test("render manager releases the low resolution quad and its targets", t => {
    const manager = new MapRenderingManager(640, 480, 0.5);
    const resources = [
        manager["m_lowResPass"]["m_quad"].geometry,
        manager["m_lowResPass"]["m_quadMaterial"],
        manager["m_msaaPass"]["m_quad"].geometry,
        manager["m_readBuffer"], manager["m_target1"], manager["m_target2"]
    ];
    const disposals = resources.map(resource => t.mock.method(resource, "dispose"));
    manager.dispose();
    for (const dispose of disposals) assert.equal(dispose.mock.callCount(), 1);
});

test("example texture belongs to its material even before a mesh is attached", async t => {
    const texture = new THREE.Texture();
    const dispose = t.mock.method(texture, "dispose");
    t.mock.method(THREE.TextureLoader.prototype, "load", (_: any, done: any) => done(texture));
    const tileKey = TileKey.fromRowColumnLevel(1, 2, 4);
    const geoBox = webMercatorTilingScheme.getGeoBox(tileKey);
    const material = await getTileMaterial({ tileKey, geoBox }, {}, { style: "Texture" });
    material.dispose();
    assert.equal(dispose.mock.callCount(), 1);
});
