import type { DecodedTile } from "@xyzmaps/harp-datasource-protocol";
/*
 * Copyright © 2017-2019 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three'

import vertexShader from './shaders/vertex.glsl.ts'
import fragmentShader from './shaders/fragment.glsl.ts'

const stylingOptionsDefaults = {
  colorSteps: [
    {
      color: new THREE.Vector3(0, 0, 0),
      altitude: -300
    },
    {
      color: new THREE.Vector3(1, 1, 1),
      altitude: 8848
    }
  ],
  texture: null,
  textureIntensity: 0.4,
  lightVector: new THREE.Vector3(1.0, 0.0, 0.5),
  opacity: 1
}

export class ElevationMaterial extends THREE.ShaderMaterial {
  constructor (decodedTile: DecodedTile | undefined, stylingOptions?: { colorSteps: { color: THREE.Vector3; altitude: number; }[]; lightVector: THREE.Vector3; }) {
    const options = Object.assign({}, stylingOptionsDefaults, stylingOptions)
    const sortedColorSteps = options.colorSteps.slice().sort((a, b) => a.altitude - b.altitude)
    const colors = sortedColorSteps.map((item) => item.color)
    const altitudes = sortedColorSteps.map((item) => item.altitude)

    const uniforms = THREE.UniformsUtils.merge([
      {
        useOctNormal: { value: ElevationMaterial.containsOctNormals(decodedTile) },
        useTerrainElevation: { value: ElevationMaterial.containsAttribute(decodedTile, 'terrainElevation') },
        colorSteps: { value: colors },
        altitudeSteps: { value: altitudes },
        textureIntensity: { value: options.textureIntensity },
        hasTexture: { value: options.texture === null ? 0 : 1 },
        terrainTexture: { value: options.texture },
        lightVector: { value: options.lightVector },
        opacity: { value: options.opacity }
      },
      THREE.UniformsLib.fog
    ])

    super({
      vertexShader: vertexShader(),
      fragmentShader: fragmentShader({
        COLOR_STEPS_COUNT: sortedColorSteps.length
      }),
      uniforms
    })
  }

  static containsOctNormals (decodedTile: DecodedTile | undefined) {
    return this.containsAttribute(decodedTile, 'octNormal')
  }

  static containsAttribute (decodedTile: DecodedTile | undefined, name: string) {
    const geometry = decodedTile?.geometries[0]
    return geometry && geometry.vertexAttributes && geometry.vertexAttributes.some((attribute) => attribute.name === name)
  }
}
