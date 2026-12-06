/**
 * The guides. Each shows its files whole; every link between them finds its page and section; and every example of
 * a feature is shown by one guide, but those that show what only their sheet has. What a guide's prose says is what
 * its code returns: Getting started's install is the package README's and its first drawing draws the pie the page
 * shows, a type is a Schema (Schema's own functions work on Flowchart), and a type the library has draws with no
 * `Part` anywhere. Check and fix asks four questions of a text with a mistake (the problem's path and fix, what
 * salvage removed) and lists and counts every code. A type of your own gets its checks from its two marks.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Problem from "effect-diagram/Problem"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { describe, expect, it } from "vitest"
import * as mistakes from "../guides/check-and-fix/mistakes.ts"
import { files as start, installOf, pets, readme } from "../guides/getting-started.ts"
import * as draw from "../guides/getting-started/draw.ts"
import * as schema from "../guides/getting-started/schema.ts"
import { guides, sheetsOnly } from "../guides/index.ts"
import { Line } from "../guides/own-type/line.ts"
import { areas } from "../src/areas.ts"
import catalog from "../src/catalog.json" with { type: "json" }
import { drawBlocks, partsOf, scenesOf } from "../src/draw.ts"
import { examples, read } from "../src/files.ts"
import { groups } from "../src/guidesPage.ts"
import type * as Page from "../src/Page.ts"
import { names } from "../src/types.ts"

const all = await examples()
const docs = guides.map((guide) => ({ guide, doc: guide.page(read) }))
const docOf = (id: string): Page.Page => {
  const found = docs.find((d) => d.doc.id === id)
  if (found === undefined) throw new Error(`no guide ${id}`)
  return found.doc
}
const proseOf = (doc: Page.Page): string =>
  doc.blocks.flatMap((b) => (b._tag === "text" || b._tag === "note" ? [b.text] : [])).join("\n")
const shownBy = (doc: Page.Page): ReadonlyArray<string> =>
  doc.blocks.flatMap((b) => (b._tag === "shows" ? [b.example] : []))

describe("the guides", () => {
  it.each(docs.map((d) => [d.doc.id, d] as const))("%s shows each of its files whole", (_, { doc, guide }) => {
    const shown = doc.blocks.flatMap((b) => (b._tag === "code" && b.runs !== undefined ? [b] : []))
    expect(shown.map((b) => b.runs).sort()).toEqual(Object.values(guide.files ?? {}).sort())
    for (const b of shown) expect(b.code).toBe(read(b.runs ?? "").trimEnd())
  })

  it("each sit in a group of the list, with a lede in plain words: its page, its card and its description show it", () => {
    for (const { doc, guide } of docs) {
      expect(groups).toContain(guide.group)
      expect(doc.lede, doc.id).not.toMatch(/[`*[\]]/)
    }
    expect(new Set(docs.map((d) => d.doc.id)).size).toBe(docs.length)
  })

  it("link only to guides, sections, sheets and pages that are there", () => {
    const blocks = new Map(docs.map(({ doc }) => [doc.id, new Set(doc.blocks.map((b) => b.id))]))
    for (const { doc } of docs) {
      for (const [, path = "", section] of proseOf(doc).matchAll(/\]\((\/[^)#\s]*)(?:#([^)\s]+))?\)/g)) {
        const link = `${doc.id}: ${path}${section === undefined ? "" : `#${section}`}`
        const [, kind, id = ""] = /^\/(guides|e|examples)\/([a-z0-9-]+)$/.exec(path) ?? []
        if (kind === "guides") {
          expect(blocks.has(id), link).toBe(true)
          if (section !== undefined) expect(blocks.get(id)?.has(section), link).toBe(true)
        } else if (kind === "e") {
          expect(all.some((e) => e.id === id), link).toBe(true)
        } else if (kind === "examples") {
          expect(areas.some((a) => a.slug === id), link).toBe(true)
        } else {
          expect(["/play", "/examples"], link).toContain(path)
        }
      }
    }
  })

  it("show every example of a feature once, but those that show what only their sheet has", () => {
    const shown = docs.flatMap(({ doc }) => shownBy(doc))
    expect(shown.filter((id, i) => shown.indexOf(id) !== i)).toEqual([])
    expect(shown.filter((id) => !all.some((e) => e.id === id))).toEqual([])
    // The examples of a type are those the catalog groups under a type (or as custom types); the rest show a feature.
    const ofTypes = new Set([...Object.values(names), "Custom types"])
    const group = new Map(catalog.map((r) => [r.id, r.group]))
    const features = all.filter((e) => !ofTypes.has(group.get(e.id) ?? "")).map((e) => e.id)
    expect(features.filter((id) => !shown.includes(id)).sort()).toEqual([...sheetsOnly].sort())
  })
})

describe("Getting started", () => {
  const doc = docOf("getting-started")
  const code = (id: string): string => {
    const b = doc.blocks.find((x) => x.id === id)
    if (b?._tag !== "code") throw new Error(`no code block ${id}`)
    return b.code
  }

  it("installs as the package's README says", () => {
    expect(code("install-code")).toBe(installOf(read(readme)).commands)
  })

  it("draws the pie its first drawing's code draws", () => {
    const first = read(start.first)
    expect(first).toContain(`title: "${pets.title}"`)
    for (const s of pets.slices) expect(first).toContain(`{ label: "${s.label}", value: ${s.value} }`)
  })

  it("a type is a Schema: Schema's own functions work on Flowchart", () => {
    expect(schema.isFlowchart).toBe(true)
    expect(schema.name).toBe("flowchart")
    expect(schema.forAgents).toHaveProperty("schema")
  })

  it("draws a type the library has with no Part anywhere", async () => {
    expect(read(start.draw)).not.toMatch(/effect-diagram\/Part"/)
    expect(await Effect.runPromise(draw.svg)).toMatch(/^<svg /)
  })
})

describe("Check and fix", () => {
  const prose = proseOf(docOf("check-and-fix"))

  it("asks four questions of a text with a mistake, and the prose gives their answers", async () => {
    expect(Result.isFailure(mistakes.checked)).toBe(true)

    expect(mistakes.problems).toHaveLength(1)
    const [problem] = mistakes.problems
    expect(problem?.code).toBe("dangling-ref")
    expect(problem?.at).toBe("/edges/write->chek/to")
    expect(prose).toContain("`dangling-ref` at `/edges/write->chek/to`")
    const fix = problem?.fix?.[0]?.description ?? ""
    expect(fix).toBe("retargets chek to check, the nearest id")
    expect(prose).toContain(`"${fix}"`)

    const drawn = await Effect.runPromise(mistakes.drawn)
    expect(drawn.problems.map((p) => p.code)).toEqual(["dangling-ref"])
    expect(partsOf(drawn.scene)).toEqual(["nodes/write", "nodes/check"])

    // Salvage removed the edge; it did not retarget it, which is the problem's fix, for a person or an agent.
    expect(mistakes.repaired.applied).toEqual([{ op: "remove", path: "/edges/write->chek" }])
    expect(mistakes.repaired.model).toMatchObject({ edges: [] })
    expect(prose).toContain("it removed the edge to `chek`")
  })

  it("counts the codes it lists, and lists every one", () => {
    expect(prose).toContain(`the library's own ${Problem.codes.length} codes`)
    expect(prose).toContain(`${Problem.codes.filter((c) => c.fix !== undefined).length} of these codes also come`)
    for (const c of Problem.codes) expect(prose).toContain(`- \`${c.code}\`: ${c.summary}`)
  })
})

describe("A type of your own", () => {
  const doc = docOf("own-type")

  it("gets its checks from its two marks: a dangling hop, the nearest stop, the hop dropped", () => {
    const stops = [{ id: "check", name: "check" }, { id: "measure", name: "measure" }]
    const input = { stops, hops: [{ from: "check", to: "measur" }] }
    const [problem] = Diagram.problems(Line)(input)
    expect(problem?.code).toBe("dangling-ref")
    expect(problem?.at).toBe("/hops/check->measur/to")
    expect(problem?.fix?.[0]).toMatchObject({ op: "replace", value: "measure" })
    expect(Diagram.salvage(Line)(input).model).toEqual({ stops, hops: [] })
    expect(proseOf(doc)).toContain("offers the nearest stop as the fix, and can drop the hop")
  })

  it("draws its example as the spans of one drawUnknown, each hop known by its ends", () => {
    const line = drawBlocks(doc, { line: Line }).get("custom-drawn")
    if (line === undefined) throw new Error("the type's drawing is missing")
    for (const scene of scenesOf(line)) {
      expect(partsOf(scene)).toEqual(expect.arrayContaining(["stops/check", "hops/check->measure", "stops/paint"]))
    }
  })
})
