/**
 * Spec 04 §5's second box, "zero reads of internal `memory`", held: the feel laws (`packages/drag/src/internal/drag/
 * feel/`) are black-box. Every module there imports only Effect, the scene, the public `Morph` (how any two scenes
 * blend, which is no engine's), the feel's own modules and, as types alone, the public `Drag`, so a law reaches an
 * engine only through the `Driver` it is handed (`feel/driver.ts`: `start` and the session it gives, `reach`,
 * `mainMarks`, `grabOf`, `grabPoint` and the feel), and a planted mutant is checked as the real engine is (PAT-20). An import of `../memory.ts`, or of any other module of the engine's,
 * would let a law read what the engine holds; a value import of `Drag` would let it start the real engine around the
 * driver. A session is its members and nothing else, so no law reaches the actor through one either.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, layer } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { pressAt, slider, stops } from "../drag/slider.ts"

/** An import as a module writes it: what it names, and whether it brings in types alone. */
interface Import {
  readonly specifier: string
  readonly typeOnly: boolean
}

/** Code without its comments, so an import written in a doc comment is not one. */
const code = (text: string): string =>
  Array.join(
    Array.filter(String.split(String.replace(text, /\/\*[\s\S]*?\*\//g, ""), "\n"), (l) =>
      !String.startsWith(String.trimStart(l), "//")),
    "\n"
  )

/**
 * A module's imports and re-exports, static and dynamic. Only `import type` and `export type` bring in types alone;
 * an import clause holds no `=`, `:`, `(` or `)`, so a match never runs on from a statement that is not one.
 */
const importsOf = (text: string): ReadonlyArray<Import> => [
  ...Array.map(
    [...String.matchAll(code(text), /^(?:import|export)\s+(type\s+)?(?:[^;"=:()]*?\s+from\s+)?"([^"]+)"/gm)],
    (m) => ({ specifier: m[2]!, typeOnly: m[1] !== undefined })
  ),
  ...Array.map([...String.matchAll(code(text), /\bimport\s*\(\s*"([^"]+)"/g)], (m) => ({
    specifier: m[1]!,
    typeOnly: false
  }))
]

/** Where the feel's modules sit, and the public `Drag` they may read types from. */
const places = Effect.gen(function*() {
  const path = yield* Path.Path
  const src = path.resolve(import.meta.dirname, "../../../drag/src")
  return { feel: path.join(src, "internal", "drag", "feel"), drag: path.join(src, "Drag.ts") }
})

/** Whether a module at `file` under the feel may import `i`: Effect, the scene, `Morph`, its own, `Drag`'s types. */
const allowed = (path: Path.Path, at: { readonly feel: string; readonly drag: string }, file: string, i: Import) => {
  if (i.specifier === "effect" || String.startsWith(i.specifier, "effect/")) return true
  if (String.startsWith(i.specifier, "@effect-diagram/scene/")) return true
  if (i.specifier === "@effect-diagram/morph/Morph") return true
  if (!String.startsWith(i.specifier, ".")) return false
  const to = path.resolve(path.dirname(file), i.specifier)
  return String.startsWith(to, at.feel + path.sep) || (to === at.drag && i.typeOnly)
}

/** Every TypeScript file under a folder. */
const walk = (
  dir: string
): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const found = yield* Effect.forEach(
      yield* fs.readDirectoryEntries(dir),
      (e) =>
        e.type === "Directory"
          ? walk(path.join(dir, e.name))
          : Effect.succeed(String.endsWith(e.name, ".ts") ? Array.of(path.join(dir, e.name)) : Array.empty<string>()),
      { concurrency: 1 }
    )
    return Array.flatten(found)
  })

describe("the feel laws read no engine's memory (spec 04 §5, box 2)", () => {
  layer(Layer.merge(BunFileSystem.layer, Path.layer))((it) => {
    it.effect("every module of the feel imports Effect, the scene, Morph, its own modules and Drag's types alone", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const at = yield* places
        const files = yield* walk(at.feel)
        const reads = yield* Effect.forEach(files, (file) =>
          Effect.map(fs.readFileString(file), (text) =>
            Array.map(
              Array.filter(importsOf(text), (i) => !allowed(path, at, file, i)),
              (i) => `${path.relative(at.feel, file)} imports ${i.typeOnly ? "the types of " : ""}${i.specifier}`
            )), { concurrency: 1 })
        expect(files.length).toBeGreaterThan(10)
        expect(Array.flatten(reads)).toEqual([])
      }))

    it.effect("tells a law that reads the engine's memory, or starts the real engine, from one that does neither", () =>
      Effect.gen(function*() {
        const path = yield* Path.Path
        const at = yield* places
        const space = path.join(at.feel, "space.ts")
        const rests = path.join(at.feel, "laws", "rests.ts")
        const planted = (file: string, text: string) => Array.map(importsOf(text), (i) => allowed(path, at, file, i))
        expect({
          ownAndPublicTypes: planted(
            rests,
            "import type * as Drag from \"../../../../Drag.ts\"\nimport {\n  check,\n  rest\n} from \"../drive.ts\""
          ),
          blend: planted(space, "import * as Morph from \"@effect-diagram/morph/Morph\""),
          memory: planted(space, "import { feelOf } from \"../memory.ts\""),
          copies: planted(space, "import { copiesOf } from \"../copies.ts\""),
          memoryTypes: planted(space, "import type { Memory } from \"../memory.ts\""),
          dragValue: planted(space, "import * as Drag from \"../../../Drag.ts\""),
          dynamic: planted(space, "const m = await import(\"../actor.ts\")"),
          reexport: planted(rests, "export { grabIn } from \"../../memory.ts\"")
        }).toEqual({
          ownAndPublicTypes: [true, true],
          blend: [true],
          memory: [false],
          copies: [false],
          memoryTypes: [false],
          dragValue: [false],
          dynamic: [false],
          reexport: [false]
        })
      }))

    it.effect("a session is its members and nothing else: no field of it reaches the actor", () =>
      Effect.scoped(Effect.gen(function*() {
        const session = yield* Drag.start(slider({ spec: () => stops() }), pressAt(50))
        expect(Array.sort(Record.keys({ ...session }), String.Order)).toEqual([
          "awaitSettled",
          "cancel",
          "drop",
          "latest",
          "move",
          "previews",
          "rebase",
          "spec",
          "towards"
        ])
      })))
  })
})
