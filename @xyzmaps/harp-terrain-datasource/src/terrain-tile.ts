import type { TileKey, GeoCoordinates } from "@xyzmaps/harp-geoutils";
import type { DecodedTile } from "@xyzmaps/harp-datasource-protocol";
import type { TileObject } from "@xyzmaps/harp-mapview/lib/Tile";
/*
 * Copyright © 2017-2019 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three'
import { DataSource, Tile, registerTileObject } from '@xyzmaps/harp-mapview'

import { ElevationMaterial } from './elevation-styling.ts'

interface MaterialRequest {
  decodedTile: import("@xyzmaps/harp-datasource-protocol").DecodedTile
  pending: boolean
  material?: THREE.Material
  used?: boolean
}

export class TerrainTile extends Tile {
  private materialRequest?: MaterialRequest
  declare readonly dataSource: import("./index").TerrainDataSource

  constructor (dataSource: DataSource, tileKey: TileKey) {
    super(dataSource, tileKey, 0, true)
  }

  acceptTileUpdate (decodedTile: DecodedTile) {
    for (const geometry of decodedTile?.geometries ?? []) {
      const position = geometry.vertexAttributes?.find((attr) => attr.name === 'position')
      if (!position?.metadata?.terrainNormalized) continue

      const { minHeight, maxHeight } = position.metadata
      const tilingProjection = this.dataSource.getTilingScheme().projection
      const southwest = tilingProjection.projectPoint(this.geoBox.southWest)
      const northeast = tilingProjection.projectPoint(this.geoBox.northEast)
      const positions = new Float32Array(position.buffer)
      const elevations = new Float32Array(positions.length / 3)
      const sourcePoint = new THREE.Vector3()
      const worldPoint = new THREE.Vector3()
      const { xAxis, yAxis, zAxis } = this.boundingBox

      for (let i = 0; i < positions.length; i += 3) {
        const elevation = THREE.MathUtils.lerp(minHeight, maxHeight, positions[i + 2])
        sourcePoint.set(
          THREE.MathUtils.lerp(southwest.x, northeast.x, positions[i]),
          THREE.MathUtils.lerp(southwest.y, northeast.y, positions[i + 1]),
          elevation
        )
        this.projection.reprojectPoint(tilingProjection, sourcePoint, worldPoint)
        worldPoint.sub(this.center)
        positions[i] = worldPoint.dot(xAxis)
        positions[i + 1] = worldPoint.dot(yAxis)
        positions[i + 2] = worldPoint.dot(zAxis)
        elevations[i / 3] = elevation
      }
      geometry.vertexAttributes!.push({
        name: 'terrainElevation',
        type: 'float',
        buffer: elevations.buffer,
        itemCount: 1
      })
      position.metadata.terrainNormalized = 0
    }
    return true
  }

  updateGeometry (...args: Parameters<Tile["updateGeometry"]>) {
    const { decodedTile } = this
    const { getTileMaterial } = this.dataSource.options
    if (getTileMaterial && decodedTile && decodedTile.geometries.length > 0 &&
        !this.m_tileGeometryLoader?.isSettled && !this.dataSource.isDetached()) {
      if (this.materialRequest?.decodedTile !== decodedTile) {
        this.releaseUnusedMaterial()
        const request: MaterialRequest = this.materialRequest = { decodedTile, pending: true }
        try {
          const result = getTileMaterial.call(this, this, decodedTile)
          if (result && 'then' in result) {
            Promise.resolve(result).then(material => {
              if (this.materialRequest === request && this.decodedTile === decodedTile) {
                request.material = material
              } else if (material) {
                material.dispose()
              }
            }).catch(error => console.error('Terrain material creation failed', error))
              .finally(() => {
                request.pending = false
                if (this.materialRequest === request) this.dataSource.requestUpdate()
              })
          } else {
            request.pending = false
            request.material = result
          }
        } catch (error) {
          request.pending = false
          console.error('Terrain material creation failed', error)
        }
      }
      if (this.materialRequest?.pending) return true
    }
    return super.updateGeometry(...args)
  }

  createTerrainMaterial () {
    const request = this.materialRequest
    if (request?.decodedTile === this.decodedTile && request?.material !== undefined) {
      request.used = true
      return request.material
    }
    return new ElevationMaterial(this.decodedTile)
  }

  releaseUnusedMaterial () {
    const request = this.materialRequest
    this.materialRequest = undefined
    if (request && !request.used && request.material) request.material.dispose()
  }

  async loadingFinished () {
    this.releaseUnusedMaterial()
    for (const object of this.objects) {
      if ((object as THREE.Mesh).geometry?.userData.attributeMetadata?.position?.terrainSurface) {
        object.userData.terrainSurface = true
      }
    }
    const { getCustomObjects } = this.dataSource.options
    if (getCustomObjects && !this.disposed && this.objects.length > 0) {
      try {
        await getCustomObjects.call(this, this)
        if (!this.disposed) this.dataSource.requestUpdate()
      } catch (error) {
        console.error('Terrain custom object creation failed', error)
      }
    }
  }

  dispose () {
    this.releaseUnusedMaterial()
    super.dispose()
  }

  calculateLocalDisplacement (geoCoordinates: GeoCoordinates) {
    const geometry = (this.objects.find(object => (object as THREE.Mesh).isMesh) as THREE.Mesh | undefined)?.geometry
    const position = geometry?.getAttribute('position')
    const index = geometry?.index
    const displacement = new THREE.Vector3()
    if (!position || !("array" in position) || !index) return displacement

    const world = this.projection.projectPoint(geoCoordinates, new THREE.Vector3())
    const up = this.projection.surfaceNormal(world, new THREE.Vector3())
    const rotation = this.boundingBox.getRotationMatrix()
    const inverseRotation = rotation.clone().invert()
    const origin = world.sub(this.center).applyMatrix4(inverseRotation)
    const bounds = this.boundingBox
    const reach = bounds.extents.length() + bounds.position.distanceTo(this.center) + origin.length() + 1
    up.transformDirection(inverseRotation)
    const ray = new THREE.Ray(origin.addScaledVector(up, reach), up.negate())
    const triangle = new THREE.Triangle()
    const intersection = new THREE.Vector3()
    let nearestDistance = Infinity

    for (let i = 0; i < index.count; i += 3) {
      triangle.a.fromBufferAttribute(position, index.getX(i))
      triangle.b.fromBufferAttribute(position, index.getX(i + 1))
      triangle.c.fromBufferAttribute(position, index.getX(i + 2))
      if (ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, intersection)) {
        const distance = ray.origin.distanceToSquared(intersection)
        if (distance < nearestDistance) {
          nearestDistance = distance
          displacement.copy(intersection)
        }
      }
    }
    return displacement.applyMatrix4(rotation)
  }

  addObject (geoCoordinates: GeoCoordinates, object: TileObject) {
    if (!this.disposed && this.geoBox.contains(geoCoordinates)) {
      object.displacement = this.calculateLocalDisplacement(geoCoordinates)
      registerTileObject(this, object, undefined)
      this.objects.push(object)
      this.invalidateResourceInfo()
      this.dataSource.requestUpdate()
    }
  }
}

export { ElevationMaterial }
