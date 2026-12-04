import { describe, expect, it } from "@effect/vitest"
import * as fs from "node:fs"
import { fixture, MIGRATING, rewrite, same, table, written } from "../codes.ts"

// MIGRATING.md's problem-code table is bench/codes.ts's: every code 0.1.0-beta.0's source makes, mapped to a code the
// rewrite has (or none, with what happens instead), and the table as the script writes it. 0.1.0-beta.0's codes come
// from bench/fixtures/codes-0.1.0-beta.0.json (`bun bench/codes.ts --fixture` collects them from 9fed63dc's source;
// `--check` compares the two where git has that commit), so this test reads no git and holds in any checkout.
describe("MIGRATING.md's problem codes", () => {
  it("map every code of 0.1.0-beta.0, to codes the rewrite has, as bench/codes.ts writes them", async () => {
    const t = fixture()
    const r = await rewrite()
    // A `code:` given something other than a string: values passed along, and the two codes built from a word,
    // which the collector reads at their calls (`unknownIds`, `readResult`).
    expect(t.unread.map((u) => u.split(" ")[0])).toEqual([
      "src/draw/Limits.ts:89",
      "src/internal/check/ModelCheck.ts:262",
      "src/internal/mermaid/PeleText.ts:61",
      "src/internal/mermaid/Tokenizer.ts:368",
      "src/internal/mermaid/chart/Run.ts:47",
      "src/mermaid/GitGraph.ts:280",
      "src/mermaid/Sequence.ts:916",
      "src/model/MarkSchema.ts:34",
      "src/model/Problem.ts:64",
      "src/model/Problem.ts:93",
      "src/picture/SvgReader.ts:311",
      "src/text/Label.ts:44",
      "src/text/Label.ts:58",
      "src/types/EventModeling.ts:428"
    ])
    expect(t.codes.size).toBe(324)
    expect(r.builtin.length).toBe(31)
    const made = table(t, r)
    expect(made.unmapped).toEqual([])
    expect(made.extra).toEqual([])
    expect(made.missingTargets).toEqual([])
    const now = written(fs.readFileSync(MIGRATING, "utf8"))
    expect(now !== undefined && same(now, made.markdown)).toBe(true)
  })
})
