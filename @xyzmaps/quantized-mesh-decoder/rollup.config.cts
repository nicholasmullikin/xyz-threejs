const { terser } = require("rollup-plugin-terser")
const transpile = require("./transpile.cts")

const config = (file: string, plugins: import("rollup").Plugin[] = []) => ({
  input: 'src/index.ts',
  output: {
    name: 'quantized-mesh-decoder',
    format: 'umd',
    indent: false,
    exports: 'named',
    file
  },
  plugins: [{
    name: "typescript",
    transform(code: string, id: string) {
      if (!id.endsWith(".ts")) return null
      return transpile(code)
    }
  }, ...plugins]
})

module.exports = [
  config('dist/quantized-mesh-decoder.js'),
  config('dist/quantized-mesh-decoder.min.js', [terser({ numWorkers: 2 })])
]
