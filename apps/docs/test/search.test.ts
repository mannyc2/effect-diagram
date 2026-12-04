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

  // The gallery grows, so each query keeps exactly the entries its facets pick, these among them.
  const only = (q: string, keep: (e: Entry) => boolean) =>
    expect(ids(q).sort()).toEqual(entries.filter(keep).map((e) => e.id).sort())

  it("keeps what every facet and word matches", () => {
    only("type:sequence", (e) => e.types.includes("sequence"))
    expect(ids("type:sequence")).toEqual(expect.arrayContaining(["sequence-oauth-pkce", "sequence-tls13-handshake"]))
    only("type:sequence level:3", (e) => e.types.includes("sequence") && e.level === 3)
    expect(ids("type:sequence level:3")).toContain("sequence-webauthn-ceremonies")
    only("from:spec type:flowchart", (e) => e.from === "spec" && e.types.includes("flowchart"))
    expect(ids("from:spec type:flowchart")).toEqual(
      expect.arrayContaining(["flowchart-http-cache-reuse", "flowchart-nist-incident-response"])
    )
    only("feature:drag", (e) => e.features.includes("drag"))
    expect(ids("feature:drag")).toEqual(expect.arrayContaining(["eventmodeling-board-drag", "kanban-rewrite-plan"]))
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
    const flowchart = entries.filter((e) => e.types.includes("flowchart"))
    expect(counts(entries, q, "level").get("1")).toBe(flowchart.filter((e) => e.level === 1).length)
    expect(counts(entries, q, "type").get("sequence")).toBe(
      entries.filter((e) => e.level === 3 && e.types.includes("sequence")).length
    )
  })

  it("lets the field's facet win over a button's", () => {
    expect(merge("type:pie", { type: "flowchart" }).picked.type).toBe("pie")
  })
})
