/**
 * The gallery's search, over every example's own metadata: free words, `type:` `from:` `feature:` `level:` `is:`,
 * the field over the facet buttons, and facet counts that leave their own facet out.
 */
import { describe, expect, it } from "vitest"
import { examples } from "../src/files.ts"
import { counts, merge, parse, results } from "../src/search.ts"
import type { Entry } from "../src/search.ts"

// The character's own examples (step 14) stay out of these counts: they were made from step 13's set.
const entries: ReadonlyArray<Entry> = (await examples()).filter((e) => !e.id.startsWith("character-")).map((e) => ({
  id: e.id,
  title: e.title,
  types: e.types,
  features: e.features,
  level: e.level,
  from: e.source.from,
  cite: e.source.cite,
  story: e.story,
  drawn: true
}))
const planned: Entry = { ...entries[0]!, id: "planned-row", title: "A row not drawn yet", drawn: false }
const ids = (q: string, list: ReadonlyArray<Entry> = entries) => results(list, parse(q)).map((e) => e.id)

describe("the gallery's search", () => {
  it("reads facets and words, the last of a facet winning", () => {
    expect(parse("type:pie level:2 Corpus type:sankey")).toEqual({
      words: ["corpus"],
      picked: { type: "sankey", level: "2" }
    })
  })

  it("keeps what every facet and word matches", () => {
    expect(ids("type:sequence")).toHaveLength(6)
    expect(ids("type:sequence level:3")).toEqual(["sequence-webauthn-ceremonies"])
    expect(ids("from:spec type:flowchart").sort()).toEqual([
      "flowchart-http-cache-reuse",
      "flowchart-nist-incident-response"
    ])
    expect(ids("feature:drag").sort()).toEqual(["eventmodeling-board-drag", "kanban-rewrite-plan"])
    expect(ids("type:pie nothing-matches-this")).toEqual([])
  })

  it("puts drawn entries before planned ones, and finds planned ones by is:", () => {
    const list = [planned, ...entries]
    expect(ids("is:planned", list)).toEqual(["planned-row"])
    expect(ids("", list).at(-1)).toBe("planned-row")
  })

  it("counts a facet's values as if that facet were not picked", () => {
    const q = merge("level:3", { type: "flowchart" })
    expect(q.picked).toEqual({ level: "3", type: "flowchart" })
    expect(counts(entries, q, "level").get("1")).toBe(3)
    expect(counts(entries, q, "type").get("sequence")).toBe(1)
  })

  it("lets the field's facet win over a button's", () => {
    expect(merge("type:pie", { type: "flowchart" }).picked.type).toBe("pie")
  })
})
