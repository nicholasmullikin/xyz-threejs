/*
 * Copyright © 2017-2019 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

require('dotenv').config()
const path = require('path')
const webpack = require('webpack')
const { common } = require('../../../scripts/map-webpack.cts')

const config = {
  ...common,
  context: __dirname,
  output: { path: path.join(__dirname, 'dist'), filename: '[name].bundle.js' }
}

module.exports = [
  {
    ...config,
    entry: { app: './src/app.ts' },
    devServer: { static: __dirname, devMiddleware: { publicPath: '/dist/' } },
    plugins: [new webpack.EnvironmentPlugin({ APP_ID: '', APP_CODE: '', CESIUM_USER_ACCESS_TOKEN: '' })]
  },
  {
    ...config,
    target: 'webworker',
    entry: {
      'quantized-mesh-decoder': './src/quantized-mesh-decoder-worker.ts',
      'png-decoder': './src/png-decoder-worker.ts'
    }
  }
]
