// A problem's fix, written back to the file. `effect-diagram check` names each problem with its fix, a JSON Patch,
// and exits 1 on an error; `effect-diagram edit --ops fix.json --write` applies that patch and writes the diagram
// back in its file's own form. (`check --fix` does both at once: it applies each problem's fix, checks again, and
// writes the file back, never salvage's removals.) The CLI reads JSON, Mermaid and the line form, not YAML, so
// check-misspelt-node's YAML is written as JSON first.
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { prepareExample } from "../../src/draw.ts"
import { json } from "../../src/Example.ts"
import misspelt from "../check-misspelt-node.ts"

/** The bin, from its source in this repository. */
const bin = Effect.map(
  Path.Path,
  (path) => path.join(import.meta.dirname, "../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts")
)
const Checked = Schema.fromJsonString(Schema.Struct({
  problems: Schema.Array(
    Schema.Struct({ code: Schema.String, at: Schema.String, fix: Schema.optionalKey(Schema.Array(Schema.Unknown)) })
  )
}))

/** The misspelt flow as the file the CLI reads. */
export const file = json({ type: "flowchart", model: prepareExample(misspelt).model })

/** The bin run in `dir` as a shell runs it: its exit status, and what it printed on stdout and stderr. */
const effectDiagram = Effect.fnUntraced(function*(dir: string, args: ReadonlyArray<string>) {
  const bun = yield* ChildProcess.make({ cwd: dir })`bun --conditions=@effect-diagram/source ${yield* bin} ${args}`
  const [stdout, stderr, status] = yield* Effect.all([
    Stream.mkString(Stream.decodeText(bun.stdout)),
    Stream.mkString(Stream.decodeText(bun.stderr)),
    bun.exitCode
  ], { concurrency: 3 })
  return { status, stdout, stderr }
}, Effect.scoped)

const decodeChecked = Schema.decodeEffect(Checked)

/** In `dir`: check the file, apply its problems' fixes with edit, check again; and what `check --fix` writes. */
export const fix = Effect.fn("docs/cli-fix-yaml/fix")(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.writeFileString(path.join(dir, "gate.json"), file)
  yield* fs.copyFile(path.join(dir, "gate.json"), path.join(dir, "fixed.json"))
  const checked = yield* effectDiagram(dir, ["check", "gate.json"])
  // The answer is the JSON on stdout; a check that fails says why in one line on stderr.
  const { problems } = yield* decodeChecked(checked.stdout)
  yield* fs.writeFileString(path.join(dir, "fix.json"), json(Array.flatMap(problems, (p) => p.fix ?? [])))
  const edited = yield* effectDiagram(dir, ["edit", "gate.json", "--ops", "fix.json", "--write"])
  const again = yield* effectDiagram(dir, ["check", "gate.json"])
  yield* effectDiagram(dir, ["check", "fixed.json", "--fix"])
  return {
    checked: { status: checked.status, problems },
    edited: { status: edited.status, stderr: edited.stderr },
    again: { status: again.status },
    after: yield* fs.readFileString(path.join(dir, "gate.json")),
    fixed: yield* fs.readFileString(path.join(dir, "fixed.json"))
  }
})
