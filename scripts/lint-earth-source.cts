const path: typeof import("node:path") = require("node:path"),
  { ESLint }: typeof import("eslint") = require("eslint"),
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
      {
        ignores: ["**/*.d.ts"],
        files: ["@xyzmaps/harp-earth/src/**/*.{ts,cts}"],
        languageOptions: { parserOptions: { project: "./tsconfig.json", tsconfigRootDir: root } },
        rules: {
          "@typescript-eslint/no-unsafe-call": "error",
          "@typescript-eslint/no-unsafe-assignment": "error",
          "@typescript-eslint/no-unsafe-member-access": "error",
          "@typescript-eslint/no-unsafe-argument": "error",
          "@typescript-eslint/no-unsafe-return": "error",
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
  const warnings = results.reduce((sum, file) => sum + file.warningCount, 0)
  const verbose = process.argv.includes("--warnings")
  if (warnings && !verbose)
    console.warn(`${warnings} type warnings. Run yarn lint:earth --warnings for locations.`)
  const errors = ESLint.getErrorResults(results)
  process.stdout.write(await formatter.format(verbose ? results : errors))
  if (errors.length) process.exitCode = 1
}
main().catch(e => {
  console.error(e.message)
  process.exitCode = 1
})
