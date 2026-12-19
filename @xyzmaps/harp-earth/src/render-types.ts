export type Sky = ReturnType<typeof import("./atmosphere").create>;
export type Environment = ReturnType<typeof import("./environment").create>;
export type TerrainHeight = ReturnType<typeof import("./elevation").createElevation>["terrainHeight"];
export type SurfacePages = ReturnType<typeof import("./imagery").createImagery>["getSurfacePages"];

// Three r149 leaves userData untyped. Only the renderer writes these fields.
interface TextureData {
    encodedBytes?: number;
    blockBytes?: number;
    pageCodec?: string;
    starSource?: "webgpu" | "catalogue";
}
export function textureData(texture: { userData: unknown }) {
    return texture.userData as TextureData;
}
export function surfaceData(material: { userData: unknown }) {
    return material.userData as { earthTerrain?: boolean; openSea?: boolean };
}
