// What a screen reader hears. `effect-diagram draw <diagram> --as words` answers with the words the drawing is
// described by, which `Diagram.describe` writes and the SVG carries as its description (`<desc>`, which its
// `aria-labelledby` names), with the problems drawing found. 0.1.0-beta.0's `describe` command is this now; every
// `draw` answer carries `words`.
//
//   effect-diagram draw pkce.mmd --as words
//
// In this repository the bin runs from its source, which is what `bun --conditions=@effect-diagram/source` asks for;
// installed, the command is `effect-diagram`.
import * as Schema from "effect/Schema"
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import pkce from "../sequence-oauth-pkce.ts"

const bin = fileURLToPath(new URL("../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts", import.meta.url))
const Answer = Schema.fromJsonString(Schema.Struct({
  words: Schema.String,
  problems: Schema.Array(Schema.Struct({ code: Schema.String, severity: Schema.String }))
}))

/** Runs `draw --as words` in `dir` on the PKCE sequence, at a phone's width: its exit status and its answer. */
export const describe = (dir: string) => {
  writeFileSync(join(dir, "pkce.mmd"), pkce.text)
  const args = ["draw", "pkce.mmd", "--as", "words", "--width", "390"]
  const run = spawnSync("bun", ["--conditions=@effect-diagram/source", bin, ...args], { cwd: dir, encoding: "utf8" })
  return { status: run.status, answer: Schema.decodeSync(Answer)(run.stdout) }
}
