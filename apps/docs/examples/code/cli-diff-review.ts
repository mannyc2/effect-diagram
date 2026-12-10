// What an edit changed, for a review. `effect-diagram diff before.mmd after.mmd` compares two diagrams of one type
// by key and answers in words and as a JSON Patch; `--png` writes both drawings side by side. Two versions of the
// ready gate from this repository's history: the commit that added the docs project to its tests stage, and the
// one before it.
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { after, before } from "../cli-diff-review.ts"

/** The bin, from its source in this repository. */
const bin = Effect.map(
  Path.Path,
  (path) => path.join(import.meta.dirname, "../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts")
)
const Answer = Schema.fromJsonString(Schema.Struct({ words: Schema.String, patch: Schema.Array(Schema.Unknown) }))

/** The bin run in `dir` as a shell runs it: its exit status, and what it printed. */
const effectDiagram = Effect.fnUntraced(function*(dir: string, args: ReadonlyArray<string | number>) {
  const bun = yield* ChildProcess.make({ cwd: dir })`bun --conditions=@effect-diagram/source ${yield* bin} ${args}`
  const [stdout, status] = yield* Effect.all([Stream.mkString(Stream.decodeText(bun.stdout)), bun.exitCode], {
    concurrency: 2
  })
  return { status, stdout }
}, Effect.scoped)

const decodeAnswer = Schema.decodeEffect(Answer)

/** Runs the diff in `dir`: its answer, and whether the side-by-side PNG was written. */
export const diff = Effect.fn("docs/cli-diff-review/diff")(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.writeFileString(path.join(dir, "before.mmd"), before)
  yield* fs.writeFileString(path.join(dir, "after.mmd"), after)
  const run = yield* effectDiagram(dir, ["diff", "before.mmd", "after.mmd", "--png", "diff.png"])
  return {
    status: run.status,
    answer: yield* decodeAnswer(run.stdout),
    png: yield* fs.exists(path.join(dir, "diff.png"))
  }
})
