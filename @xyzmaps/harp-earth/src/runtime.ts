export { clipPlanes } from "./math";
import * as Atmosphere from "./atmosphere.ts";
import * as Canopy from "./canopy.ts";
import * as CloudShadowCache from "./cloud-shadow-cache.ts";
import * as DeepWater from "./deep-water.ts";
import * as DeviceBudgets from "./device-budgets";
import * as Environment from "./environment.ts";
import * as LocalShadows from "./local-shadows.ts";
import * as MappedWater from "./mapped-water.ts";
import * as Performance from "./performance.ts";
import * as Roads from "./roads.ts";
import * as ShareView from "./share-view";
import * as StreetLights from "./street-lights.ts";
import * as Survey from "./survey.ts";
import * as WaterPlanar from "./water-planar.ts";
import * as WaterReflections from "./water-reflections.ts";
import type { EarthTerrainDataSource } from "./terrain-data-source";
import type { MapView, DataSourceTileList } from "@xyzmaps/harp-mapview";
import { MapViewEventNames } from "@xyzmaps/harp-mapview/events";
import { BuildingsDataSource } from "./building-data-source";
import { createStyle } from "./building-material";
import { create as createBuildings } from "./buildings.ts";
import { createElevation } from "./elevation.ts";
import { createImagery } from "./imagery.ts";
import { createPlanet } from "./planet.ts";
import { createPhotoCamera } from "./photo-camera";
import { parseLens } from "./lens";

export type EarthRuntime = ReturnType<typeof create>;

export type EarthMode = "a" | "c" | "reference";
export interface EarthControlsContext {
    lens: ReturnType<typeof createPhotoCamera>;
    map: MapView;
    source: EarthTerrainDataSource;
    buildings: ReturnType<typeof createBuildings>;
    roads: ReturnType<typeof Roads.createRoads>;
    canopy: ReturnType<typeof Canopy.createCanopy>;
    survey: ReturnType<typeof Survey.createSurvey>;
    lamps: ReturnType<typeof StreetLights.streetLights>;
    recommended: { lamps: boolean };
    water: ReturnType<typeof MappedWater.mappedWater>;
    shadows: ReturnType<typeof LocalShadows.createShadows>;
    environment: ReturnType<typeof Environment.create>;
    setOceanRelief: ReturnType<typeof createImagery>["setOceanRelief"];
    openMoon(): void;
    setSunHour(hour: number): void;
    getSunHour(): number;
    /** Temporarily hold the sky at a photograph's UTC timestamp (ms). Omit to resume. */
    setObservationTime(utc?: number): void;
    setMode(mode: EarthMode): void;
    getMode(): EarthMode;
    togglePlaying(): boolean;
}
interface Controls {
    updateSun(hour: number): void;
    syncMode(mode: EarthMode): void;
    dispose(): void;
}

