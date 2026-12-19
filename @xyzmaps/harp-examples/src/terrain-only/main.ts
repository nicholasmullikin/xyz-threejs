import * as THREE from "three";
import { sphereProjection, webMercatorTilingScheme } from "@xyzmaps/harp-geoutils";
import { MapControls } from "@xyzmaps/harp-map-controls";
import { MapView, MapViewEventNames } from "@xyzmaps/harp-mapview";
import { TerrainDataSource } from "@xyzmaps/harp-terrain-datasource";
import { createTerrainGeomorph } from "@xyzmaps/harp-terrain-datasource/geomorph/index.ts";
import { PNG_DECODER_SERVICE_TYPE, TerrainBaseline } from "@xyzmaps/harp-terrain-datasource/raster";

async function main() {
    const map = new MapView({
        canvas: document.querySelector("canvas")!,
        projection: sphereProjection,
        theme: "resources/earth-theme.json",
        addBackgroundDatasource: false,
        enablePolarDataSource: false,
        logarithmicDepthBuffer: true
    });
    const relief = new TerrainBaseline();
    const terrain = new TerrainDataSource({
        name: "relief",
        fetchTile: async (key, signal) =>
            (await relief.read(key, signal)) ?? { kind: "empty-ocean-dem" },
        tilingScheme: webMercatorTilingScheme,
        concurrentDecoderServiceName: PNG_DECODER_SERVICE_TYPE,
        concurrentDecoderScriptUrl: "worker.js",
        minGeometryHeight: -500,
        maxGeometryHeight: 9000,
        maxDataLevel: 12,
        decoderOptions: {
            continuousGrid: true,
            adaptiveDetail: true,
            widthSegments: 64,
            heightSegments: 64
        },
        getTileMaterial: () =>
            new THREE.ShaderMaterial({
                uniforms: { terrainSourceScale: { value: 0 }, terrainNormalMix: { value: 0 } },
                vertexShader: `#include <common>
                #include <logdepthbuf_pars_vertex>
                attribute float terrainSourceOffset;
                attribute vec3 terrainSourceNormal;
                uniform float terrainSourceScale, terrainNormalMix;
                varying vec3 slope;
                void main() {
                    slope = normal + terrainSourceNormal * terrainNormalMix;
                    vec3 p = position;
                    p.z += terrainSourceOffset * terrainSourceScale;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
                    #include <logdepthbuf_vertex>
                }`,
                fragmentShader: `#include <logdepthbuf_pars_fragment>
                varying vec3 slope;
                void main() {
                    #include <logdepthbuf_fragment>
                    float sun = dot(normalize(slope), normalize(vec3(-1., .6, .45)));
                    gl_FragColor = vec4(vec3(.18, .22, .27) + vec3(.84, .78, .69) * max(0., sun), 1.);
                }`
            })
    });
    const reconcile = createTerrainGeomorph(THREE, map, terrain, 80000);
    map.prepareRenderTiles = reconcile;
    const controls = new MapControls(map, false);
    const resize = () => map.resize(innerWidth, innerHeight);
    addEventListener("resize", resize);
    resize();
    map.addEventListener(MapViewEventNames.Dispose, () => {
        removeEventListener("resize", resize);
        controls.dispose();
        relief.dispose();
        reconcile([]);
    });
    map.lookAt({
        target: { latitude: 27.9881, longitude: 86.925, altitude: 7600 },
        distance: 35000,
        tilt: 65,
        heading: 304
    });
    await map.addDataSource(terrain);
    if (!map.isDataSourceConnected(terrain)) {
        map.dispose();
        return;
    }
    window.dispatchEvent(new CustomEvent("terrain-ready", { detail: { map, terrain } }));
}
void main();
