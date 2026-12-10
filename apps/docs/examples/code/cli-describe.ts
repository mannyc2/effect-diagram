// What a screen reader hears. `effect-diagram draw <diagram> --as words` answers with the words the drawing is
// described by, which `Diagram.describe` writes and the SVG carries as its description (`<desc>`, which its
// `aria-labelledby` names), with the problems drawing found. 0.1.0-beta.0's `describe` command is this now; every
// `draw` answer carries `words`.
//
//   effect-diagram draw pkce.mmd --as words
//
// In this repository the bin runs from its source, which is what `bun --conditions=@effect-diagram/source` asks for;
// installed, the command is `effect-diagram`.
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import pkce from "../sequence-oauth-pkce.ts"

/** The bin, from its source in this repository. */
const bin = Effect.map(
  Path.Path,
  (path) => path.join(import.meta.dirname, "../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts")
)
const Answer = Schema.fromJsonString(Schema.Struct({
  words: Schema.String,
  problems: Schema.Array(Schema.Struct({ code: Schema.String, severity: Schema.String }))
}))

/** The bin run in `dir` as a shell runs it: its exit status, and what it printed. */
const effectDiagram = Effect.fnUntraced(function*(dir: string, args: ReadonlyArray<string | number>) {
  const bun = yield* ChildProcess.make({ cwd: dir })`bun --conditions=@effect-diagram/source ${yield* bin} ${args}`
  const [stdout, status] = yield* Effect.all([Stream.mkString(Stream.decodeText(bun.stdout)), bun.exitCode], {
    concurrency: 2
  })
  return { status, stdout }
}, Effect.scoped)

const decodeAnswer = Schema.decodeEffect(Answer)

/** Runs `draw --as words` in `dir` on the PKCE sequence, at a phone's width: its exit status and its answer. */
export const describe = Effect.fn("docs/cli-describe/describe")(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.writeFileString(path.join(dir, "pkce.mmd"), pkce.text)
  const run = yield* effectDiagram(dir, ["draw", "pkce.mmd", "--as", "words", "--width", 390])
  return { status: run.status, answer: yield* decodeAnswer(run.stdout) }
})
