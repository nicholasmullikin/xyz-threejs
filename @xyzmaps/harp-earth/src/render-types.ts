export type Sky = ReturnType<typeof import("./atmosphere").create>;
export type Environment = ReturnType<typeof import("./environment").create>;
export type TerrainHeight = ReturnType<typeof import("./elevation").createElevation>["terrainHeight"];
export type SurfacePages = ReturnType<typeof import("./imagery").createImagery>["getSurfacePages"];
