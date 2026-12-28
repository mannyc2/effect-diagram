/** The types that draw a visual take it from `kit/Draw` (`pictured`), not from one another. */
import { expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Fs from "node:fs"
import * as Path from "node:path"

it("pie and sequence import no drawing of flowchart's", () => {
  const types = Path.join(import.meta.dirname, "../../../types/src/types")
  const importsFlowchart = (dir: string) =>
    Array.some(
      Fs.readdirSync(Path.join(types, dir)),
      (f) => String.includes(`from "../flowchart/visual`)(Fs.readFileSync(Path.join(types, dir, f), "utf8"))
    )
  expect(Array.filter(["pie", "sequence"], importsFlowchart)).toEqual([])
  expect(Fs.existsSync(Path.join(types, "flowchart/visual.ts"))).toBe(false)
})