/** Coordinates source-owned subsystems. MapView owns tile geometry/material disposal. */
export function create(
    THREE: typeof import("../three"),
    map: MapView,
    source: EarthTerrainDataSource,
    token: string,
    createControls?: (context: EarthControlsContext) => Controls,
    reference?: { url: string; west: number; south: number; east: number; north: number },
    orbit?: ReturnType<typeof import("../startup").beginOrbit>
) {
    const handoff = orbit?.takeOver(map);
    const planet = handoff ?? createPlanet(THREE, map);
    const { sky, environment, profiler, waterModel, waterDebug, orbitWater } = planet;
    const navigationQuality = Performance.createNavigationQuality(map, profiler);
    // The movement detector runs after tile preparation. Read the completed
    // frame here so a slow draw cannot expire the previous movement timer first.
    const observeNavigation = () => navigationQuality.observe(performance.now());
    map.addEventListener(MapViewEventNames.AfterRender, observeNavigation);
    const params = new URLSearchParams(location.search);
    const budget = DeviceBudgets.deviceBudgets(globalThis.navigator);
    const cloudShadows = CloudShadowCache.create(
        THREE,
        map,
        sky,
        environment,
        Atmosphere.glsl,
        Environment.glsl
    );
    const elevation = createElevation(THREE, map, source);
    const shadows = LocalShadows.createShadows(
        THREE,
        map,
        sky,
        elevation.terrainHeight,
        budget.rasterMiB <= 48
    );
    const water = MappedWater.mappedWater(THREE, map, waterModel === "coastal", params.get("imagery") === "naip");
    const facilities = params.get("nightDetail") === "facilities" && params.get("backdrop") !== "1";
    const cityDetail = facilities || params.get("nightDetail") === "city";
    const lamps = StreetLights.streetLights(
        THREE,
        map,
        sky,
        environment,
        elevation.terrainHeight,
        budget.rasterMiB <= 48,
        cityDetail
    );
    const roads = Roads.createRoads(THREE, map, sky, environment,
        cityDetail ? elevation.terrainHeight : undefined, facilities, lamps.coverage,
        budget.rasterMiB > 48 && map.renderer.capabilities.isWebGL2
            ? (key, limit): ReturnType<typeof imagery.getSurfacePages> => imagery.getSurfacePages(key, limit) : undefined);
    const cloudProbe = ["clouds","planar","coastal"].includes(waterModel ?? "") && map.renderer.capabilities.maxTextures >= 16
        ? WaterReflections.cloudProbe(THREE,map,sky,environment) : undefined;
    const planarProbe = ["planar","coastal"].includes(waterModel ?? "") && cloudProbe
        ? WaterPlanar.planarProbe(THREE,map,sky,water,elevation.terrainHeight,environment) : undefined;
    const windParam=params.get("wind");
    const windScale=windParam==="calm"?.06:windParam==="rough"?1:.45;
    const slopeGlint=params.get("glint")==="slopes" || (waterModel==="coastal" && params.get("glint")!=="ggx");
    const deepWater=waterModel==="coastal" && orbitWater
        ? DeepWater.createDeepWater(THREE,map,sky,environment,cloudProbe,windScale,slopeGlint,waterDebug) : undefined;
    const imagery = createImagery(THREE, map, source, token, sky, environment, {
        reference,
        initialSurface: handoff,
        cacheBytes: budget.rasterMiB * 1024 * 1024,
        openImagery: new URLSearchParams(location.search).get("imagery"),
        compressedPages: params.get("texture_cache"),
        localCompression: budget.rasterMiB === 32 && !params.has("texture_cache") &&
            params.get("backdrop") !== "1" && !params.has("imagery") &&
            DeviceBudgets.compressLocalImagery(globalThis.navigator, map.renderer),
        waterModel, waterDebug, cloudProbe, planarProbe,
        windScale,slopeGlint,
        roads,
        water
    });
    const survey = Survey.createSurvey(
        THREE,
        map,
        sky,
        budget.rasterMiB <= 48,
        imagery.getSurfacePages,
        elevation.terrainHeight,
        imagery.getTerrainState,
        environment
    );
    elevation.setSurvey(survey);
    const canopy = Canopy.createCanopy(
        THREE,
        map,
        sky,
        elevation.terrainHeight,
        imagery.getSurfacePages,
        budget.rasterMiB <= 48
    );
    const style = createStyle(
        THREE,
        map,
        sky,
        environment,
        elevation.terrainHeight,
        imagery.getSurfacePages,
        survey,
        lamps.spill
    );
    const buildings = createBuildings(THREE, map, elevation.terrainHeight, style, new BuildingsDataSource(style));
    const elevationProvider = Object.assign(elevation.elevationProvider, { getPanAltitude: buildings.getPanAltitude });
    let disposed = false,
        playing = false,
        observing = false,
        mode: EarthMode = "a",
        sunHour = planet.getSunHour(),
        lastTime = performance.now(),
        controls: Controls | undefined;
    const sun = sky.uniforms.sunDirection.value;
    const { fallbackPreview, fallbackPage } = sky.uniforms;
    if (!fallbackPreview || !fallbackPage) throw new Error("Earth requires a surface fallback");
    function setSunHour(hour: number) {
        if (disposed) return;
        sunHour = hour;
        controls?.updateSun(hour);
        planet.setSunHour(hour);
    }
    const sharedHour = Number(params.get("sun"));
    const pose = ShareView.cameraPose(params.get("view"));
    if (params.has("sun") && Number.isFinite(sharedHour) && sharedHour >= 0 && sharedHour <= 24)
        setSunHour(sharedHour);
    else if (pose && (params.get("survey") === "1" || params.get("lidar") === "1"))
        setSunHour((12 + (-112.15 - pose.target.longitude) / 15 + 24) % 24);
    else setSunHour(sunHour);
    map.beforeCameraUpdate = elevation.protectCamera;
    const lens = createPhotoCamera(THREE, map);
    if (pose && params.get("backdrop") !== "1") lens.set(parseLens(params.get("lens")));
    function setMode(value: EarthMode) {
        mode = value;
        imagery.setMode(value);
        controls?.syncMode(value);
    }
    controls = createControls?.({
        lens,
        openMoon: sky.openMoon,
        source,
        getMode: () => mode,
        setMode,
        map,
        setSunHour,
        environment,
        buildings,
        canopy,
        water,
        lamps,
        // Only the resolved fixture path can replace the underlying road glow.
        recommended: { lamps: planet.ground.lamps && !!lamps.coverage },
        shadows,
        survey,
        roads,
        setOceanRelief: imagery.setOceanRelief,
        getSunHour: () => sunHour,
        setObservationTime(utc) {
            observing = utc !== undefined;
            if (utc === undefined) setSunHour(sunHour);
            else {
                sky.setTime(utc);
                map.update();
            }
        },
        togglePlaying() {
            playing = !playing;
            lastTime = performance.now();
            return playing;
        }
    });
    if (params.get("layer") === "relief") setMode("c");
    const runtime = {
        lens,
        update(entries: ReadonlyArray<DataSourceTileList>) {
            if (disposed) return;
            const now = performance.now();
            if (playing && !observing && !document.hidden)
                setSunHour((sunHour + Math.min(now - lastTime, 100) / 30000) % 24);
            const elapsed = Math.max(0, Math.min(100, now - lastTime));
            lastTime = now;
            sky.update();
            environment.update(mode);
            cloudShadows?.update(mode);
            const entry = entries.find(e => e.dataSource === source);
            const surfaceRevision = entry && elevation.update(entry);
            buildings.update(entries, mode, imagery.approaching, source.terrainHealth?.constrained);
            roads.update(mode, roads.stats.prototype && roads.stats.enabled
                ? entries.find(e => e.dataSource === buildings.source) : undefined);
            lamps.update(mode, roads.stats.active ? roads.streetMask : undefined, roads.stats.uploads);
            const blend = environment.uniforms.buildingLightBlend;
            const target = buildings.stats.buildings > 0 ? 1 : 0;
            if (blend.value !== target) {
                const step = elapsed / 700;
                blend.value +=
                    Math.sign(target - blend.value) *
                    Math.min(step, Math.abs(target - blend.value));
                map.update();
            }
            water.update(entries, mode);
            imagery.update(entries, surfaceRevision, !!buildings.source.approachFilter);
            deepWater?.update(mode==="a" && water.stats.enabled,now);
            const waterVisible = mode === "a" && (water.stats.active || imagery.stats.oceanTiles > 0 || deepWater?.stats.visible);
            cloudProbe?.update(!!waterVisible,now);
            planarProbe?.update(entries,water.stats.shore && mode === "a",now);
            canopy.update(mode);
            shadows.update(entries, mode);
            survey.update(mode, entries);
            const preview = imagery.getPreviewPage?.();
            fallbackPreview.value = preview?.texture ?? null;
            if (preview)
                fallbackPage.value.set(
                    2 ** preview.z,
                    preview.x,
                    preview.y,
                    preview.fade
                );
            else fallbackPage.value.w = 0;
            if (playing && !observing && !document.hidden) map.update();
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            map.beforeCameraUpdate = undefined;
            map.setElevationProvider(undefined);
            map.removeEventListener(MapViewEventNames.AfterRender, observeNavigation);
            navigationQuality.dispose();
            profiler.dispose();
            controls?.dispose();
            lens.dispose();
            cloudShadows?.dispose();
            survey.dispose();
            shadows.dispose();
            canopy.dispose();
            buildings.dispose();
            roads.dispose();
            lamps.dispose();
            deepWater?.dispose();
            cloudProbe?.dispose();
            planarProbe?.dispose();
            water.dispose();
            imagery.dispose();
            elevation.dispose();
            environment.dispose();
            sky.dispose();
        },
        createTileMaterial: imagery.createTileMaterial,
        diagnosticImagery: {
            pages: imagery.debugPages, state: imagery.getTerrainState, configure: imagery.setDiagnostic
        },
        performance: profiler,
        get textured() { return imagery.textured; },
        reflectionStats: {model:waterModel,deep:deepWater?.stats,clouds:cloudProbe?.stats, shore:planarProbe?.stats},
        stats: imagery.stats,
        shadows,
        cloudShadows,
        water,
        lamps,
        survey,
        canopy,
        buildings,
        environment,
        roads,
        elevationProvider,
        protectCamera: elevation.protectCamera,
        setSunHour,
        setMode,
        setContours: imagery.setContours,
        setHillshade: imagery.setHillshade,
        get sun() {
            return sun;
        },
        get cacheSize() {
            return imagery.cacheSize;
        },
        get pendingCount() {
            return imagery.pendingCount;
        }
    };
    return runtime;
}
