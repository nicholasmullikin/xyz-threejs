/*
 * Copyright © 2017-2019 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import { TileKey, TilingScheme } from '@xyzmaps/harp-geoutils'
import { DecodedTile } from '@xyzmaps/harp-datasource-protocol'
import { DataSourceOptions} from '@xyzmaps/harp-mapview'
import { Material } from 'three'
import { TileDataSource, TileFactory } from '@xyzmaps/harp-mapview-decoder'

import { TerrainTile } from './terrain-tile.ts'
import { TerrainDataProvider } from './terrain-data-provider.ts'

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

export { TerrainTile }

export class TerrainDataSource extends TileDataSource<TerrainTile> {
  readonly options: TerrainDataSourceOptions

  constructor (options: TerrainDataSourceOptions) {
    if (options.tilingScheme === undefined) {
      throw new Error('No "tilingScheme" option provided.')
    }

    if (options.concurrentDecoderServiceName === undefined) {
      throw new Error(
        'No "concurrentDecoderServiceName" option provided. ' +
        'It should be an ID of one of the supported decoders.'
      )
    }

    if (options.concurrentDecoderScriptUrl === undefined) {
      throw new Error(
        'No "concurrentDecoderScriptUrl" option provided. ' +
        'It should be URL of a decoder worker used to decode tiles.'
      )
    }

    super(new TileFactory(TerrainTile), {
      ...options,
      name: options.name || 'terrain',
      dataProvider: new TerrainDataProvider(options.fetchTile)
    })

    this.options = options
  }

  async connect () {
    await super.connect()
    if (this.options.decoderOptions !== undefined) {
      this.decoder.configure({}, { ...this.options.decoderOptions })
    }
  }

  createTileMaterial (tile: TerrainTile) {
    return tile.createTerrainMaterial()
  }

  shouldPreloadTiles () {
    return true
  }

  getDataZoomLevel (level: number) {
    return super.getDataZoomLevel(this.getDisplayZoomLevel(level))
  }

  getDisplayZoomLevel (level: number) {
    if (this.options.getDisplayZoomLevel !== undefined) {
      return this.options.getDisplayZoomLevel(level)
    }

    return level
  }
}
