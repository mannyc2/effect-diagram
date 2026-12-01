/**
 * Which folder of src may import which, as `.oxlintrc.imports.json` holds it. The rules are tried on a small
 * tree of modules written for the test: each module imports what its folder may and what it may not, and the
 * linter is to refuse the second and nothing else.
 */
import { BunServices } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Effect, FileSystem, Path, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

const PACKAGE = new URL("..", import.meta.url).pathname
const CONFIG = ".oxlintrc.imports.json"

// The packages outside that only some folders import.
const PELE = "pele"
const FOLDKIT = "foldkit/html"
const EFFECT_UI = "@effect/ui/html"
const BUN = "@effect/platform-bun/BunRuntime"
const RESVG = "@resvg/resvg-js"

/** A module at a path under src, what it imports that its folder may, and what it imports that its folder may not. */
type Tried = Readonly<{ module: string; may: ReadonlyArray<string>; mayNot: ReadonlyArray<string> }>

/** A module in a folder at src's root, importing from each folder beside it: `up` is the way from the module to src. */
const beside = (up: string, folders: ReadonlyArray<string>): ReadonlyArray<string> => folders.map((folder) => `${up}${folder}/There.ts`)

/** The core's folders, in the order an import goes down: each imports its own and the folders before it. */
const LAYERS = ["model", "text", "picture", "layout", "scene", "check", "draw"]

/** The folders built on the core. */
const BUILT_ON = ["types", "formats", "drag", "mermaid", "rpc", "internal/browser", "effect-ui", "cli", "mcp", "png"]

const CORE: ReadonlyArray<Tried> = [
  {
    module: "src/Here.ts",
    may: ["./There.ts", ...beside("./", LAYERS), "effect", "effect/Schema"],
    mayNot: [...beside("./", BUILT_ON), PELE, FOLDKIT, EFFECT_UI, BUN, RESVG]
  },
  ...LAYERS.flatMap((layer, index) => [
    {
      module: `src/${layer}/Here.ts`,
      may: ["./There.ts", "./inner/There.ts", ...beside("../", LAYERS.slice(0, index)), "effect"],
      mayNot: [...beside("../", [...LAYERS.slice(index + 1), ...BUILT_ON]), PELE, FOLDKIT, EFFECT_UI, BUN, RESVG]
    },
    // A folder inside one of the core's is held to its rule, however deep.
    {
      module: `src/${layer}/inner/Here.ts`,
      may: ["../There.ts", ...beside("../../", LAYERS.slice(0, index))],
      mayNot: beside("../../", [...LAYERS.slice(index + 1), ...BUILT_ON])
    }
  ]),
  { module: "src/text/fonts/Here.ts", may: ["../There.ts", "./There.ts", "../../model/There.ts"], mayNot: beside("../../", ["picture", "draw", "types", "foldkit"]) },
  { module: "src/layout/layered/Here.ts", may: ["../There.ts", ...beside("../../", ["model", "text", "picture"])], mayNot: beside("../../", ["scene", "check", "draw", "mermaid", "cli"]) }
]

const UNPLACED: ReadonlyArray<Tried> = [
  { module: "src/unplaced/Here.ts", may: ["../There.ts"], mayNot: [...beside("../", ["types", "drag", "internal/browser"]), FOLDKIT] },
  { module: "src/internal/unplaced/Here.ts", may: ["../There.ts", "../model/There.ts", "../../model/There.ts"], mayNot: [...beside("../", ["types", "drag", "browser"]), ...beside("../../", ["types"]), FOLDKIT] }
]

const TYPES: ReadonlyArray<Tried> = [
  {
    module: "src/types/Here.ts",
    may: ["../There.ts", "./There.ts", "./chart/There.ts", ...beside("../", LAYERS), "effect"],
    mayNot: [...beside("../", ["formats", "drag", "mermaid", "rpc", "internal/browser", "foldkit", "effect-ui", "cli", "mcp", "png"]), PELE, FOLDKIT, EFFECT_UI, BUN, RESVG]
  },
  { module: "src/types/chart/Here.ts", may: ["../../There.ts", "../There.ts"], mayNot: beside("../../", ["mermaid", "formats"]) }
]

const FORMATS_AND_DRAG: ReadonlyArray<Tried> = ["formats", "drag"].map((folder) => ({
  module: `src/${folder}/Here.ts`,
  may: ["../There.ts", ...beside("../", ["types", "formats", "drag"]), "effect"],
  mayNot: [...beside("../", ["mermaid", "rpc", "internal/browser", "foldkit", "effect-ui", "cli", "mcp", "png"]), PELE, FOLDKIT, EFFECT_UI, BUN, RESVG]
}))

