import type { TileKey } from "@xyzmaps/harp-geoutils";
/*
 * Copyright © 2017-2019 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

export default function fetchSampleTile (tileKey: TileKey, signal?: AbortSignal) {
  const column = tileKey.column
  const row = tileKey.rowCount() - tileKey.row - 1
  const level = tileKey.level

  const url = `https://mykolaharmash.github.io/grand-teton-tiles/tiles/${level}/${column}/${row}.terrain`

  return window.fetch(url, { signal })
    .then(res => {
      if (res.status === 404) return new ArrayBuffer(0)
      if (res.status !== 200) {
        throw new Error(`Unable to load tile ${url}`)
      }

      return res.arrayBuffer()
    })
}
