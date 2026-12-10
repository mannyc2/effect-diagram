// Diagrams checked in CI. `effect-diagram check <file>` prints its answer as JSON and exits 1 when the diagram has
// an error, so one step fails the build on it. In GitHub Actions, after `bun install`:
//
//   - run: for f in docs/*.mmd; do bunx effect-diagram check "$f" || exit 1; done
//
// Here the step runs over this site's own flowcharts, each written to a file the CLI reads: Mermaid as it is, YAML
// as JSON (`{type, model}`), since the CLI reads JSON, Mermaid and the line form. In this repository the bin runs
// from its source, which is what `bun --conditions=@effect-diagram/source` asks for.
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import { prepareExample } from "../../src/draw.ts"
import type { Example } from "../../src/Example.ts"

/** The bin, from its source in this repository. */
const bin = Effect.map(
  Path.Path,
  (path) => path.join(import.meta.dirname, "../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts")
)
const json = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

/** Each example written as a file in `dir` and checked there, with the exit status the CI step would see. */
export const checkAll = Effect.fn("docs/cli-check-in-ci/checkAll")(
  function*(dir: string, examples: ReadonlyArray<Example>) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    return yield* Effect.forEach(examples, (e) =>
      Effect.gen(function*() {
        const file = e.format === "mermaid" ? `${e.id}.mmd` : `${e.id}.json`
        const text = e.format === "mermaid" ? e.text : yield* json({ type: e.types[0], model: prepareExample(e).model })
        yield* fs.writeFileString(path.join(dir, file), text)
        const status = yield* spawner.exitCode(
          ChildProcess.make({ cwd: dir })`bun --conditions=@effect-diagram/source ${yield* bin} check ${file}`
        )
        return { id: e.id, file, status }
      }), { concurrency: 1 })
  }
)
