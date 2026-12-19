// Installed by the individual Playwright fixtures inside the inspected page.
interface WindowEventMap {
    "earth-ready": CustomEvent<Window["probe"]>;
}
interface Window {
    adapters: any;
    backgroundFailed: any;
    beforeOffshore: any;
    cloudVolumeMaterial: any;
    coarsenTerrain: any;
    compiledSamplerNames: any;
    copiedOpening: any;
    drawPage: any;
    earthCapture: any;
    earthCaptured: any;
    earthUploadTrace: any;
    fallbackSamplers: any;
    framesAtSwap: any;
    google: any;
    handoff: any;
    handoffLifetime: any;
    handoffSamples: any;
    largeShoreTestActive: any;
    layerSamples: any;
    layerTimer: any;
    liveIntervals: any;
    measureProfiler: any;
    motionLog: any;
    observations: any;
    picks: any;
    pose: any;
    probe: Record<string, any>;
    projectGestureAnchor: any;
    releaseRasterDecodes: any;
    renderComparison: any;
    reportEarthContextLoss: any;
    restorePick: any;
    samplerFrame: any;
    sampling: any;
    staged: any;
    streamCheck: any;
    surfaceModules: any;
    terrainTrace: any;
    testRafOffset: any;
    viewer: any;
    warmKeys: any;
    waterCloudAudit: any;
    waterMaterials: any;
    waterResume: any;
    waterTestTime: any;
}
