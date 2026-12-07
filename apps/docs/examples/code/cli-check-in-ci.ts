// Diagrams checked in CI. `effect-diagram check <file>` prints its answer as JSON and exits 1 when the diagram has
// an error, so one step fails the build on it. In GitHub Actions, after `bun install`:
//
//   - run: for f in docs/*.mmd; do bunx effect-diagram check "$f" || exit 1; done
//
// Here the step runs over this site's own flowcharts, each written to a file the CLI reads: Mermaid as it is, YAML
// as JSON (`{type, model}`), since the CLI reads JSON, Mermaid and the line form. In this repository the bin runs
// from its source, which is what `bun --conditions=@effect-diagram/source` asks for.
import * as Schema from "effect/Schema"
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { prepareExample } from "../../src/draw.ts"
import type { Example } from "../../src/Example.ts"

const bin = fileURLToPath(new URL("../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts", import.meta.url))
const json = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))

/** Each example written as a file in `dir` and checked there, with the exit status the CI step would see. */
export const checkAll = (dir: string, examples: ReadonlyArray<Example>) =>
  examples.map((e) => {
    const file = e.format === "mermaid" ? `${e.id}.mmd` : `${e.id}.json`
    const text = e.format === "mermaid" ? e.text : json({ type: e.types[0], model: prepareExample(e).model })
    writeFileSync(join(dir, file), text)
    const run = spawnSync("bun", ["--conditions=@effect-diagram/source", bin, "check", file], { cwd: dir })
    return { id: e.id, file, status: run.status }
  })
