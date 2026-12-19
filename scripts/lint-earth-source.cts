const path = require("node:path"),
  { ESLint } = require("eslint"),
  globals = require("globals"),
  { source, example, root, terrainRequire } = require("./lib/earth-source.cts")
async function main() {
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      {
        ignores: ["**/*.d.ts"],
        files: ["**/*.ts", "**/*.cts"],
        languageOptions: {
          parser: require("@typescript-eslint/parser"),
          sourceType: "module",
          ecmaVersion: "latest",
          globals: { ...globals.browser, ...globals.node },
        },
        plugins: { "@typescript-eslint": require("@typescript-eslint/eslint-plugin") },
        rules: {
          ...require("@eslint/js").configs.recommended.rules,
          "no-undef": "off",
          "no-unused-vars": "off",
          "@typescript-eslint/no-unused-vars": [
            "error",
            {
              argsIgnorePattern: "^_",
              varsIgnorePattern: "^_",
              caughtErrorsIgnorePattern: "^_",
            },
          ],
        },
      },

    ],
  })
  const results = await eslint.lintFiles([
    path.join(source, "*.{ts,cts}"),
    path.join(example, "*.{ts,cts}"),
    path.join(path.dirname(terrainRequire.resolve("./index.ts")), "../{geomorph,raster}/*.ts"),
  ])
  const formatter = await eslint.loadFormatter("stylish")
  process.stdout.write(formatter.format(results))
  if (results.some((r: {errorCount: number}) => r.errorCount)) process.exitCode = 1
}
main().catch(e => {
  console.error(e.message)
  process.exitCode = 1
})
