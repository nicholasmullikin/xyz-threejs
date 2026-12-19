interface Navigator {
    readonly connection?: { readonly saveData?: boolean; readonly effectiveType?: string };
    readonly deviceMemory?: number;
}
declare module "three/examples/jsm/libs/meshopt_decoder.module.js" {
    export const MeshoptDecoder: Parameters<import("three/examples/jsm/loaders/GLTFLoader").GLTFLoader["setMeshoptDecoder"]>[0];
}
declare module "3d-tiles-renderer/plugins" {
    export { GLTFCesiumRTCExtension } from "3d-tiles-renderer/src/plugins";
}
declare function postMessage(message: unknown, transfer: Transferable[]): void;
