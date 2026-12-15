/*
 * Copyright © 2017-2019 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import { GeoCoordinatesLike, TileKey, TilingScheme } from '@xyzmaps/harp-geoutils'
import { DecodedTile } from '@xyzmaps/harp-datasource-protocol'
import { DataSourceOptions, Tile } from '@xyzmaps/harp-mapview'
import { Material, Object3D, Vector3 } from 'three'
import { TileDataSource } from '@xyzmaps/harp-mapview-decoder'


export type DEMEncodingType = "float32" | "terrarium" | "terrainRgb";

export interface PNGDecoderOptions {
  widthSegments?: number;
  heightSegments?: number;
  demEncoding?: DEMEncodingType;
  fillColor?: string;
  elevationExaggeration?: number;
  continuousGrid?: boolean;
  adaptiveDetail?: boolean;
}

export interface QuantizedMeshDecoderOptions {}

export interface TerrainTile extends Tile {
  addObject(geoCoordinates: GeoCoordinatesLike, object: Object3D): void;
  calculateLocalDisplacement(geoCoordinates: GeoCoordinatesLike): Vector3;
}

export interface TerrainDataSourceOptions extends DataSourceOptions {
  concurrentDecoderServiceName: string;
  concurrentDecoderScriptUrl: string;
  tilingScheme: TilingScheme;
  fetchTile: (tileKey: TileKey, signal?: AbortSignal) => Promise<ArrayBufferLike | object>;
  getTileMaterial?: (mapTile: TerrainTile, decodedTile: DecodedTile) => Material | Promise<Material>;
  decoderOptions?: PNGDecoderOptions | QuantizedMeshDecoderOptions;
  getCustomObjects?: (terrainTile: TerrainTile) => Promise<unknown> | void;
  getDisplayZoomLevel?: (level: number) => number;
}

export class TerrainDataSource extends TileDataSource<TerrainTile> {
  constructor(options: TerrainDataSourceOptions);
  getDisplayZoomLevel(level: number): number;
}
