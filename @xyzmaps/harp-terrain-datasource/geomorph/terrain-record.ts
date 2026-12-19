import type { Tile } from "@xyzmaps/harp-mapview";
import type { BufferAttribute, BufferGeometry, Material, Matrix3, Matrix4, Mesh, Vector3 } from "three";
import type { boundaryFaces } from "./terrain-normals.ts";
import type { TerrainMorph, TerrainSurface } from "./terrain-sample.ts";

export type TerrainArray = Float32Array | Float64Array | Int8Array | Uint8Array | Uint8ClampedArray | Int16Array | Uint16Array | Int32Array | Uint32Array;
export type TerrainAttribute = BufferAttribute & { array: TerrainArray };

export interface TerrainSource {
    z: number;
    x: number;
    y: number;
    position: TerrainAttribute;
    geometry: BufferGeometry;
    matrix: Matrix4;
    transitionSurface?: TerrainSurface;
}

export interface TerrainRecord extends TerrainSource {
    mesh: Mesh<BufferGeometry, Material | Material[]>;
    tile: Tile;
    width: number;
    perimeter: number[];
    logicalPerimeter: number[];
    surfaceCount: number;
    density: number;
    original: Float64Array;
    surfaceNormals: Float64Array;
    inverse: Matrix4;
    inverseRotation: Matrix3;
    restore(): void;
    saveBoundaryNormals?: (vertices: ArrayLike<number>) => void;
    refs?: BoundaryRef[];
    nodes?: Map<number, BoundaryNode>;
    edges?: BoundaryEdge[];
    normalPlan?: ReturnType<typeof boundaryFaces>;
    changedEdges: number;
    surfaceChanged: boolean;
    normalChanged: boolean;
    prepared?: boolean;
    edgeFaces?: Map<number, number>;
    edgePatch?: EdgePatch;
    reliefExtrema?: number[];
    retreat?: TerrainRetreat;
}

export interface TerrainRetreat {
    parent: Tile;
    start: number;
}

export interface BoundaryRef {
    t: TerrainRecord;
    i: number;
    j: number;
    node: BoundaryNode;
}

export interface BoundaryNode {
    key: string;
    x: number;
    y: number;
    density: number;
    refs: Set<BoundaryRef>;
    constraint?: [BoundaryNode, BoundaryNode, number];
    dependents?: Set<BoundaryNode>;
    segment?: BoundarySegment;
    edgeFraction?: number;
    world?: Vector3;
    normal?: Vector3;
}

export interface BoundaryEdge {
    vertical: boolean;
    line: BoundaryLine;
    start: number;
    end: number;
    tile: TerrainRecord;
    offset: number;
    stride: number;
    segments?: Map<number, BoundarySegment>;
}

export interface BoundaryLine {
    edges: Set<BoundaryEdge>;
    nodes: Set<BoundaryNode>;
}

export interface BoundarySegment {
    tile: TerrainRecord;
    edgeIndex: number;
    nodes: Set<BoundaryNode>;
    revision: number;
}

export interface SplitFace {
    ids: number[];
    triangles: number[][];
    weights: Map<number, number[]>;
}

export interface EdgePatch {
    geometry: BufferGeometry;
    points: { node: BoundaryNode; start: number; finish: number; k: number }[];
    lookup: Map<number, SplitFace[]>;
    disposeSource(): void;
    segments: Map<BoundarySegment, number>;
    versions: Map<string, number>;
    morph?: TerrainMorph;
}
