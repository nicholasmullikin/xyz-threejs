/*
 * Copyright © 2017-2019 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import { DataProvider } from '@xyzmaps/harp-mapview-decoder'

export class TerrainDataProvider extends DataProvider {
  constructor (fetchTile) {
    super()
    if (typeof fetchTile !== 'function') {
      throw new Error('"fetchTile()" method was not provided')
    }

    this.fetchTile = fetchTile
  }

  connect () {
    return Promise.resolve()
  }

  ready () {
    return true
  }

  getTile (tileKey, signal) {
    return this.fetchTile(tileKey, signal)
  }

  dispose () {}
}
