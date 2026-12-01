/**
 * The tests take the package as an app does: through its entry points, by name (`effect-diagram`,
 * `effect-diagram/types`, ...), and never by a path into src. So a test reaches what the package exports and
 * nothing else, and a module under src/internal is tested through the API that uses it. A test may still read a
 * file of src as text, as the tests of the import rules and of the presenter's lines do: that is reading, not
 * loading. TypeScript parses each file, through its API, and the rule finds every way a module is loaded: an
 * import, an import of types alone, a re-export, an `import()` of a value or of a type, and `require`.
 */
import { describe, expect, it } from "@effect/vitest"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  isCallExpression,
  isExportDeclaration,
  isExternalModuleReference,
  isIdentifier,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isImportTypeNode,
  isLiteralTypeNode,
  isNoSubstitutionTemplateLiteral,
  isStringLiteral,
  type Node,
  SyntaxKind
} from "typescript/ast"
import { API } from "typescript/sync"

const PACKAGE = fileURLToPath(new URL("..", import.meta.url))
const TESTS = join(PACKAGE, "test")
const NAME = "effect-diagram"

/** The text of a string written whole, with nothing put in it. */
const textOf = (node: Node | undefined): string | undefined =>
  node !== undefined && (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined

/** The path a node loads a module from, as written, where it loads one. */
const loadedBy = (node: Node): string | undefined => {
  if (isImportDeclaration(node)) return textOf(node.moduleSpecifier)
  if (isExportDeclaration(node)) return textOf(node.moduleSpecifier)
  if (isImportEqualsDeclaration(node)) return isExternalModuleReference(node.moduleReference) ? textOf(node.moduleReference.expression) : undefined
  if (isImportTypeNode(node)) return isLiteralTypeNode(node.argument) ? textOf(node.argument.literal) : undefined
  if (isCallExpression(node) && (node.expression.kind === SyntaxKind.ImportKeyword || (isIdentifier(node.expression) && node.expression.text === "require"))) {
    return textOf(node.arguments[0])
  }
  return undefined
}

/** Every path a module's text loads a module from, in its order. */
const loadedIn = (api: API, file: string, text: string): ReadonlyArray<string> => {
  const source = api.createSourceFile(file, text).sourceFile
  const found: Array<string> = []
  const visit = (node: Node): undefined => {
    const path = loadedBy(node)
    if (path !== undefined) found.push(path)
    node.forEachChild(visit)
    return undefined
  }
  source.forEachChild(visit)
  return found
}

/**
 * Whether a path a file at `file` loads is inside the package's src: relative to the file, absolute, a file URL, or
 * by the package's own name with a subpath into src. A query, such as `?raw`, is left off.
 */
const intoSrc = (file: string, path: string): boolean => {
  const bare = path.replace(/\?.*$/, "")
  const named = bare.startsWith(`${NAME}/`) ? join(PACKAGE, bare.slice(NAME.length + 1)) : undefined
  const target = named ?? (bare.startsWith("file://")
    ? fileURLToPath(bare)
    : bare.startsWith(".") || isAbsolute(bare)
    ? resolve(dirname(file), bare)
    : undefined)
  if (target === undefined) return false
  const inside = relative(join(PACKAGE, "src"), target)
  return inside === "" || (!inside.startsWith("..") && !isAbsolute(inside))
}

/** Each TypeScript file under a folder, by its path. */
const filesIn = (folder: string): ReadonlyArray<string> =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(ts|tsx|mts|cts)$/.test(file))
    .sort()
    .map((file) => join(folder, file))

/** Each load of a path inside src by the files given, as `<file>: <path>`, the file from the package's root. */
const loadsOfSrc = (files: ReadonlyArray<readonly [string, string]>): ReadonlyArray<string> => {
  const api = new API({ cwd: PACKAGE })
  try {
    return files.flatMap(([file, text]) => loadedIn(api, file, text).filter((path) => intoSrc(file, path)).map((path) => `${relative(PACKAGE, file)}: ${path}`))
  } finally {
    api.close()
  }
}

describe("the tests, through the entries", () => {
  it("finds each way a test could load a module inside src, and no read of a file as text", () => {
    const text = [
      'import { Mark } from "effect-diagram"',
      'import * as Pie from "../src/types/Pie.ts"',
      'import type { Box } from "../src/internal/model/Geometry.ts"',
      'import "../src/picture/Svg.ts"',
      'export { Diff } from "../src/scene/Diff.ts"',
      'export * from "../src/draw/Type.ts"',
      'import Old = require("../src/model/Mark.ts")',
      'const later = () => import("../src/mermaid/index.ts")',
      "const template = () => import(`../src/drag/index.ts`)",
      'type Kind = import("../src/model/Problem.ts").Problem',
      'const required = require("../src/internal/text/Description.ts")',
      `import { Json } from "${PACKAGE}src/formats/Json.ts"`,
      `import { Yaml } from "file://${PACKAGE}src/formats/Yaml.ts"`,
      'import { Board } from "effect-diagram/src/draw/Board.ts"',
      'import text from "../src/foldkit/Board.ts?raw"',
      // Reading a file of src as text loads nothing, and neither does a string that names one.
      'const code = readFileSync(new URL("../src/draw/Format.ts", import.meta.url), "utf8")',
      'const said = "../src/draw/Format.ts"',
      // A module beside the test, the package's entries by name, and a package outside.
      'import { random } from "./reading.ts"',
      'import { Flowchart } from "effect-diagram/types"',
      'import { Schema } from "effect"'
    ].join("\n")
    const file = join(TESTS, "Example.test.ts")
    expect(loadsOfSrc([[file, text]]).map((found) => found.replace(PACKAGE, "<package>/"))).toEqual([
      "test/Example.test.ts: ../src/types/Pie.ts",
      "test/Example.test.ts: ../src/internal/model/Geometry.ts",
      "test/Example.test.ts: ../src/picture/Svg.ts",
      "test/Example.test.ts: ../src/scene/Diff.ts",
      "test/Example.test.ts: ../src/draw/Type.ts",
      "test/Example.test.ts: ../src/model/Mark.ts",
      "test/Example.test.ts: ../src/mermaid/index.ts",
      "test/Example.test.ts: ../src/drag/index.ts",
      "test/Example.test.ts: ../src/model/Problem.ts",
      "test/Example.test.ts: ../src/internal/text/Description.ts",
      "test/Example.test.ts: <package>/src/formats/Json.ts",
      "test/Example.test.ts: file://<package>/src/formats/Yaml.ts",
      "test/Example.test.ts: effect-diagram/src/draw/Board.ts",
      "test/Example.test.ts: ../src/foldkit/Board.ts?raw"
    ])
  })

  it("has no file in test/ load a module inside src: each takes the package by its entries' names", () => {
    const files = filesIn(TESTS)
    // The rule reads the tests themselves, this one among them, so a reader that finds no file can't pass.
    expect(files).toContain(fileURLToPath(import.meta.url))
    expect(loadsOfSrc(files.map((file) => [file, readFileSync(file, "utf8")] as const))).toEqual([])
  })
})