const READERS: ReadonlyArray<Tried> = [
  {
    module: "src/mermaid/Here.ts",
    may: ["../There.ts", ...beside("../", ["types", "formats", "drag", "mermaid"]), "effect", PELE],
    mayNot: [...beside("../", ["rpc", "internal/browser", "foldkit", "effect-ui", "cli", "mcp", "png"]), FOLDKIT, EFFECT_UI, BUN, RESVG]
  },
  // The readers' glob takes a folder inside theirs, as chart/ is.
  { module: "src/mermaid/chart/Here.ts", may: ["../../There.ts", "../There.ts", "./There.ts", ...beside("../../", ["types"])], mayNot: beside("../../", ["foldkit", "effect-ui", "png"]) }
]

const BROWSER: ReadonlyArray<Tried> = [
  {
    module: "src/internal/browser/Here.ts",
    may: ["./There.ts", "./inner/There.ts", ...beside("../../", LAYERS), "effect"],
    mayNot: [...beside("../../", ["types", "formats", "drag", "mermaid", "rpc", "foldkit", "effect-ui", "cli", "mcp", "png"]), PELE, FOLDKIT, EFFECT_UI, BUN, RESVG]
  }
]

/** Each folder, the folders it imports, its own among them, and the packages outside it may not import, as the rules above try them. */
const IMPORTS: ReadonlyArray<readonly [string, ReadonlyArray<string>, ReadonlyArray<string>]> = [
  ...LAYERS.map((layer, index) => [layer, LAYERS.slice(0, index + 1), [PELE, FOLDKIT, EFFECT_UI, BUN, RESVG]] as const),
  ["types", [...LAYERS, "types"], [PELE, FOLDKIT, EFFECT_UI, BUN, RESVG]],
  ["formats", [...LAYERS, "types", "formats", "drag"], [PELE, FOLDKIT, EFFECT_UI, BUN, RESVG]],
  ["drag", [...LAYERS, "types", "formats", "drag"], [PELE, FOLDKIT, EFFECT_UI, BUN, RESVG]],
  ["mermaid", [...LAYERS, "types", "formats", "drag", "mermaid"], [FOLDKIT, EFFECT_UI, BUN, RESVG]]
]

/** A module importing each folder's own modules under src/internal: `up` is the way from the module to src. internal/browser has no others. */
const inside = (up: string, folders: ReadonlyArray<string>): ReadonlyArray<string> =>
  folders.filter((folder) => !folder.startsWith("internal/")).map((folder) => `${up}internal/${folder}/There.ts`)

/** A module in a folder under src/internal, importing from each folder beside it there. */
const besideInside = (folders: ReadonlyArray<string>): ReadonlyArray<string> => folders.map((folder) => `../${folder.replace(/^internal\//, "")}/There.ts`)

const INTERNAL: ReadonlyArray<Tried> = [
  { module: "src/Inside.ts", may: inside("./", LAYERS), mayNot: inside("./", BUILT_ON) },
  ...IMPORTS.flatMap(([folder, may, packages]) => {
    const mayNot = [...LAYERS, ...BUILT_ON].filter((other) => !may.includes(other))
    return [
      // A module of the folder imports the folder's own under src/internal, and those of the folders it may import.
      { module: `src/${folder}/Inside.ts`, may: inside("../", may), mayNot: inside("../", mayNot) },
      // A module under src/internal/<folder> imports what the folder may, there or under src, and no more.
      {
        module: `src/internal/${folder}/Here.ts`,
        may: ["./There.ts", "./inner/There.ts", ...beside("../../", may), ...besideInside(may), "effect"],
        mayNot: [...beside("../../", mayNot), ...besideInside(mayNot), ...packages]
      }
    ]
  }),
  // A folder inside one under src/internal is held to its rule, however deep.
  {
    module: "src/internal/text/fonts/Here.ts",
    may: ["../There.ts", "../../model/There.ts", "../../../model/There.ts"],
    mayNot: [...beside("../../", ["picture", "draw", "types", "foldkit"]), ...beside("../../../", ["picture", "types"])]
  },
  {
    module: "src/internal/layout/layered/Here.ts",
    may: ["../There.ts", ...beside("../../", ["model", "text", "picture"]), ...beside("../../../", ["model", "text", "picture", "layout"])],
    mayNot: [...beside("../../", ["scene", "check", "draw", "mermaid", "cli"]), ...beside("../../../", ["scene", "draw"])]
  }
]

const written = (tried: Tried): string => [...tried.may, ...tried.mayNot].map((from, index) => `import * as m${index} from "${from}"`).join("\n")

