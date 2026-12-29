// Installed by the individual Playwright fixtures inside the inspected page.
type ProbeRuntime = import("@xyzmaps/harp-earth").EarthRuntime;
type ProbeMap = import("@xyzmaps/harp-mapview").MapView & { earth: ProbeRuntime };
type ProbeProfiler = ReturnType<typeof import("@xyzmaps/harp-earth/orbital").createProfiler>;
type ProbeMesh = import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>;
type ProbeNode = import("three").Object3D & { material?: import("three").ShaderMaterial };
interface EarthProbe {
    map: ProbeMap;
    THREE: typeof import("@xyzmaps/harp-earth/three");
    performance: ProbeProfiler;
    environment: ReturnType<typeof import("@xyzmaps/harp-earth/orbital").createEnvironment>;
    imagery: ReturnType<typeof import("@xyzmaps/harp-earth/orbital").createImagery>;
    background: {
        state(): { longitude: number; latitude: number; distance: number; heading: number; interactive: boolean; cloudTime: number; frame: number; pixels: number };
        setPaused(paused: boolean): void;
        dispose(): void;
        performance: ProbeProfiler;
        quality: ReturnType<typeof import("@xyzmaps/harp-earth/orbital").createQualityController>;
    };
}
interface UploadRecord {
    frame: number;
    group: string;
    method: string;
    width?: number;
    height?: number;
    depth?: number;
    cpuMs: number;
    gpuMs?: number;
}
interface UploadTrace {
    frame: number;
    dropped: number;
    records: UploadRecord[];
}
interface WindowEventMap {
    "earth-ready": CustomEvent<EarthProbe>;
}
interface Window {
    adapters: number;
    backgroundFailed: boolean;
    beforeOffshore: string;
    cloudVolumeMaterial: import("three").ShaderMaterial;
    coarsenTerrain(): void;
    compiledSamplerNames(): string[] | undefined;
    copiedOpening: boolean;
    drawPage: typeof import("@xyzmaps/harp-earth/src/page-snapshot").drawCompressed;
    earthCapture: EarthProbe;
    earthCaptured: boolean;
    earthUploadTrace: UploadTrace;
    fallbackSamplers(): string[] | undefined;
    framesAtSwap: [number, number, string][];
    google: { maps: object };
    handoff: { elapsed: number; count: number; error: number };
    handoffLifetime(): { borrowed: number; disposedWhileDrawn: number; reversing: boolean; disposals: number[] };
    handoffSamples: { point: { x: number; y: number }; before?: { geometry: number; photo: number }; after?: { geometry: number; photo: number } }[];
    largeShoreTestActive: boolean;
    layerSamples: ProbeRuntime["buildings"]["stats"][];
    layerTimer: number;
    liveIntervals: Set<number>;
    measureProfiler: ProbeProfiler;
    motionLog: { lidarBindings?: { linked: number; stale: number }; frames: number[]; input: [number, string, number, number, boolean, number][]; poses: [number, string | undefined, number, ({ view: string } & Pick<ProbeRuntime["stats"], "screenPixelsAtTarget" | "meanMissingLevels" | "matchedSamples" | "feedbackSamples" | "pending" | "fading">)?][] };
    observations: { samples: number; greenFrames: number; intermediateFades: number; fallbackFrames: number; maxPending: number; minFar: number; maxFar: number; logDepth: boolean };
    picks: number;
    pose(pose: number[][]): void;
    probe: EarthProbe;
    captureEarthFrame(type?: string, quality?: number): string;
    projectGestureAnchor(): { x: number; y: number; zoom: number };
    releaseRasterDecodes(): void;
    renderComparison(reference: boolean): number;
    reportEarthContextLoss(): Promise<void>;
    restorePick: import("@xyzmaps/harp-mapview").ElevationProvider["getPanAltitude"];
    samplerFrame: number;
    sampling: number;
    staged: boolean;
    streamCheck: { maxPending: number; intermediate: number };
    surfaceModules: { "diagnostic-surface": typeof import("@xyzmaps/harp-examples/src/earth/diagnostic-surface") };
    terrainTrace: { entries: import("@xyzmaps/harp-mapview").TileKeyEntry[]; selected: import("@xyzmaps/harp-mapview").TileKeyEntry[]; limit: number } | null;
    testRafOffset: number;
    viewer: { map: import("@xyzmaps/harp-mapview").MapView; terrain: import("@xyzmaps/harp-terrain-datasource").TerrainDataSource };
    warmKeys: Set<number>;
    waterCloudAudit: { sunXY: number[]; sunOpacity: number; meanOpacity: number; peak: number; preset: number; originRadius: number; bounds: number[] };
    waterMaterials: [import("three").ShaderMaterial, Float32Array, number][];
    waterResume: ProbeMap["prepareRenderTiles"];
    waterTestTime: number;
}
