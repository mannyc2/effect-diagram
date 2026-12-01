// Every fix that is one change, made as the `fix` tool makes it, held to what it made before a change was a JSON
// Patch operation (REWRITE.md at f57f40e5a, step 3's gate). The drill's kept runs sent no text with a change, so the cases are
// test/fixes/Broken.ts, a broken diagram for each place in src that writes one: for each, the codes of the problems
// with a change, how many changes the tool made, the text it wrote back and the codes left. `UPDATE_FIXES=1` writes
// test/fixes/fixed.json. It was written when a change was a path and a value, and moved once as a change became a
// JSON Patch operation: case 46, a merge's id GitGraph removes, which a path and a value set to undefined and the
// Schema refused, is now removed and made.
import { expect, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { RpcTest } from "effect/rpc"
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { Diagrams, Handlers, Served } from "effect-diagram/cli/mcp"
import { BROKEN } from "../fixes/Broken.ts"

const KEPT = fileURLToPath(new URL("./fixes/fixed.json", import.meta.url))

/** The contract's client, answered in-process. */
const client = RpcTest.makeClient(Diagrams, { flatten: true })

/** What the tools say of a broken diagram: the codes of its problems with a change, and what `fix` made, wrote and left. */
type Fixed = Readonly<{ changes: ReadonlyArray<string>; made: number; text: string | null; left: ReadonlyArray<string> }>

layer(Handlers.pipe(Layer.provideMerge(Served)))("each fix that is one change", (it) => {
  it.effect("is made as it was made when a change was a path and a value, but where one removes a key", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const found: Record<string, Fixed> = {}
      for (const [index, each] of BROKEN.entries()) {
        const given = each.type === undefined ? { text: each.text } : { text: each.text, type: each.type }
        const checked = yield* ask("check", given)
        const fixed = yield* ask("fix", given)
        found[`${index} ${each.site} ${each.code}`] = {
          changes: checked.problems.flatMap((problem) => (problem.change === undefined ? [] : [problem.code])),
          made: fixed.made,
          text: fixed.text ?? null,
          left: fixed.left.map((problem) => problem.code)
        }
      }
      // Every broken diagram has a problem with a change.
      expect(Object.entries(found).filter(([, each]) => each.changes.length === 0).map(([name]) => name)).toEqual([])
      if (process.env["UPDATE_FIXES"] === "1") writeFileSync(KEPT, `${JSON.stringify(found, null, 2)}\n`)
      expect(found).toEqual(JSON.parse(readFileSync(KEPT, "utf8")))
    }))
})
