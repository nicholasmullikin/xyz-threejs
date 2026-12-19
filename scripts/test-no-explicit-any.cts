const test = (require("node:test") as typeof import("node:test"))
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const ts: typeof import("typescript") = require("typescript")

test("workspace TypeScript has no explicit any annotations", () => {
  const config = ts.getParsedCommandLineOfConfigFile("tsconfig.json", {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(error) {
      throw Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"))
    },
  })
  if (!config?.fileNames.length) throw Error("No TypeScript files found")
  const violations: string[] = []
  for (const file of config.fileNames) {
    const source = ts.createSourceFile(file, ts.sys.readFile(file)!, ts.ScriptTarget.Latest)
    function visit(node: import("typescript").Node) {
      if (node.kind === ts.SyntaxKind.AnyKeyword) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
        violations.push(`${file}:${line + 1}`)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  assert.deepEqual(violations, [])
})
