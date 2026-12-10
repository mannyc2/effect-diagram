// The rest of 0.1.0-beta.0's commands, as the bin has them now: `types` lists the types it serves, `draw --as parts`
// gives each part's pointer, role, label and box (0.1.0-beta.0's `marks`), and `draw --png` writes the picture to
// look at (its `look`).
//
//   effect-diagram types
//   effect-diagram draw box.mmd --as parts
//   effect-diagram draw box.mmd --png box.png --width 390
//
// In this repository the bin runs from its source, which is what `bun --conditions=@effect-diagram/source` asks for;
// installed, the command is `effect-diagram`.
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import box from "../block-css-box-model.ts"

/** The bin, from its source in this repository. */
const bin = Effect.map(
  Path.Path,
  (path) => path.join(import.meta.dirname, "../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts")
)
const Parts = Schema.fromJsonString(Schema.Struct({
  parts: Schema.Array(Schema.Struct({
    at: Schema.String,
    role: Schema.String,
    label: Schema.String,
    box: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])
  }))
}))

/** The bin run in `dir` as a shell runs it: its exit status, and what it printed. */
const effectDiagram = Effect.fnUntraced(function*(dir: string, args: ReadonlyArray<string | number>) {
  const bun = yield* ChildProcess.make({ cwd: dir })`bun --conditions=@effect-diagram/source ${yield* bin} ${args}`
  const [stdout, status] = yield* Effect.all([Stream.mkString(Stream.decodeText(bun.stdout)), bun.exitCode], {
    concurrency: 2
  })
  return { status, stdout }
}, Effect.scoped)

const decodeParts = Schema.decodeEffect(Parts)

/** The three commands run in `dir` on the CSS box model: the types' lines, the parts, and the PNG's bytes. */
export const run = Effect.fn("docs/cli-types-marks-look/run")(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.writeFileString(path.join(dir, "box.mmd"), box.text)
  const types = yield* effectDiagram(dir, ["types"])
  const parts = yield* effectDiagram(dir, ["draw", "box.mmd", "--as", "parts"])
  const png = yield* effectDiagram(dir, ["draw", "box.mmd", "--png", "box.png", "--width", 390])
  return {
    types: String.split(String.trimEnd(types.stdout), "\n"),
    parts: (yield* decodeParts(parts.stdout)).parts,
    status: [types.status, parts.status, png.status],
    png: yield* fs.readFile(path.join(dir, "box.png"))
  }
})
