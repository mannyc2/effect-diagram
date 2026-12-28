/**
 * The guides. Each shows its files whole; every link between them finds its page and section; and every example of
 * a feature is shown by one guide, but those that show what only their sheet has. What a guide's prose says is what
 * its code returns: Getting started's install is the package README's and its first drawing draws the pie the page
 * shows, a type is a Schema (Schema's own functions work on Flowchart), and a type the library has draws with no
 * `Part` anywhere. Check and fix asks four questions of a text with a mistake (the problem's path and fix, what
 * salvage removed) and lists and counts every code. A type of your own gets its checks from its two marks.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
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
import * as Page from "../src/Page.ts"
import { names } from "../src/types.ts"
import { load } from "./load.ts"
import { isCode, isProse } from "./tags.ts"

const all = await load(examples)
const docs = Array.map(guides, (guide) => ({ guide, doc: guide.page(read) }))
const docOf = (id: string): Page.Page =>
  Option.getOrThrowWith(Array.findFirst(docs, (d) => d.doc.id === id), () => new Error(`no guide ${id}`)).doc
const proseOf = (doc: Page.Page): string =>
  Array.join(Array.flatMap(doc.blocks, (b) => (isProse(b) ? [b.text] : [])), "\n")
const shownBy = (doc: Page.Page): ReadonlyArray<string> =>
  Array.flatMap(doc.blocks, (b) => (Page.isShows(b) ? [b.example] : []))

describe("the guides", () => {
  it.each(Array.map(docs, (d) => [d.doc.id, d] as const))("%s shows each of its files whole", (_, { doc, guide }) => {
    const shown = Array.flatMap(doc.blocks, (b) => (isCode(b) && b.runs !== undefined ? [b] : []))
    expect(Array.sort(Array.map(shown, (b) => b.runs ?? ""), String.Order))
      .toEqual(Array.sort(Record.values(guide.files ?? {}), String.Order))
    for (const b of shown) expect(b.code).toBe(String.trimEnd(read(b.runs ?? "")))
  })

  it("each sit in a group of the list, with a lede in plain words: its page, its card and its description show it", () => {
    for (const { doc, guide } of docs) {
      expect(groups).toContain(guide.group)
      expect(doc.lede, doc.id).not.toMatch(/[`*[\]]/)
    }
    expect(new Set(Array.map(docs, (d) => d.doc.id)).size).toBe(docs.length)
  })

  it("link only to guides, sections, sheets and pages that are there", () => {
    const blocks = new Map(Array.map(docs, ({ doc }) => [doc.id, new Set(Array.map(doc.blocks, (b) => b.id))] as const))
    for (const { doc } of docs) {
      for (const [, path = "", section] of String.matchAll(proseOf(doc), /\]\((\/[^)#\s]*)(?:#([^)\s]+))?\)/g)) {
        const link = `${doc.id}: ${path}${section === undefined ? "" : `#${section}`}`
        const [, kind, id = ""] = /^\/(guides|e|examples)\/([a-z0-9-]+)$/.exec(path) ?? []
        if (kind === "guides") {
          expect(blocks.has(id), link).toBe(true)
          if (section !== undefined) expect(blocks.get(id)?.has(section), link).toBe(true)
        } else if (kind === "e") {
          expect(Array.some(all, (e) => e.id === id), link).toBe(true)
        } else if (kind === "examples") {
          expect(Array.some(areas, (a) => a.slug === id), link).toBe(true)
        } else {
          expect(["/play", "/examples"], link).toContain(path)
        }
      }
    }
  })

  it("show every example of a feature once, but those that show what only their sheet has", () => {
    const shown = Array.flatMap(docs, ({ doc }) => shownBy(doc))
    expect(Array.filter(shown, (id, i) => shown.indexOf(id) !== i)).toEqual([])
    expect(Array.filter(shown, (id) => !Array.some(all, (e) => e.id === id))).toEqual([])
    // The examples of a type are those the catalog groups under a type (or as custom types); the rest show a feature.
    const ofTypes = new Set([...Record.values(names), "Custom types"])
    const group = new Map(Array.map(catalog, (r) => [r.id, r.group] as const))
    const features = Array.map(Array.filter(all, (e) => !ofTypes.has(group.get(e.id) ?? "")), (e) => e.id)
    expect(Array.sort(Array.filter(features, (id) => !shown.includes(id)), String.Order))
      .toEqual(Array.sort(sheetsOnly, String.Order))
  })
})

describe("Getting started", () => {
  const doc = docOf("getting-started")
  const code = (id: string): string => {
    const b = Option.getOrUndefined(Array.findFirst(doc.blocks, (x) => x.id === id))
    if (!isCode(b)) throw new Error(`no code block ${id}`)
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

  it.effect("draws a type the library has with no Part anywhere", () =>
    Effect.gen(function*() {
      expect(read(start.draw)).not.toMatch(/effect-diagram\/Part"/)
      expect(yield* draw.svg).toMatch(/^<svg /)
    }))
})

describe("Check and fix", () => {
  const prose = proseOf(docOf("check-and-fix"))

  it.effect("asks four questions of a text with a mistake, and the prose gives their answers", () =>
    Effect.gen(function*() {
      expect(Result.isFailure(mistakes.checked)).toBe(true)

      expect(mistakes.problems).toHaveLength(1)
      const [problem] = mistakes.problems
      expect(problem?.code).toBe("dangling-ref")
      expect(problem?.at).toBe("/edges/write->chek/to")
      expect(prose).toContain("`dangling-ref` at `/edges/write->chek/to`")
      const fix = problem?.fix?.[0]?.description ?? ""
      expect(fix).toBe("retargets chek to check, the nearest id")
      expect(prose).toContain(`"${fix}"`)

      const drawn = yield* mistakes.drawn
      expect(Array.map(drawn.problems, (p) => p.code)).toEqual(["dangling-ref"])
      expect(partsOf(drawn.scene)).toEqual(["nodes/write", "nodes/check"])

      // Salvage removed the edge; it did not retarget it, which is the problem's fix, for a person or an agent.
      expect(mistakes.repaired.applied).toEqual([{ op: "remove", path: "/edges/write->chek" }])
      expect(mistakes.repaired.model).toMatchObject({ edges: [] })
      expect(prose).toContain("it removed the edge to `chek`")
    }))

  it("counts the codes it lists, and lists every one", () => {
    expect(prose).toContain(`the library's own ${Problem.codes.length} codes`)
    expect(prose).toContain(
      `${Array.filter(Problem.codes, (c) => c.fix !== undefined).length} of these codes also come`
    )
    for (const c of Problem.codes) expect(prose).toContain(`- \`${c.code}\`: ${c.summary}`)
  })
})

describe("A type of your own", () => {
  const doc = docOf("own-type")

  it("gets its checks from its two marks: a dangling hop, the nearest stop, the hop dropped", () => {
    const stops = [{ id: "check", name: "check" }, { id: "measure", name: "measure" }]
    const input = { stops, hops: [{ from: "check", to: "measur" }] }
    const [problem] = Diagram.problems(Line, input)
    expect(problem?.code).toBe("dangling-ref")
    expect(problem?.at).toBe("/hops/check->measur/to")
    expect(problem?.fix?.[0]).toMatchObject({ op: "replace", value: "measure" })
    expect(Diagram.salvage(Line, input).model).toEqual({ stops, hops: [] })
    expect(proseOf(doc)).toContain("offers the nearest stop as the fix, and can drop the hop")
  })

  it("draws its example as the spans of one drawUnknown, each hop known by its ends", () => {
    const line = drawBlocks(doc, { line: Line }).get("custom-drawn")
    if (line === undefined) throw new Error("the type's drawing is missing")
    for (const scene of scenesOf(line)) {
      expect(partsOf(scene)).toEqual(expect.arrayContaining(["stops/check", "hops/check->measure", "stops/paint"]))
      // A hop is drawn from its stop to the next, 110 further on.
      const [hop] = Scene.ofPart(scene, "hops/check->measure")
      expect(hop && Scene.isPath(hop) ? Scene.length(hop.outline) : 0).toBeCloseTo(110)
    }
  })
})
