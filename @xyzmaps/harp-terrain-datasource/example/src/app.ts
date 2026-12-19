/*
 * Copyright © 2017-2020 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import * as dat from 'dat.gui'
import { MapView } from '@xyzmaps/harp-mapview'
import {
  GeoCoordinates,
  hereTilingScheme,
  webMercatorTilingScheme
} from '@xyzmaps/harp-geoutils'
import { MapControls } from '@xyzmaps/harp-map-controls'
import { TerrainDataSource } from '@xyzmaps/harp-terrain-datasource'
import { QUANTIZED_MESH_TILE_DECODER_ID } from '@xyzmaps/harp-terrain-datasource/src/quantized-mesh/tile-decoder.ts'

import config from './config.ts'
import {
  datasetList,
  stylesList
} from './constants.ts'
import fetchCesiumWorldTerrainTile from './fetch-cesium-tile.ts'
import fetchSampleTile from './fetch-sample-tile.ts'
import getTileMaterial from './get-tile-material.ts'
import './attribution-ui.ts'

const QUANTIZED_MESH_DECODER_URL = './dist/quantized-mesh-decoder.bundle.js'

function fetchWorldTerrainToken () {
  if (!config.CESIUM_USER_ACCESS_TOKEN) return Promise.resolve()
  const url = `https://api.cesium.com/v1/assets/1/endpoint?access_token=${config.CESIUM_USER_ACCESS_TOKEN}`

  return window.fetch(url)
    .then(res => res.json())
    .then(endpoint => endpoint.accessToken)
    .catch(err => console.log(err))
}

function initializeMapView (canvas: HTMLCanvasElement) {
  const mapView = new MapView({
    minZoomLevel: 8,
    maxZoomLevel: 14,
    canvas,
    maxVisibleDataSourceTiles: 300,
    tileCacheSize: 1000
  })

  /* eslint-disable no-new */
  new MapControls(mapView)
  /* eslint-enable no-new */

  mapView.resize(window.innerWidth, window.innerHeight)

  window.addEventListener('resize', () => {
    mapView.resize(window.innerWidth, window.innerHeight)
  })

  return mapView
}

function createCesiumWorldTerrainDataSource (worldTerrainToken: string, options: { dataset: string; style: string; }) {
  return new TerrainDataSource({
    concurrentDecoderServiceName: QUANTIZED_MESH_TILE_DECODER_ID,
    concurrentDecoderScriptUrl: QUANTIZED_MESH_DECODER_URL,
    name: 'cesium',
    tilingScheme: hereTilingScheme,
    fetchTile: (tileKey, signal) => fetchCesiumWorldTerrainTile(tileKey, worldTerrainToken, signal),
    getTileMaterial: (mapTile, decodedTile) => getTileMaterial(mapTile, decodedTile, options)
  })
}

function createSampleTilesDataSource (options: { dataset: string; style: string; }) {
  return new TerrainDataSource({
    concurrentDecoderServiceName: QUANTIZED_MESH_TILE_DECODER_ID,
    concurrentDecoderScriptUrl: QUANTIZED_MESH_DECODER_URL,
    name: 'sample',
    tilingScheme: webMercatorTilingScheme,
    fetchTile: fetchSampleTile,
    getTileMaterial: (mapTile, decodedTile) => getTileMaterial(mapTile, decodedTile, options),
    storageLevelOffset: 2,
    minDataLevel: 8,
    maxDataLevel: 14
  })
}

fetchWorldTerrainToken().then(worldTerrainToken => {
  const uiOptions = {
    dataset: datasetList[0],
    style: stylesList[0]
  }
  const mapView = initializeMapView(document.querySelector<HTMLCanvasElement>('#map')!)

  const cesiumWorldTerrainDataSource = createCesiumWorldTerrainDataSource(worldTerrainToken, uiOptions)
  const sampleDataSource = createSampleTilesDataSource(uiOptions)
  mapView.addDataSource(cesiumWorldTerrainDataSource)
  mapView.addDataSource(sampleDataSource)

  sampleDataSource.enabled = uiOptions.dataset === datasetList[0]
  cesiumWorldTerrainDataSource.enabled = uiOptions.dataset === datasetList[1]

  mapView.lookAt({
    target: new GeoCoordinates(43.751997519592596, -110.73214288570348),
    zoomLevel: 12,
    tilt: 35
  })

  const gui = new dat.GUI({ width: 300 })
  const datasetController = gui.add(uiOptions, 'dataset', worldTerrainToken ? datasetList : datasetList.slice(0, 1))
  const styleController = gui.add(uiOptions, 'style', config.APP_ID && config.APP_CODE ? stylesList : stylesList.filter(s => s !== 'Texture'))

  function updateTiles () {
    mapView.clearTileCache()
    mapView.update()
  }

  datasetController.onChange(dataset => {
    sampleDataSource.enabled = dataset === datasetList[0]
    cesiumWorldTerrainDataSource.enabled = dataset === datasetList[1]
    styleController.setValue(stylesList[0])
    styleController.updateDisplay()

    // Disable texture style for Cesium World Terrain tiles for now
    // as we have only texture tiles in mercator tiling
    // scheme and Cesium tiles are using Equirectangular.
    styleController
      .domElement
      .querySelectorAll<HTMLOptionElement>('option[value*=Texture]')
      .forEach(option => { option.disabled = dataset === datasetList[1] })

    updateTiles()
    window.postMessage({ type: 'dataset-change', dataset }, '*')
  })
  styleController.onChange(updateTiles)
})
