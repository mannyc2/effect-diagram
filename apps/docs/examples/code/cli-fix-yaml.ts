// A problem's fix, written back to the file. `effect-diagram check` names each problem with its fix, a JSON Patch,
// and exits 1 on an error; `effect-diagram edit --ops fix.json --write` applies that patch and writes the diagram
// back in its file's own form. (`check --fix` does both at once: it applies each problem's fix, checks again, and
// writes the file back, never salvage's removals.) The CLI reads JSON, Mermaid and the line form, not YAML, so
// check-misspelt-node's YAML is written as JSON first.
import * as Schema from "effect/Schema"
import { spawnSync } from "node:child_process"
import { copyFileSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { prepareExample } from "../../src/draw.ts"
import misspelt from "../check-misspelt-node.ts"

const bin = fileURLToPath(new URL("../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts", import.meta.url))
const json = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))
const Checked = Schema.fromJsonString(Schema.Struct({
  problems: Schema.Array(
    Schema.Struct({ code: Schema.String, at: Schema.String, fix: Schema.optionalKey(Schema.Array(Schema.Unknown)) })
  )
}))

/** The misspelt flow as the file the CLI reads. */
export const file = json({ type: "flowchart", model: prepareExample(misspelt).model })

/** In `dir`: check the file, apply its problems' fixes with edit, check again; and what `check --fix` writes. */
export const fix = (dir: string) => {
  const cli = (...args: Array<string>) =>
    spawnSync("bun", ["--conditions=@effect-diagram/source", bin, ...args], { cwd: dir, encoding: "utf8" })
  writeFileSync(join(dir, "gate.json"), file)
  copyFileSync(join(dir, "gate.json"), join(dir, "fixed.json"))
  const checked = cli("check", "gate.json")
  // The answer is the JSON on stdout; a check that fails says why in one line on stderr.
  const { problems } = Schema.decodeSync(Checked)(checked.stdout)
  writeFileSync(join(dir, "fix.json"), json(problems.flatMap((p) => p.fix ?? [])))
  const edited = cli("edit", "gate.json", "--ops", "fix.json", "--write")
  const again = cli("check", "gate.json")
  cli("check", "fixed.json", "--fix")
  return {
    checked: { status: checked.status, problems },
    edited: { status: edited.status, stderr: edited.stderr },
    again: { status: again.status },
    after: readFileSync(join(dir, "gate.json"), "utf8"),
    fixed: readFileSync(join(dir, "fixed.json"), "utf8")
  }
}
