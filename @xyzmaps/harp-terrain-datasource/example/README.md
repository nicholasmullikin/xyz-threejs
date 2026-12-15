# Grand Teton terrain example

Run these commands from the repository root. The example uses the local terrain package and the shared Webpack configuration.

```sh
yarn install --immutable
npm --prefix @xyzmaps/harp-terrain-datasource/example start
```

Open http://localhost:8080/. The default elevation and wireframe views use public [Grand Teton tiles](https://github.com/nik-garmash/grand-teton-tiles). No credentials are required.

To build the app and its two workers into `example/dist`, run
`npm --prefix @xyzmaps/harp-terrain-datasource run build-example`.

The optional Cesium dataset uses `CESIUM_USER_ACCESS_TOKEN`. The legacy HERE texture style uses `APP_ID` and `APP_CODE`. Set these in the shell or in `example/.env` before starting the build. The browser bundle includes supplied values, so use only credentials intended for public clients.

See the [license](../LICENSE).
