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
import * as Schema from "effect/Schema"
import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import box from "../block-css-box-model.ts"

const bin = fileURLToPath(new URL("../../../../node_modules/effect-diagram-cli/bin/effect-diagram.ts", import.meta.url))
const Parts = Schema.fromJsonString(Schema.Struct({
  parts: Schema.Array(Schema.Struct({
    at: Schema.String,
    role: Schema.String,
    label: Schema.String,
    box: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])
  }))
}))

const effectDiagram = (dir: string, ...args: ReadonlyArray<string>) =>
  spawnSync("bun", ["--conditions=@effect-diagram/source", bin, ...args], { cwd: dir, encoding: "utf8" })

/** The three commands run in `dir` on the CSS box model: the types' lines, the parts, and the PNG's bytes. */
export const run = (dir: string) => {
  writeFileSync(join(dir, "box.mmd"), box.text)
  const types = effectDiagram(dir, "types")
  const parts = effectDiagram(dir, "draw", "box.mmd", "--as", "parts")
  const png = effectDiagram(dir, "draw", "box.mmd", "--png", "box.png", "--width", "390")
  return {
    types: types.stdout.trimEnd().split("\n"),
    parts: Schema.decodeSync(Parts)(parts.stdout).parts,
    status: [types.status, parts.status, png.status],
    png: readFileSync(join(dir, "box.png"))
  }
}
