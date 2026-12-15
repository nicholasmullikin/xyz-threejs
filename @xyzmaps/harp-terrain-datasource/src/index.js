/*
 * Copyright © 2017-2019 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import { TileDataSource, TileFactory } from '@xyzmaps/harp-mapview-decoder'

import { TerrainTile } from './terrain-tile'
import { TerrainDataProvider } from './terrain-data-provider'

export class TerrainDataSource extends TileDataSource {
  constructor (options) {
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
      this.decoder.configure({}, this.options.decoderOptions)
    }
  }

  createTileMaterial (tile) {
    return tile.createTerrainMaterial()
  }

  shouldPreloadTiles () {
    return true
  }

  getDataZoomLevel (level) {
    return super.getDataZoomLevel(this.getDisplayZoomLevel(level))
  }

  getDisplayZoomLevel (level) {
    if (this.options.getDisplayZoomLevel !== undefined) {
      return this.options.getDisplayZoomLevel(level)
    }

    return level
  }
}
