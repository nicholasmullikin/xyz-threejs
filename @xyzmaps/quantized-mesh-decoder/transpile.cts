// Karma uses webpack 4, which cannot run the workspace's webpack 5 ts-loader.
const ts: typeof import("typescript") = require("typescript")

module.exports = function transpile(code: string) {
  return ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.ESNext }
  }).outputText
}
