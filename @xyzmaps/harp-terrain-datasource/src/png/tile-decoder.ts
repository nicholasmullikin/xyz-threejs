/*
 * Copyright © 2017-2019 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import { GeometryType, type DecoderOptions, type OptionsMap } from '@xyzmaps/harp-datasource-protocol'
import UPNG from 'upng-js'

export const DEM_ENCODINGS = {
  float32: 'float32',
  terrarium: 'terrarium',
  terrainRgb: 'terrainRgb'
}

export const PNG_TILE_DECODER_ID = 'png-tile-decoder'

export class PNGTileDecoder {
  options: Required<Pick<import("../index").PNGDecoderOptions, "widthSegments" | "heightSegments" | "elevationExaggeration">> & { demEncoding: string; fillColor?: string }
  indexArray?: Uint16Array | Uint32Array

  constructor () {
    this.options = {
      widthSegments: 63,
      heightSegments: 63,
      demEncoding: DEM_ENCODINGS.terrarium,
      elevationExaggeration: 1
    }
  }

  connect () {
    return Promise.resolve()
  }

  configure (options?: DecoderOptions | Partial<PNGTileDecoder["options"]>, customOptions?: OptionsMap) {
    const next = { ...this.options, ...options, ...customOptions } as PNGTileDecoder["options"]
    const { widthSegments, heightSegments } = next
    if (!Number.isInteger(widthSegments) || widthSegments < 1 ||
        !Number.isInteger(heightSegments) || heightSegments < 1) {
      throw new Error('Terrain widthSegments and heightSegments must be positive integers')
    }
    if (widthSegments !== this.options.widthSegments || heightSegments !== this.options.heightSegments) {
      this.indexArray = undefined
    }
    this.options = next
  }

  getTileInfo () {
    return Promise.resolve(undefined)
  }

  dispose () {
    this.indexArray = undefined
  }

  readHeights (image: UPNG.Image) {
    const { demEncoding, elevationExaggeration } = this.options
    const rgba = UPNG.toRGBA8(image)[0]
    const pixels = new Uint8Array(rgba)
    const view = new DataView(rgba)
    let decode
    switch (demEncoding) {
      case DEM_ENCODINGS.float32:
        decode = (i: number) => view.getFloat32(i, true)
        break
      case DEM_ENCODINGS.terrarium:
        decode = (i: number) => pixels[i] * 256 + pixels[i + 1] + pixels[i + 2] / 256 - 32768
        break
      case DEM_ENCODINGS.terrainRgb:
        decode = (i: number) => (pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2]) * 0.1 - 10000
        break
      default:
        throw new Error(`"${demEncoding}" is unsupported DEM encoding`)
    }

    const heights = new Float32Array(image.width * image.height)
    let minHeight = Infinity
    let maxHeight = -Infinity
    for (let i = 0; i < heights.length; i++) {
      heights[i] = decode(4 * i) * elevationExaggeration
      if (!Number.isFinite(heights[i])) throw new Error('PNG terrain contains a non-finite height')
      minHeight = Math.min(minHeight, heights[i])
      maxHeight = Math.max(maxHeight, heights[i])
    }
    return { heights, minHeight, maxHeight }
  }

  constructIndexArray (width: number, height: number) {
    const IndexArray = width * height > 65536 ? Uint32Array : Uint16Array
    const indices = new IndexArray(6 * (width - 1) * (height - 1))
    let i = 0
    for (let row = 0; row < height - 1; row++) {
      for (let col = 0; col < width - 1; col++) {
        const topLeft = row * width + col
        indices[i++] = topLeft
        indices[i++] = topLeft + width
        indices[i++] = topLeft + 1
        indices[i++] = topLeft + width
        indices[i++] = topLeft + width + 1
        indices[i++] = topLeft + 1
      }
    }
    return indices
  }

  async decodeTile (data: ArrayBuffer): Promise<import("@xyzmaps/harp-datasource-protocol").DecodedTile> {
    const image = UPNG.decode(data)
    const width = this.options.widthSegments + 1
    const height = this.options.heightSegments + 1
    if (image.width % width !== 0 || image.height % height !== 0) {
      throw new Error(`DEM size ${image.width}x${image.height} must be a multiple of the terrain grid ${width}x${height}`)
    }
    const { heights, minHeight, maxHeight } = this.readHeights(image)
    const positions = new Float32Array(width * height * 3)
    const uv = new Float32Array(width * height * 2)
    for (let v = 0; v < width * height; v++) {
      const x = (v % width) / (width - 1)
      const y = Math.floor(v / width) / (height - 1)
      const pixel = Math.round(y * (image.height - 1)) * image.width + Math.round(x * (image.width - 1))
      positions[3 * v] = uv[2 * v] = x
      positions[3 * v + 1] = uv[2 * v + 1] = 1 - y
      positions[3 * v + 2] = maxHeight === minHeight ? 0 : (heights[pixel] - minHeight) / (maxHeight - minHeight)
    }
    if (this.indexArray === undefined) this.indexArray = this.constructIndexArray(width, height)

    return {
      minGeometryHeight: minHeight,
      maxGeometryHeight: maxHeight,
      techniques: [{ name: 'standard', renderOrder: 0, _index: 0, _styleSetIndex: 0, color: this.options.fillColor }],
      geometries: [
        {
          type: GeometryType.Polygon,
          groups: [{ start: 0, count: this.indexArray.length, technique: 0 }],
          index: {
            name: 'index',
            type: this.indexArray instanceof Uint32Array ? 'uint32' : 'uint16',
            // The worker transfers the returned buffers and detaches them.
            buffer: this.indexArray.buffer.slice(0),
            itemCount: 1
          },
          vertexAttributes: [
            {
              name: 'position',
              type: 'float',
              buffer: positions.buffer,
              itemCount: 3,
              metadata: { minHeight, maxHeight, terrainNormalized: 1, terrainSurface: Number(width === height) }
            },
            { name: 'uv', type: 'float', buffer: uv.buffer, itemCount: 2 }
          ]
        }
      ]
    }
  }
}
