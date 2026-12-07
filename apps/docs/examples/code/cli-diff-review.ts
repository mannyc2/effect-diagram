// What an edit changed, for a review. `effect-diagram diff before.mmd after.mmd` compares two diagrams of one type
// by key and answers in words and as a JSON Patch; `--png` writes both drawings side by side. Two versions of the
// ready gate from this repository's history: the commit that added the docs project to its tests stage, and the
// one before it.
import * as Schema from "effect/Schema"
import { spawnSync } from "node:child_process"
import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { after, before } from "../cli-diff-review.ts"

const bin = fileURLToPath(new URL("../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts", import.meta.url))
const Answer = Schema.fromJsonString(Schema.Struct({ words: Schema.String, patch: Schema.Array(Schema.Unknown) }))

/** Runs the diff in `dir`: its answer, and whether the side-by-side PNG was written. */
export const diff = (dir: string) => {
  writeFileSync(join(dir, "before.mmd"), before)
  writeFileSync(join(dir, "after.mmd"), after)
  const args = ["diff", "before.mmd", "after.mmd", "--png", "diff.png"]
  const run = spawnSync("bun", ["--conditions=@effect-diagram/source", bin, ...args], { cwd: dir, encoding: "utf8" })
  return {
    status: run.status,
    answer: Schema.decodeSync(Answer)(run.stdout),
    png: existsSync(join(dir, "diff.png"))
  }
}
