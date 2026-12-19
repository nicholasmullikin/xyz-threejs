/*
 * Copyright © 2017-2020 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import decode from '@xyzmaps/quantized-mesh-decoder'
import { GeometryType } from '@xyzmaps/harp-datasource-protocol'

export const QUANTIZED_MESH_TILE_DECODER_ID = 'quantized-mesh-tile-decoder'

export class QuantizedMeshTileDecoder {
  connect () {
    return Promise.resolve()
  }

  configure () {}

  getTileInfo () {
    return Promise.resolve(undefined)
  }

  dispose () {}

  /**
   * Rearranges vertices components in more THREE.js-friendly
   * way [x, y, z, x, y, z, ...] instead of
   * [x, x, x,..., y, y, y,... z, z, z, ...].
   *
   * Also, scales x, y, z to be in [0, 1] range.
   *
   * @param {Uint16Array} vertexData
   * @returns {Float32Array}
   */
  constructPositionArray (vertexData: Uint16Array<ArrayBufferLike>) {
    const elementsPerVertex = 3
    const vertexCount = vertexData.length / 3
    const positionAttributeArray = new Float32Array(vertexData.length)

    const vertexMaxPosition = 32767

    for (let i = 0; i < vertexCount; i++) {
      positionAttributeArray[i * elementsPerVertex] = vertexData[i] / vertexMaxPosition
      positionAttributeArray[i * elementsPerVertex + 1] = vertexData[i + vertexCount] / vertexMaxPosition
      positionAttributeArray[i * elementsPerVertex + 2] = vertexData[i + vertexCount * 2] / vertexMaxPosition
    }

    return positionAttributeArray
  }

  /**
   * Drops z-coordinate of each vertex to make a UV-map.
   *
   * @param {Float32Array} positionArray
   * @returns {Float32Array}
   */
  constructUvArray (positionArray: Float32Array) {
    return positionArray.filter((_item: number, index: number) => index % 3 < 2)
  }

  async decodeTile (data: {} | ArrayBufferLike | ArrayBuffer): Promise<import("@xyzmaps/harp-datasource-protocol").DecodedTile> {
    const decodedTile = decode(data as ArrayBuffer)
    const positionArray = this.constructPositionArray(decodedTile.vertexData)
    const uvArray = this.constructUvArray(positionArray)
    const vertexAttributes: import("@xyzmaps/harp-datasource-protocol").BufferAttribute[] = []

    vertexAttributes.push(
      {
        name: 'position',
        type: 'float',
        buffer: positionArray.buffer,
        itemCount: 3,
        metadata: { ...decodedTile.header, terrainNormalized: 1 }
      },
      {
        name: 'uv',
        type: 'float',
        buffer: uvArray.buffer,
        itemCount: 2
      }
    )

    const { vertexNormals } = decodedTile.extensions
    if (vertexNormals && vertexNormals.byteLength > 0) {
      vertexAttributes.push({
        name: 'octNormal',
        type: 'uint8',
        buffer: vertexNormals.slice().buffer,
        itemCount: 2
      })
    }

    const { minHeight, maxHeight } = decodedTile.header
    const indices = decodedTile.triangleIndices
    return {
      minGeometryHeight: minHeight,
      maxGeometryHeight: maxHeight,
      techniques: [{ name: 'standard', renderOrder: 0, _index: 0, _styleSetIndex: 0 }],
      geometries: [
        {
          type: GeometryType.Polygon,
          groups: [{ start: 0, count: indices.length, technique: 0 }],
          index: {
            name: 'index',
            type: indices instanceof Uint32Array ? 'uint32' : 'uint16',
            buffer: indices.buffer,
            itemCount: 1
          },
          vertexAttributes
        }
      ]
    }
  }
}