/** Modules whose imports are written out, since how each imports is what is tried. */
const OTHER_WAYS = {
  "src/types/Ways.ts": [
    'import type { Read } from "../mermaid/There.ts"',
    'export const later = () => import("../foldkit/There.ts")',
    'export * from "../cli/There.ts"',
    "export type Kept = Read"
  ].join("\n"),
  // Two modules that import each other, and three in a ring.
  "src/One.ts": 'import { two } from "./Two.ts"\nexport const one = () => two',
  "src/Two.ts": 'import { one } from "./One.ts"\nexport const two = () => one',
  "src/types/First.ts": 'import { second } from "./Second.ts"\nexport const first = () => second',
  "src/types/Second.ts": 'import { third } from "./Third.ts"\nexport const second = () => third',
  "src/types/Third.ts": 'import { first } from "./First.ts"\nexport const third = () => first',
  // A chain that ends, which is no ring.
  "src/Top.ts": 'import { middle } from "./Middle.ts"\nexport const top = () => middle',
  "src/Middle.ts": 'import { bottom } from "./Bottom.ts"\nexport const middle = () => bottom',
  "src/Bottom.ts": "export const bottom = 1"
}

const Report = Schema.fromJsonString(Schema.Struct({
  diagnostics: Schema.Array(Schema.Struct({ code: Schema.String, message: Schema.String, filename: Schema.String }))
}))

/** What the linter finds in the tree with the package's own rules: each finding's rule, module and message. */
const findings = await Effect.scoped(Effect.gen(function*() {
  const [fs, path, spawner] = yield* Effect.all([FileSystem.FileSystem, Path.Path, ChildProcessSpawner.ChildProcessSpawner])
  const folder = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-imports-" })
  yield* fs.copyFile(path.join(PACKAGE, CONFIG), path.join(folder, CONFIG))
  const modules: ReadonlyArray<readonly [string, string]> = [
    ...[...CORE, ...UNPLACED, ...TYPES, ...FORMATS_AND_DRAG, ...READERS, ...BROWSER, ...INTERNAL].map((tried) => [tried.module, written(tried)] as const),
    ...Object.entries(OTHER_WAYS)
  ]
  yield* Effect.forEach(
    modules,
    Effect.fnUntraced(function*([module, source]) {
      const target = path.join(folder, module)
      yield* fs.makeDirectory(path.dirname(target), { recursive: true })
      yield* fs.writeFileString(target, source)
    }),
    { discard: true }
  )
  const handle = yield* spawner.spawn(ChildProcess.make(path.join(PACKAGE, "node_modules/.bin/oxlint"), ["-c", CONFIG, "-f", "json", "src"], { cwd: folder }))
  const [stdout] = yield* Effect.zip(Stream.mkString(Stream.decodeText(handle.stdout)), handle.exitCode, { concurrent: true })
  return Schema.decodeUnknownSync(Report)(stdout).diagnostics
})).pipe(Effect.provide(BunServices.layer), Effect.runPromise)

/** The imports of a module that the linter refused, as the module wrote them. */
const refused = (module: string): ReadonlyArray<string> =>
  findings.flatMap((found) => {
    const from = found.code === "eslint(no-restricted-imports)" && found.filename === module ? /^'(.+)' import is restricted/.exec(found.message)?.[1] : undefined
    return from === undefined ? [] : [from]
  })

/** Each module tried refuses the imports its folder may not make, and no other. */
const holds = (all: ReadonlyArray<Tried>): void => {
  for (const tried of all) expect([tried.module, ...[...refused(tried.module)].sort()]).toEqual([tried.module, ...[...tried.mayNot].sort()])
}

describe("which folder may import which", () => {
  it("the core imports its own modules and Effect, and nothing built on it, and each of its folders imports its own and the folders below it, and none above", () => holds(CORE))

  it("a folder the rules don't name is held to the core's rule", () => holds(UNPLACED))

  it("a type imports the core and other types", () => holds(TYPES))

  it("the formats and the dragging import the core, the types and each other", () => holds(FORMATS_AND_DRAG))

  it("a reader imports all of those and Pele, and nothing of the contract, the board or the tools", () => holds(READERS))

  it("what a board does in a browser imports the core alone, and Effect, so every framework's board can share it", () => holds(BROWSER))

  it("a module under src/internal/<folder> is held to the folder's rule, there or under src, and the folder imports it", () => holds(INTERNAL))

  it("an import of a type alone, one that loads later and one passed on are refused as any other", () => {
    expect([...refused("src/types/Ways.ts")].sort()).toEqual(["../cli/There.ts", "../foldkit/There.ts", "../mermaid/There.ts"])
  })

  it("modules that import each other are refused, two of them or a ring of three, and a chain that ends is not", () => {
    const inRing = findings.filter((found) => found.code === "import(no-cycle)").map((found) => found.filename)
    expect([...inRing].sort()).toEqual(["src/One.ts", "src/Two.ts", "src/types/First.ts", "src/types/Second.ts", "src/types/Third.ts"])
  })

  it("finds nothing else in the tree", () => {
    expect([...new Set(findings.map((found) => found.code))].sort()).toEqual(["eslint(no-restricted-imports)", "import(no-cycle)"])
  })
})
